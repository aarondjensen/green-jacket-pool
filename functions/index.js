const functions = require('firebase-functions')
const admin = require('firebase-admin')
const { liveFields, fetchLiveMap } = require('./liveFields')

admin.initializeApp()
const db = admin.firestore()

// ── CORS headers ───────────────────────────────────────────────────────────────
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}
function handleOptions(res) { res.set(cors).status(204).send('') }

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json',
}

// Shared golf data service (same one SFGL and Fantasy Hackers use). Proxies ESPN's leaderboard JSON unmodified.
const GOLF_DATA_URL = process.env.GOLF_DATA_URL || 'https://golf-data-chi.vercel.app'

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
      const resp = await fetch(`${GOLF_DATA_URL}/api/v1/leaderboard?dates=${dateStr}`, { headers: HEADERS })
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
      fetch(`${GOLF_DATA_URL}/api/v1/leaderboard?event=${id}`, { headers: HEADERS })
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

// Returns the worst (highest) round score for a given round index,
// only considering non-WD, non-cut players who actually played that round.
// Returns null if no players have played that round yet.
function getWorstRoundScore(competitors, roundIndex) {
  let worst = null
  competitors.forEach(p => {
    const status = p.status?.displayValue || ''
    const isCut = p.status?.type?.name === 'STATUS_CUT' || status === 'CUT'
    const isWD = ['WD', 'DQ'].includes(status)
    if (isCut || isWD) return
    const linescores = p.linescores || []
    if (linescores.length <= roundIndex) return
    const dv = linescores[roundIndex]?.displayValue
    if (!dv || dv === '-') return // round not played yet
    let score = 0
    if (dv !== 'E') {
      const parsed = parseInt(dv)
      if (isNaN(parsed)) return
      score = parsed
    }
    if (worst === null || score > worst) worst = score
  })
  return worst
}

function getMaxLinescore(competitors, roundIndex) {
  let max = 0
  competitors.forEach(p => {
    const val = parseLinescoreValue(p, roundIndex, 999)
    if (val !== 999 && val > max) max = val
  })
  return max
}

// ── Get ESPN's actual total score to par ──────────────────────────────────────
function getEspnTotal(player) {
  // Try statistics array first (most reliable)
  const stats = player.statistics || []
  for (const s of stats) {
    if (s.name === 'scoreToPar' || s.abbreviation === 'TOT') {
      const dv = s.displayValue
      if (dv === 'E') return 0
      const n = parseInt(dv)
      if (!isNaN(n)) return n
    }
  }
  // Fall back to status score
  const score = player.score?.value
  if (score !== undefined && score !== null) return Number(score)
  return null
}

// ── Format ISO tee time string to human-readable local time ───────────────────
function formatTeeTime(isoStr) {
  try {
    const d = new Date(isoStr)
    if (isNaN(d)) return isoStr
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
  } catch { return isoStr }
}

