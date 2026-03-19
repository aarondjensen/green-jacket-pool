const functions = require('firebase-functions')
const admin = require('firebase-admin')

admin.initializeApp()
const db = admin.firestore()

// ── CORS headers ───────────────────────────────────────────────────────────────
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '3600',
}
function handleOptions(res) {
  res.set(cors).status(204).send('')
}
function setCors(res) {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json',
}

// ESPN event IDs used for headshot lookups — large-field 2026 events
const HEADSHOT_EVENT_IDS = [
  '401811938', // Valspar 2026
  '401811934', // Arnold Palmer 2026
  '401811932', // Genesis 2026
  '401811930', // AT&T Pebble Beach 2026
  '401811928', // Farmers Insurance 2026
]

// ── Auto-discover current ESPN event ID ───────────────────────────────────────
async function getCurrentEventId() {
  // Try today + next 5 days to find a current/upcoming PGA event
  for (let offset = 0; offset <= 5; offset++) {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    const dateStr = `${y}${m}${day}`
    try {
      const resp = await fetch(`https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?dates=${dateStr}`, { headers: HEADERS })
      if (!resp.ok) continue
      const data = await resp.json()
      const events = data?.events || []
      const pga = events.filter(e => e.league?.slug === 'pga' || !e.league)
      if (pga.length > 0) {
        const best = pga.find(e => e.status?.type?.state !== 'post') || pga[0]
        return best.id
      }
    } catch (_) { continue }
  }
  return null
}

// ── Build headshot map from multiple events ────────────────────────────────────
async function buildHeadshotMap(eventIds) {
  const map = new Map()
  const results = await Promise.allSettled(
    eventIds.map(id =>
      fetch(`https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${id}`, { headers: HEADERS })
        .then(r => r.ok ? r.json() : null).catch(() => null)
    )
  )
  for (const result of results) {
    if (result.status !== 'fulfilled' || !result.value) continue
    const competitors = result.value?.events?.[0]?.competitions?.[0]?.competitors || []
    for (const c of competitors) {
      const name = c.athlete?.displayName
      const espnId = c.athlete?.id
      const headshot = c.athlete?.headshot?.href ||
        (espnId ? `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${espnId}.png&w=96&h=70` : '')
      if (name && espnId && !map.has(normalizeName(name))) {
        map.set(normalizeName(name), { espnId, name, headshot })
      }
    }
  }
  return map
}

function findInHeadshotMap(map, name) {
  const norm = normalizeName(name)
  if (map.has(norm)) return map.get(norm)
  const parts = norm.split(' ')
  const lastName = parts[parts.length - 1]
  const firstInitial = parts[0]?.[0]
  const lastNameMatches = [...map.entries()].filter(([key]) => key.split(' ').pop() === lastName)
  if (lastNameMatches.length === 1) return lastNameMatches[0][1]
  if (lastNameMatches.length > 1 && firstInitial) {
    const match = lastNameMatches.find(([key]) => key.startsWith(firstInitial))
    if (match) return match[1][1]
  }
  return null
}

// ── Parse ESPN linescore ───────────────────────────────────────────────────────
function parseLinescoreValue(player, roundIndex, maxScore) {
  const status = player.status?.displayValue || ''
  if (['WD', 'DQ'].includes(status)) return maxScore
  const linescores = player.linescores || []
  if (linescores.length > roundIndex) {
    const val = linescores[roundIndex]?.displayValue
    if (val === 'E' || val === '-') return 0
    const parsed = parseInt(val)
    return isNaN(parsed) ? 0 : parsed
  }
  if (status === 'CUT') return maxScore
  return 0
}

function getMaxLinescore(competitors, roundIndex) {
  let max = 0
  competitors.forEach(p => {
    const val = parseLinescoreValue(p, roundIndex, 999)
    if (val !== 999 && val > max) max = val
  })
  return max
}

function formatTeeTime(isoStr) {
  try {
    const d = new Date(isoStr)
    if (isNaN(d)) return isoStr
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
  } catch (e) { return isoStr }
}

function getThru(player, isCut) {
  const type = player.status?.type?.name || ''
  const displayValue = player.status?.displayValue || ''
  const thru = player.status?.thru

  if (isCut) return 'CUT'

  // Not yet started — displayValue is an ISO timestamp e.g. "2026-03-19T16:47:00Z"
  if (type === 'STATUS_SCHEDULED') return displayValue ? formatTeeTime(displayValue) : '-'

  // Actively playing
  if (type === 'STATUS_ACTIVE' || (thru && thru > 0)) return String(thru)

  // Finished
  if (type === 'STATUS_FINISHED' || type === 'STATUS_PLAY_COMPLETE' ||
      type === 'STATUS_FINAL' || displayValue === 'F') return 'F'

  // Fallback: ISO-looking displayValue with thru=0
  if ((!thru || thru === 0) && displayValue && /T\d{2}:\d{2}/.test(displayValue)) return formatTeeTime(displayValue)
  if ((!thru || thru === 0) && displayValue && /\d:\d{2}/.test(displayValue)) return displayValue

  return displayValue || '-'
}

