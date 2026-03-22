const functions = require('firebase-functions')
const admin = require('firebase-admin')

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

// ── Parse ESPN linescore — returns the score for a round, or null if not played ──
function parseRound(player, roundIndex) {
  const linescores = player.linescores || []
  if (linescores.length <= roundIndex) return null
  const dv = linescores[roundIndex]?.displayValue
  if (!dv || dv === '-') return null
  if (dv === 'E') return 0
  const parsed = parseInt(dv)
  return isNaN(parsed) ? null : parsed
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

    const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`
    const response = await fetch(url, { headers: HEADERS })
    if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)
    const json = await response.json()
    const competitors = json.events?.[0]?.competitions?.[0]?.competitors || []
    if (competitors.length === 0) {
      return res.json({ success: true, updated: 0, message: 'No scores yet — tournament may not have started', eventId })
    }

    const batch = db.batch()
    let updated = 0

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

// ── SCHEDULED SYNC — every 1 min during tournament hours (Thu-Sun 8am-7pm ET) ──
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 1 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    const now = new Date()
    const hour = now.getHours()
    const day = now.getDay() // 0=Sun, 1=Mon, ..., 4=Thu, 5=Fri, 6=Sat
    // Only run Thu(4), Fri(5), Sat(6), Sun(0) between 8am and 7pm ET
    const isTournamentDay = [0, 4, 5, 6].includes(day)
    if (!isTournamentDay || hour < 8 || hour >= 19) return null
    try {
      // Always auto-discover — no hardcoded ID needed
      const eventId = await getCurrentEventId()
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
          thru: String(player.status?.thru || (isCut ? 'CUT' : 'F')),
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

// ── GET SCORECARD — scrapes ESPN scorecard page HTML and parses table data ────
exports.getScorecard = functions.https.onRequest(async (req, res) => {
  res.set(cors)
  if (req.method === 'OPTIONS') return handleOptions(res)
  const { espnId } = req.query
  if (!espnId) return res.status(400).json({ error: 'espnId required' })
  try {
    const url = `https://www.espn.com/golf/player/scorecards/_/id/${espnId}`
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      }
    })
    if (!response.ok) throw new Error(`ESPN ${response.status}`)
    const html = await response.text()

    const rounds = []

    // Find each Scorecard div block — ESPN structure:
    // <div class="Scorecard ..."><div class="Table__Title">Round N</div>...<table>...<tr><td>Par</td><td>5</td>...
    // Split on Scorecard div boundaries
    const scorecardBlocks = html.split(/class="Scorecard[ "]/)
    // Skip first element (before first scorecard)
    for (let bi = 1; bi < scorecardBlocks.length; bi++) {
      const block = scorecardBlocks[bi]

      // Extract round number from Table__Title
      const titleMatch = block.match(/Table__Title[^>]*>Round (\d)/)
      if (!titleMatch) continue
      const roundNum = Number(titleMatch[1])

      // Extract all <td> cells from the table rows
      // Pattern: find <tr> blocks and extract <td> text content
      const rows = []
      const trBlocks = block.split(/<tr[^>]*>/).slice(1)
      for (const trBlock of trBlocks) {
        // Stop at </table>
        if (trBlock.includes('</table>')) break
        const cells = []
        const tdMatches = trBlock.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)
        for (const m of tdMatches) {
          // Strip any inner HTML tags, decode entities
          const text = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').trim()
          cells.push(text)
        }
        if (cells.length >= 10) rows.push(cells)
      }

      if (rows.length < 2) continue

      // Row 0 = Par row (starts with "Par"), Row 1 = Score row (starts with "Score")
      const parRow = rows.find(r => r[0] === 'Par')
      const scoreRow = rows.find(r => r[0] === 'Score')
      if (!parRow || !scoreRow) continue

      // Columns: [label, h1..h9, OUT, h10..h18, IN, TOT] = 22 total
      // Extract just the 18 hole values (skip label, skip OUT at idx 10, skip IN at idx 20, skip TOT at idx 21)
      const extractHoles = (row) => {
        const vals = row.slice(1) // remove label
        // vals[0..8] = holes 1-9, vals[9] = OUT, vals[10..18] = holes 10-18, vals[19] = IN, vals[20] = TOT
        const holes = []
        for (let i = 0; i < vals.length; i++) {
          if (i === 9 || i === 19 || i === 20) continue // skip OUT, IN, TOT
          if (holes.length >= 18) break
          holes.push(Number(vals[i]) || 0)
        }
        return holes
      }

      const pars = extractHoles(parRow)
      const scores = extractHoles(scoreRow)

      const holes = []
      for (let h = 0; h < Math.min(pars.length, scores.length, 18); h++) {
        if (pars[h] > 0 && scores[h] > 0) {
          holes.push({ number: h + 1, par: pars[h], score: scores[h] })
        }
      }

      if (holes.length > 0) rounds.push({ number: roundNum, holes })
    }

    rounds.sort((a, b) => a.number - b.number)
    res.json({ rounds })
  } catch (err) {
    console.error('getScorecard error:', err.message, err.stack)
    res.status(500).json({ error: err.message })
  }
})