// ── Canonical thru/tee-time resolver ──────────────────────────────────────────
// Returns one of: 'CUT', 'F', '<hole number>', '<tee time string>', or '-'
// This is the single source of truth for how thru is computed from ESPN data.
// Used by both syncScores (HTTP) and syncScoresScheduled so they stay in sync.
function getThru(player, isCut) {
  if (isCut) return 'CUT'
  const type = player.status?.type?.name || ''
  const displayValue = player.status?.displayValue || ''
  const thru = player.status?.thru
  if (type === 'STATUS_SCHEDULED') {
    // displayValue is an ISO timestamp e.g. "2026-04-10T13:05:00Z"
    return displayValue ? formatTeeTime(displayValue) : '-'
  }
  if (type === 'STATUS_ACTIVE' || (thru && thru > 0)) return String(thru)
  if (['STATUS_FINISHED', 'STATUS_PLAY_COMPLETE', 'STATUS_FINAL'].includes(type) || displayValue === 'F') return 'F'
  // Fallback: displayValue looks like ISO timestamp
  if ((!thru || thru === 0) && displayValue && /T\d{2}:\d{2}/.test(displayValue)) return formatTeeTime(displayValue)
  // Fallback: displayValue looks like a time already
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
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    // Use provided eventId, or auto-discover current event
    let eventId = req.query.eventId
    if (!eventId) {
      eventId = await getCurrentEventId()
      if (!eventId) return res.json({ success: false, error: 'Could not determine current event ID' })
    }

    const url = `${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`
    const response = await fetch(url, { headers: HEADERS })
    if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)
    const json = await response.json()
    const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
    if (competitors.length === 0) {
      return res.json({ success: true, updated: 0, message: 'No scores yet — tournament may not have started', eventId })
    }

    const batch = db.batch()
    let updated = 0
    const liveMap = await fetchLiveMap(GOLF_DATA_URL, eventId)

    competitors.forEach(player => {
      const fullName = player.athlete?.displayName || ''
      const lastName = fullName.split(' ').slice(1).join(' ') || fullName
      const status = player.status?.displayValue || ''
      const isCut = player.status?.type?.name === 'STATUS_CUT' || status === 'CUT'
      const isWD = ['WD', 'DQ'].includes(status)
      const rd1Max = getMaxLinescore(competitors, 0) + 1
      const rd2Max = getMaxLinescore(competitors, 1) + 1
      const rd3Max = getMaxLinescore(competitors, 2) + 1
      const rd4Max = getMaxLinescore(competitors, 3) + 1
      const rd1 = parseLinescoreValue(player, 0, rd1Max)
      const rd2 = parseLinescoreValue(player, 1, rd2Max)
      const rd3 = parseLinescoreValue(player, 2, rd3Max)
      // Use ESPN's authoritative total (statistics array) rather than summing linescores.
      // The per-round linescore for the current round can lag or return '-' while the
      // total score is already updated — back-calculating rd4 from the total is more reliable.
      const espnTotal = (!isCut && !isWD) ? getEspnTotal(player) : null
      const rd4Linescore = parseLinescoreValue(player, 3, rd4Max)
      const rd4 = (espnTotal !== null && espnTotal !== undefined)
        ? espnTotal - rd1 - rd2 - rd3   // authoritative: back-calculate from total
        : rd4Linescore                   // fallback for cut/WD players
      const totalScore = (espnTotal !== null && espnTotal !== undefined)
        ? espnTotal
        : rd1 + rd2 + rd3 + rd4
      // Position/thru from the shared /live feed; local rules are the fallback. Scoring math above is untouched.
      const { position, thru } = liveFields(liveMap.get(String(player.athlete?.id)), { isCut, isWD }, {
        position: player.status?.position?.displayValue || player.status?.position?.displayName || '-',
        thru: getThru(player, isCut),
      }, formatTeeTime)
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
      worstRd1: getWorstRoundScore(competitors, 0),
      worstRd2: getWorstRoundScore(competitors, 1),
      worstRd3: getWorstRoundScore(competitors, 2),
      worstRd4: getWorstRoundScore(competitors, 3),
    }, { merge: true })
    res.json({ success: true, updated, eventId, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error('syncScores error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── GET FIELD — auto-discovers event, enriches headshots from multiple events ──
exports.getField = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    // Use provided eventId or auto-discover
    let eventId = req.query.eventId
    if (!eventId) {
      eventId = await getCurrentEventId()
      if (!eventId) return res.json({ success: false, error: 'Could not find current event' })
    }

    const espnUrl = `${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`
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

// ── SCHEDULED SYNC — every 1 min during tournament hours (Thu-Sun 7:30am-8pm ET) ──
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 1 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    // Always compute current time in ET explicitly — new Date().getHours() returns UTC
    const nowET = new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })
    const etDate = new Date(nowET)
    const hour = etDate.getHours()
    const minute = etDate.getMinutes()
    const day = etDate.getDay() // 0=Sun, 1=Mon, ..., 4=Thu, 5=Fri, 6=Sat
    // Score-sync master switch — must be EXPLICITLY enabled. Fails CLOSED:
    // if settings/tournament is missing, or liveScoring is not exactly `true`,
    // skip immediately — no ESPN fetch, no Firestore writes. This is what keeps
    // the scheduled function from billing you in the off-season. Turn it on via
    // the "Score Sync" toggle in the Admin panel before a tournament.
    const settingsSnap = await db.collection('settings').doc('tournament').get()
    if (!settingsSnap.exists || settingsSnap.data().liveScoring !== true) return null

    // Only run Thu(4), Fri(5), Sat(6), Sun(0) between 7:30am and 8pm ET
    const isTournamentDay = [0, 4, 5, 6].includes(day)
    const afterStart = hour > 7 || (hour === 7 && minute >= 30)
    const beforeEnd = hour < 20
    if (!isTournamentDay || !afterStart || !beforeEnd) return null
    try {
      // Always auto-discover — no hardcoded ID needed
      const eventId = await getCurrentEventId()
      if (!eventId) return null

      const url = `${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`
      const response = await fetch(url, { headers: HEADERS })
      const json = await response.json()
      const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
      if (competitors.length === 0) return null

      const rd1Max = getMaxLinescore(competitors, 0) + 1
      const rd2Max = getMaxLinescore(competitors, 1) + 1
      const rd3Max = getMaxLinescore(competitors, 2) + 1
      const rd4Max = getMaxLinescore(competitors, 3) + 1
      const batch = db.batch()
      const liveMap = await fetchLiveMap(GOLF_DATA_URL, eventId)

      competitors.forEach(player => {
        const fullName = player.athlete?.displayName || ''
        const lastName = fullName.split(' ').slice(1).join(' ') || fullName
        const status = player.status?.displayValue || ''
        const isCut = player.status?.type?.name === 'STATUS_CUT' || status === 'CUT'
        const isWD = ['WD', 'DQ'].includes(status)
        const rd1 = parseLinescoreValue(player, 0, rd1Max)
        const rd2 = parseLinescoreValue(player, 1, rd2Max)
        const rd3 = parseLinescoreValue(player, 2, rd3Max)
        // Use ESPN's authoritative total (statistics array) rather than summing linescores.
        // The per-round linescore for the current round can lag or return '-' while the
        // total score is already updated — back-calculating rd4 from the total is more reliable.
        const espnTotal = (!isCut && !isWD) ? getEspnTotal(player) : null
        const rd4Linescore = parseLinescoreValue(player, 3, rd4Max)
        const rd4 = (espnTotal !== null && espnTotal !== undefined)
          ? espnTotal - rd1 - rd2 - rd3   // authoritative: back-calculate from total
          : rd4Linescore                         // fallback for cut/WD players
        const totalScore = (espnTotal !== null && espnTotal !== undefined)
          ? espnTotal
          : rd1 + rd2 + rd3 + rd4
        const headshot = player.athlete?.headshot?.href ||
          `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${player.athlete?.id}.png&w=96&h=70`
        const docId = normalizeName(fullName).replace(/\s+/g, '_')
        batch.set(db.collection('golferScores').doc(docId), {
          fullName, lastName,
          normalizedLastName: normalizeName(lastName),
          normalizedFullName: normalizeName(fullName),
          totalScore, rd1, rd2, rd3, rd4,
          isCut, isWD, headshot,
          ...liveFields(liveMap.get(String(player.athlete?.id)), { isCut, isWD }, {
            position: player.status?.position?.displayValue || player.status?.position?.displayName || '-',
            thru: getThru(player, isCut),
          }, formatTeeTime),
          espnId: player.athlete?.id || '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true })
      })
      await batch.commit()
      await db.collection('settings').doc('syncMeta').set({
        lastSync: admin.firestore.FieldValue.serverTimestamp(),
        playerCount: competitors.length,
        eventId,
        worstRd1: getWorstRoundScore(competitors, 0),
        worstRd2: getWorstRoundScore(competitors, 1),
        worstRd3: getWorstRoundScore(competitors, 2),
        worstRd4: getWorstRoundScore(competitors, 3),
      }, { merge: true })
    } catch (err) {
      console.error('Scheduled sync error:', err)
    }
    return null
  })

// ── GET SCORECARD — uses ESPN competitorsummary API (clean JSON, no scraping) ─
exports.getScorecard = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  const { espnId, eventId } = req.query
  if (!espnId || !eventId) return res.status(400).json({ error: 'espnId and eventId required' })
  try {
    const url = `https://site.web.api.espn.com/apis/site/v2/sports/golf/pga/leaderboard/${eventId}/competitorsummary/${espnId}?region=us&lang=en`
    const response = await fetch(url, { headers: HEADERS })
    if (!response.ok) throw new Error(`ESPN ${response.status}`)
    const json = await response.json()
    const rounds = (json.rounds || [])
      .filter(r => r.linescores && r.linescores.length > 0)
      .map(r => ({
        number: r.period,
        displayValue: r.displayValue,
        outScore: r.outScore,
        inScore: r.inScore,
        totalStrokes: r.value,
        holes: r.linescores.map((h, i) => ({
          number: i + 1,
          par: h.par,
          score: h.value,
          scoreType: h.scoreType?.name || 'PAR',
        }))
      }))
    res.json({ rounds })
  } catch (err) {
    console.error('getScorecard error:', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── RESET TOURNAMENT — clears all data for new tournament (admin SDK bypasses rules) ──
exports.resetTournament = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    const deleteCollection = async (collName) => {
      const snap = await db.collection(collName).get()
      if (snap.empty) return
      // Firestore batch limit is 500
      const chunks = []
      const docs = snap.docs
      for (let i = 0; i < docs.length; i += 400) chunks.push(docs.slice(i, i + 400))
      for (const chunk of chunks) {
        const batch = db.batch()
        chunk.forEach(d => batch.delete(d.ref))
        await batch.commit()
      }
    }

    // Clear all tournament data
    await deleteCollection('golferScores')
    await deleteCollection('players')
    await deleteCollection('entries')

    // Clear groups
    await db.collection('settings').doc('groups').set({
      groups: [],
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // Reset syncMeta
    await db.collection('settings').doc('syncMeta').set({
      lastSync: null, playerCount: 0, eventId: '', source: '',
    })

    // Reset tournament settings — preserve entryFee, payoutSplits, countingPlayers
    await db.collection('settings').doc('tournament').set({
      isActive: false,
      isLocked: false,
      liveScoring: false,
      espnEventId: '',
    }, { merge: true })

    // Reset payment status on all profiles
    const profilesSnap = await db.collection('profiles').get()
    if (!profilesSnap.empty) {
      const chunks = []
      for (let i = 0; i < profilesSnap.docs.length; i += 400) chunks.push(profilesSnap.docs.slice(i, i + 400))
      for (const chunk of chunks) {
        const batch = db.batch()
        chunk.forEach(d => batch.update(d.ref, { hasPaid: false, paymentType: '', paidAt: null }))
        await batch.commit()
      }
    }

    res.json({ success: true })
  } catch (err) {
    console.error('resetTournament error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── SCRAPE DATAGOLF FIELD — parses datagolf.com/fields/pga-tour HTML server-side ──
// Runs server-side to avoid CORS issues and get around the API key requirement.
// Increased timeout + memory for HTML fetch/parse
exports.scrapeDatagolfField = functions.runWith({ timeoutSeconds: 120, memory: '512MB' }).https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    const resp = await fetch('https://datagolf.com/fields/pga-tour', {
      headers: {
        ...HEADERS,
        'Accept': 'text/html,application/xhtml+xml',
      }
    })
    if (!resp.ok) throw new Error(`DataGolf returned ${resp.status}`)
    const html = await resp.text()

    // ── Extract tournament name from <title> or <h1> ──
    const titleMatch = html.match(/<title>([^<]+)<\/title>/)
    // Title format: "Texas Children's Houston Open | Field List & Tee Times | Data Golf"
    const tournamentName = titleMatch
      ? titleMatch[1].split('|')[0].trim()
      : ''

    // ── Extract player names from the highlight player <select> dropdown ──
    // Names appear as: <option value="...">Last, First</option>
    const optionMatches = [...html.matchAll(/<option[^>]*>([^<]+),\s*([^<]+)<\/option>/g)]

    let players = []
    if (optionMatches.length > 0) {
      players = optionMatches
        .map(m => {
          const last = m[1].trim()
          const first = m[2].trim()
          if (!last || !first) return null
          // Convert "Last, First" → "First Last"
          return { name: `${first} ${last}`, espnId: '', headshot: '' }
        })
        .filter(Boolean)
        .filter(p => p.name.length > 3)
        // Remove duplicates
        .filter((p, i, arr) => arr.findIndex(x => x.name === p.name) === i)
        .sort((a, b) => a.name.localeCompare(b.name))
    }

    // ── Fallback: parse table rows if dropdown was empty ──
    if (players.length === 0) {
      // Look for player names in table cells — they appear as plain text
      const tdMatches = [...html.matchAll(/<td[^>]*class="[^"]*player[^"]*"[^>]*>([^<]+)<\/td>/gi)]
      players = tdMatches
        .map(m => ({ name: m[1].trim(), espnId: '', headshot: '' }))
        .filter(p => p.name.length > 3 && p.name.includes(' '))
        .filter((p, i, arr) => arr.findIndex(x => x.name === p.name) === i)
        .sort((a, b) => a.name.localeCompare(b.name))
    }

    if (players.length === 0) {
      return res.json({ success: false, error: 'Could not parse field from DataGolf page. Layout may have changed.' })
    }

    res.json({ success: true, players, tournamentName, count: players.length })
  } catch (err) {
    console.error('scrapeDatagolfField error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})