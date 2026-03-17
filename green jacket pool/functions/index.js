const functions = require('firebase-functions')
const admin = require('firebase-admin')

admin.initializeApp()
const db = admin.firestore()

const MASTERS_EVENT_ID = '401811938' // Valspar 2026 — update for each tournament

// ─── CORS headers ─────────────────────────────────────────────────────────────
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

function handleOptions(res) {
  res.set(cors).status(204).send('')
}

// ─── Parse ESPN linescore ─────────────────────────────────────────────────────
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

function normalizeName(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

// ─── SYNC SCORES — fetches ESPN live scores ───────────────────────────────────
exports.syncScores = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    const eventId = req.query.eventId || MASTERS_EVENT_ID
    const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
    const response = await fetch(url)
    if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)
    const json = await response.json()
    const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
    if (competitors.length === 0) {
      return res.json({ success: true, updated: 0, message: 'No scores yet — tournament may not have started' })
    }
    const rd1Max = getMaxLinescore(competitors, 0) + 1
    const rd2Max = getMaxLinescore(competitors, 1) + 1
    const rd3Max = getMaxLinescore(competitors, 2) + 1
    const rd4Max = getMaxLinescore(competitors, 3) + 1
    const batch = db.batch()
    let updated = 0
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
      const thru = String(player.status?.thru || (isCut ? 'CUT' : 'F'))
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
    res.json({ success: true, updated, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error('syncScores error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ─── GET FIELD — fetches field from ESPN before tournament starts ──────────────
exports.getField = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  try {
    const eventId = req.query.eventId || MASTERS_EVENT_ID
    // Try ESPN leaderboard first (has headshots)
    const espnUrl = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
    const espnResp = await fetch(espnUrl)
    const espnData = await espnResp.json()
    const competitors = espnData?.events?.[0]?.competitions?.[0]?.competitors || []

    if (competitors.length > 0) {
      const players = competitors.map(p => ({
        name: p.athlete?.displayName || '',
        espnId: p.athlete?.id || '',
        headshot: p.athlete?.headshot?.href ||
          `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${p.athlete?.id}.png&w=96&h=70`,
      }))
      .filter(p => p.name)
      .sort((a, b) => a.name.localeCompare(b.name))
      return res.json({ success: true, source: 'espn', players })
    }

    // Fall back to DataGolf free field endpoint
    const dgUrl = `https://feeds.datagolf.com/field-updates?tour=pga&file_format=json`
    const dgResp = await fetch(dgUrl)

    if (dgResp.ok) {
      const dgData = await dgResp.json()
      const field = dgData?.field || []
      if (field.length > 0) {
        const players = field.map(p => {
          const raw = p.player_name || ''
          let name = raw
          if (raw.includes(',')) {
            const parts = raw.split(',')
            name = `${parts[1]?.trim()} ${parts[0]?.trim()}`
          }
          return { name: name.trim(), espnId: `dg_${p.dg_id}`, headshot: '' }
        })
        .filter(p => p.name)
        .sort((a, b) => a.name.localeCompare(b.name))
        return res.json({ success: true, source: 'datagolf', players })
      }
    }

    // Last resort: ESPN stats API which has full roster regardless of tourney status
    const statsUrl = `https://site.api.espn.com/apis/site/v2/sports/golf/pga/scoreboard?_=${Date.now()}`
    const statsResp = await fetch(statsUrl)
    const statsData = await statsResp.json()
    const events = statsData?.events || []
    const targetEvent = events.find(e => e.id === eventId) || events[0]
    const statsCompetitors = targetEvent?.competitions?.[0]?.competitors || []

    if (statsCompetitors.length > 0) {
      const players = statsCompetitors.map(p => ({
        name: p.athlete?.displayName || '',
        espnId: p.athlete?.id || '',
        headshot: p.athlete?.headshot?.href || '',
      })).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))
      return res.json({ success: true, source: 'espn-stats', players })
    }

    res.json({ success: false, error: 'No field data available yet. Try paste option.' })
  } catch (err) {
    console.error('getField error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ─── SCHEDULED SYNC — every 5 min during tournament hours ────────────────────
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 5 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    const hour = new Date().getHours()
    if (hour < 8 || hour >= 20) return null
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${MASTERS_EVENT_ID}&_=${Date.now()}`
      const response = await fetch(url)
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
          thru: String(player.status?.thru || (isCut ? 'CUT' : 'F')),
          espnId: player.athlete?.id || '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true })
      })
      await batch.commit()
      await db.collection('settings').doc('syncMeta').set({
        lastSync: admin.firestore.FieldValue.serverTimestamp(),
        playerCount: competitors.length,
      }, { merge: true })
    } catch (err) {
      console.error('Scheduled sync error:', err)
    }
    return null
  })

// ─── Field endpoint — fetches current PGA Tour field from DataGolf ────────────
exports.getField = functions.https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Methods', 'GET, POST')
  if (req.method === 'OPTIONS') { res.status(204).send(''); return }

  try {
    // DataGolf free field endpoint — no API key needed for basic field list
    const response = await fetch('https://feeds.datagolf.com/field-updates?tour=pga&file_format=json')
    
    if (!response.ok) {
      // Fallback: try ESPN current event
      const espnResp = await fetch(`https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?_=${Date.now()}`)
      const espnData = await espnResp.json()
      const competitors = espnData?.events?.[0]?.competitions?.[0]?.competitors || []
      const players = competitors.map(p => ({
        name: p.athlete?.displayName || '',
        espnId: p.athlete?.id || '',
        headshot: p.athlete?.headshot?.href || `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${p.athlete?.id}.png&w=96&h=70&cb=1`,
      })).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))
      return res.json({ success: true, players, source: 'espn' })
    }

    const data = await response.json()
    const field = data?.field || []

    const players = field.map(p => {
      const raw = p.player_name || ''
      let name = raw
      if (raw.includes(',')) {
        const parts = raw.split(',')
        name = `${parts[1]?.trim()} ${parts[0]?.trim()}`
      }
      return { name: name.trim(), espnId: `dg_${p.dg_id}`, headshot: '' }
    }).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))

    res.json({ success: true, players, source: 'datagolf', total: players.length })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})