function normalizeName(name) {
  return (name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()
}

// ── SYNC SCORES ────────────────────────────────────────────────────────────────
exports.syncScores = functions.https.onRequest(async (req, res) => {
  setCors(res)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    // Use provided eventId, or auto-discover current event
    let eventId = req.query.eventId
    if (!eventId) {
      eventId = await getCurrentEventId()
      if (!eventId) return res.json({ success: false, error: 'Could not determine current event ID' })
    }

    const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
    const response = await fetch(url, { headers: HEADERS })
    if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)
    const json = await response.json()
    const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
    if (competitors.length === 0) {
      return res.json({ success: true, updated: 0, message: 'No scores yet — tournament may not have started', eventId })
    }

    const rd1Max = getMaxLinescore(competitors, 0) + 1
    const rd2Max = getMaxLinescore(competitors, 1) + 1
    const rd3Max = getMaxLinescore(competitors, 2) + 1
    const rd4Max = getMaxLinescore(competitors, 3) + 1
    const batch = db.batch()
    let updated = 0

    // Debug: log status shape for first 3 players to diagnose thru/tee time field
    console.log('DEBUG status sample:', JSON.stringify(
      competitors.slice(0, 3).map(p => ({
        name: p.athlete?.displayName,
        statusType: p.status?.type?.name,
        displayValue: p.status?.displayValue,
        thru: p.status?.thru,
        teeTime: p.teeTime,
        statusKeys: Object.keys(p.status || {}),
        topLevelKeys: Object.keys(p),
      }))
    ))

    competitors.forEach(player => {
      const fullName = player.athlete?.displayName || ''
      const lastName = fullName.split(' ').slice(1).join(' ') || fullName
      const status = player.status?.displayValue || ''
      const isCut = player.status?.type?.name === 'STATUS_CUT' || status === 'CUT'
      const isWD = ['WD', 'DQ'].includes(status)
      const rd1 = parseLinescoreValue(player, 0, rd1Max)
      const rd2 = parseLinescoreValue(player, 1, rd2Max)
      const rd3 = parseLinescoreValue(player, 2, rd3Max)
      const rd4 = parseLinescoreValue(player, 3, rd4Max)
      const totalScore = rd1 + rd2 + rd3 + rd4
      const position = isCut ? 'CUT' : (player.status?.position?.displayValue || '-')
      const thru = getThru(player, isCut)
      const headshot = player.athlete?.headshot?.href ||
        `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${player.athlete?.id}.png&w=96&h=70`
      const docId = normalizeName(fullName).replace(/\s+/g, '_')
      batch.set(db.collection('golferScores').doc(docId), {
        fullName, lastName,
        normalizedLastName: normalizeName(lastName),
        normalizedFullName: normalizeName(fullName),
        totalScore, rd1, rd2, rd3, rd4,
        position, thru, isCut, isWD, headshot,
        espnId: player.athlete?.id || '',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true })
      updated++
    })
    await batch.commit()
    await db.collection('settings').doc('syncMeta').set({
      lastSync: admin.firestore.FieldValue.serverTimestamp(),
      playerCount: updated,
      eventId,
    }, { merge: true })
    res.json({ success: true, updated, eventId, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error('syncScores error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── GET FIELD — auto-discovers event, enriches headshots from multiple events ──
exports.getField = functions.https.onRequest(async (req, res) => {
  setCors(res)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    // Use provided eventId or auto-discover
    let eventId = req.query.eventId
    if (!eventId) {
      eventId = await getCurrentEventId()
      if (!eventId) return res.json({ success: false, error: 'Could not find current event' })
    }

    const espnUrl = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
    const espnResp = await fetch(espnUrl, { headers: HEADERS })
    const espnData = await espnResp.json()
    const competitors = espnData?.events?.[0]?.competitions?.[0]?.competitors || []
    const tournamentName = espnData?.events?.[0]?.name || ''

    if (competitors.length > 0) {
      // Build headshot map from multiple events for better coverage
      const headshotMap = await buildHeadshotMap(HEADSHOT_EVENT_IDS)

      const players = competitors.map(p => {
        const name = p.athlete?.displayName || ''
        // Use current event headshot first, fallback to map lookup, then constructed URL
        const directHeadshot = p.athlete?.headshot?.href
        const espnId = p.athlete?.id || ''
        const mapped = !directHeadshot ? findInHeadshotMap(headshotMap, name) : null
        const headshot = directHeadshot ||
          mapped?.headshot ||
          (espnId ? `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${espnId}.png&w=96&h=70` : '')
        return { name, espnId, headshot }
      }).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))

      return res.json({ success: true, source: 'espn', players, tournament: tournamentName, eventId })
    }

    // Fallback: DataGolf with headshot enrichment
    const dgResp = await fetch('https://feeds.datagolf.com/field-updates?tour=pga&file_format=json', { headers: HEADERS })
    if (dgResp.ok) {
      const dgData = await dgResp.json()
      const field = dgData?.field || []
      if (field.length > 0) {
        const headshotMap = await buildHeadshotMap(HEADSHOT_EVENT_IDS)
        const players = field.map(p => {
          const raw = p.player_name || ''
          let name = raw
          if (raw.includes(',')) {
            const parts = raw.split(',')
            name = `${parts[1]?.trim()} ${parts[0]?.trim()}`
          }
          name = name.trim()
          const mapped = findInHeadshotMap(headshotMap, name)
          return {
            name,
            espnId: mapped?.espnId || `dg_${p.dg_id}`,
            headshot: mapped?.headshot || '',
          }
        }).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))
        return res.json({ success: true, source: 'datagolf', players, eventId })
      }
    }

    res.json({ success: false, error: 'No field data available yet. Try again when the field is posted.' })
  } catch (err) {
    console.error('getField error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── SCHEDULED SYNC — every 5 min during tournament hours ──────────────────────
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 5 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    const hour = new Date().getHours()
    if (hour < 8 || hour >= 20) return null
    try {
      // Check liveScoring gate — bail if disabled in admin panel
      const tournamentSnap = await db.collection('settings').doc('tournament').get()
      const tournamentSettings = tournamentSnap.exists ? tournamentSnap.data() : {}
      if (!tournamentSettings.liveScoring) {
        console.log('Live scoring disabled — skipping scheduled sync')
        return null
      }
      // Use admin-selected event ID, fall back to auto-discover
      let eventId = tournamentSettings.espnEventId || await getCurrentEventId()
      if (!eventId) return null

      const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
      const response = await fetch(url, { headers: HEADERS })
      const json = await response.json()
      const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
      if (competitors.length === 0) return null

      const rd1Max = getMaxLinescore(competitors, 0) + 1
      const rd2Max = getMaxLinescore(competitors, 1) + 1
      const rd3Max = getMaxLinescore(competitors, 2) + 1
      const rd4Max = getMaxLinescore(competitors, 3) + 1
      const batch = db.batch()

      competitors.forEach(player => {
        const fullName = player.athlete?.displayName || ''
        const lastName = fullName.split(' ').slice(1).join(' ') || fullName
        const status = player.status?.displayValue || ''
        const isCut = player.status?.type?.name === 'STATUS_CUT' || status === 'CUT'
        const isWD = ['WD', 'DQ'].includes(status)
        const rd1 = parseLinescoreValue(player, 0, rd1Max)
        const rd2 = parseLinescoreValue(player, 1, rd2Max)
        const rd3 = parseLinescoreValue(player, 2, rd3Max)
        const rd4 = parseLinescoreValue(player, 3, rd4Max)
        const totalScore = rd1 + rd2 + rd3 + rd4
        const headshot = player.athlete?.headshot?.href ||
          `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${player.athlete?.id}.png&w=96&h=70`
        const docId = normalizeName(fullName).replace(/\s+/g, '_')
        batch.set(db.collection('golferScores').doc(docId), {
          fullName, lastName,
          normalizedLastName: normalizeName(lastName),
          normalizedFullName: normalizeName(fullName),
          totalScore, rd1, rd2, rd3, rd4,
          isCut, isWD, headshot,
          position: isCut ? 'CUT' : (player.status?.position?.displayValue || '-'),
          thru: getThru(player, isCut),
          espnId: player.athlete?.id || '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true })
      })
      await batch.commit()
      await db.collection('settings').doc('syncMeta').set({
        lastSync: admin.firestore.FieldValue.serverTimestamp(),
        playerCount: competitors.length,
        eventId,
      }, { merge: true })
    } catch (err) {
      console.error('Scheduled sync error:', err)
    }
    return null
  })
