const functions = require('firebase-functions')
const admin = require('firebase-admin')

admin.initializeApp()
const db = admin.firestore()

// ─── ESPN Event ID ────────────────────────────────────────────────────────────
// Switch this to the current tournament:
// Valspar Championship 2026:  401811938  (Mar 19-22) ← CURRENT TEST
// Masters Tournament 2026:    TBD — find at espn.com/golf before April
// Masters Tournament 2025:    401703504
const MASTERS_EVENT_ID = '401811938'

// ─── Parse ESPN linescore (handles WD, CUT, etc) ─────────────────────────────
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
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .trim()
}

// ─── Main sync function ───────────────────────────────────────────────────────
async function syncESPNScores() {
  const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${MASTERS_EVENT_ID}&_=${Date.now()}`

  const response = await fetch(url)
  if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)

  const json = await response.json()
  const events = json.events || []
  if (events.length === 0) throw new Error('No events found in ESPN response')

  const competitors = events[0].competitions[0].competitors

  // Calculate max scores per round for CUT/WD penalty
  const rd1Max = getMaxLinescore(competitors, 0) + 1
  const rd2Max = getMaxLinescore(competitors, 1) + 1
  const rd3Max = getMaxLinescore(competitors, 2) + 1
  const rd4Max = getMaxLinescore(competitors, 3) + 1

  const batch = db.batch()
  const scores = []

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

    const position = isCut
      ? 'CUT'
      : (player.status?.position?.displayValue || player.status?.type?.shortDetail || '-')

    const thru = player.status?.thru || (isCut ? 'CUT' : 'F')

    // Normalize name for matching (strip accents, lowercase)
    const normalizedLastName = normalizeName(lastName)
    const normalizedFullName = normalizeName(fullName)

    const scoreData = {
      fullName,
      lastName,
      normalizedLastName,
      normalizedFullName,
      totalScore,
      rd1, rd2, rd3, rd4,
      position,
      thru: String(thru),
      isCut,
      isWD,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }

    scores.push(scoreData)

    // Use normalized full name as document ID for reliable lookup
    const docId = normalizedFullName.replace(/\s+/g, '_')
    const ref = db.collection('golferScores').doc(docId)
    batch.set(ref, scoreData, { merge: true })
  })

  await batch.commit()

  // Update sync metadata
  await db.collection('settings').doc('syncMeta').set({
    lastSync: admin.firestore.FieldValue.serverTimestamp(),
    playerCount: scores.length,
    eventId: MASTERS_EVENT_ID,
  }, { merge: true })

  return { updated: scores.length, timestamp: new Date().toISOString() }
}

// ─── HTTP trigger — called from Admin panel sync button ───────────────────────
exports.syncScores = functions.https.onRequest(async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Methods', 'GET, POST')
  res.set('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') { res.status(204).send(''); return }

  try {
    const result = await syncESPNScores()
    res.json({ success: true, ...result })
  } catch (err) {
    console.error('Sync error:', err)
    res.status(500).json({ success: false, error: err.message })
  }
})

// ─── Scheduled trigger — runs every 5 minutes during tournament hours ─────────
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 5 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    const hour = new Date().getHours()
    // Only run between 8am and 8pm ET during tournament week
    if (hour < 8 || hour >= 20) return null
    try {
      const result = await syncESPNScores()
      console.log('Scheduled sync complete:', result)
    } catch (err) {
      console.error('Scheduled sync error:', err)
    }
    return null
  })
