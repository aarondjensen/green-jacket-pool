// ─── espn.js ──────────────────────────────────────────────────────────────────
// Pure helpers for turning ESPN leaderboard JSON into golferScores documents.
// Single source of truth: used by the HTTP sync and the scheduled sync (and unit
// tested). Keep this file free of firebase imports.

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json',
}

function normalizeName(name) {
  return (name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()
}

function formatTeeTime(isoStr) {
  try {
    const d = new Date(isoStr)
    if (isNaN(d)) return isoStr
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
  } catch { return isoStr }
}

const isCutPlayer = (p) => p.status?.type?.name === 'STATUS_CUT' || (p.status?.displayValue || '') === 'CUT'
const isWDPlayer = (p) => ['WD', 'DQ'].includes(p.status?.displayValue || '')

// "E" / "-" / missing → 0, otherwise parseInt ("+3" → 3)
function parseScore(val) {
  if (!val || val === '-' || val === 'E') return 0
  const n = parseInt(val, 10)
  return isNaN(n) ? 0 : n
}

// null when the round hasn't been played, else the numeric score to par
function parseRound(linescore) {
  const dv = linescore?.displayValue
  if (!dv || dv === '-') return null
  if (dv === 'E') return 0
  const n = parseInt(dv, 10)
  return isNaN(n) ? null : n
}

// Worst (highest) round score among active players who played that round.
// null when nobody has played it yet.
function getWorstRoundScore(competitors, roundIndex) {
  let worst = null
  for (const p of competitors) {
    if (isCutPlayer(p) || isWDPlayer(p)) continue
    const score = parseRound((p.linescores || [])[roundIndex])
    if (score === null) continue
    if (worst === null || score > worst) worst = score
  }
  return worst
}

// ESPN's authoritative total to par, or null
function getEspnTotal(player) {
  for (const s of player.statistics || []) {
    if (s.name === 'scoreToPar' || s.abbreviation === 'TOT') {
      const dv = s.displayValue
      if (dv === 'E') return 0
      const n = parseInt(dv, 10)
      if (!isNaN(n)) return n
    }
  }
  const score = player.score?.value
  if (score !== undefined && score !== null && !isNaN(Number(score))) return Number(score)
  return null
}

// Canonical thru / tee-time resolver.
// Returns 'CUT', 'F', '<hole number>', '<tee time string>' or '-'.
function getThru(player, isCut) {
  if (isCut) return 'CUT'
  const type = player.status?.type?.name || ''
  const displayValue = player.status?.displayValue || ''
  const thru = player.status?.thru
  if (type === 'STATUS_SCHEDULED') return displayValue ? formatTeeTime(displayValue) : '-'
  if (type === 'STATUS_ACTIVE' || (thru && thru > 0)) return String(thru)
  if (['STATUS_FINISHED', 'STATUS_PLAY_COMPLETE', 'STATUS_FINAL'].includes(type) || displayValue === 'F') return 'F'
  if ((!thru || thru === 0) && displayValue && /T\d{2}:\d{2}/.test(displayValue)) return formatTeeTime(displayValue)
  if ((!thru || thru === 0) && displayValue && /\d:\d{2}/.test(displayValue)) return displayValue
  return displayValue || '-'
}

// Which rounds have really started? Only active players count: ESPN pre-fills
// penalty scores for MC/WD players into R3/R4 before those rounds begin.
function roundsStarted(competitors) {
  const started = [false, false, false, false]
  for (const p of competitors) {
    if (isCutPlayer(p) || isWDPlayer(p)) continue
    ;(p.linescores || []).forEach((ls, i) => {
      if (i < 4 && parseRound(ls) !== null) started[i] = true
    })
  }
  return started
}

// How many rounds did a WD/DQ player FULLY complete? A partial round is thrown out.
function wdCompletedRounds(player, roundsPlayed) {
  if (roundsPlayed <= 0) return 0
  const type = player.status?.type?.name || ''
  const rawThru = player.status?.thru
  const wasFinished = ['STATUS_FINISHED', 'STATUS_PLAY_COMPLETE', 'STATUS_FINAL'].includes(type) ||
    rawThru === 18 || rawThru === 0 || rawThru === null || rawThru === undefined
  return !wasFinished && rawThru > 0 && rawThru < 18 ? roundsPlayed - 1 : roundsPlayed
}

// Build the Firestore document (minus updatedAt) for one competitor.
function buildGolferDoc(player, started) {
  const fullName = player.athlete?.displayName || ''
  const lastName = fullName.split(' ').slice(1).join(' ') || fullName
  const isCut = isCutPlayer(player)
  const isWD = isWDPlayer(player)
  const linescores = player.linescores || []

  const rd1 = parseScore(linescores[0]?.displayValue)
  const rd2 = parseScore(linescores[1]?.displayValue)
  let rd3 = parseScore(linescores[2]?.displayValue)
  let rd4 = parseScore(linescores[3]?.displayValue)
  if (isCut || isWD) {
    if (!started[2]) rd3 = 0
    if (!started[3]) rd4 = 0
  }

  const espnTotal = (!isCut && !isWD) ? getEspnTotal(player) : null
  const totalScore = espnTotal !== null ? espnTotal : rd1 + rd2 + rd3 + rd4

  const roundsPlayed = linescores.filter(ls => parseRound(ls) !== null).length
  const completedRounds = isCut ? 2 : isWD ? wdCompletedRounds(player, roundsPlayed) : roundsPlayed

  const athleteId = player.athlete?.id
  const doc = {
    fullName, lastName,
    normalizedLastName: normalizeName(lastName),
    normalizedFullName: normalizeName(fullName),
    totalScore, rd1, rd2, rd3, rd4,
    position: isCut ? 'CUT' : (player.status?.position?.displayValue || '-'),
    thru: getThru(player, isCut),
    isCut, isWD,
    headshot: player.athlete?.headshot?.href ||
      (athleteId ? `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${athleteId}.png&w=96&h=70` : ''),
    espnId: athleteId || '',
  }
  // Only ever write these as "increasing" facts so they can't regress between syncs.
  if (isCut || isWD || roundsPlayed > 0) doc.hasStarted = true
  if (roundsPlayed > 0) doc.roundsPlayed = roundsPlayed
  if (isCut || isWD) doc.completedRounds = completedRounds

  const statusDisplay = player.status?.displayValue || ''
  if (player.status?.type?.name === 'STATUS_SCHEDULED' && statusDisplay) {
    const nextRound = roundsPlayed + 1
    const teeTime = /T\d{2}:\d{2}/.test(statusDisplay) ? formatTeeTime(statusDisplay) : statusDisplay
    if (nextRound >= 1 && nextRound <= 4 && teeTime) doc[`teeTime${nextRound}`] = teeTime
  }

  return { docId: normalizeName(fullName).replace(/\s+/g, '_'), data: doc }
}

// All docs + syncMeta fields for a leaderboard payload.
function buildSync(competitors) {
  const started = roundsStarted(competitors)
  const docs = competitors
    .filter(p => p.athlete?.displayName)
    .map(p => buildGolferDoc(p, started))
  const meta = {
    playerCount: docs.length,
    worstRd1: getWorstRoundScore(competitors, 0),
    worstRd2: getWorstRoundScore(competitors, 1),
    worstRd3: getWorstRoundScore(competitors, 2),
    worstRd4: getWorstRoundScore(competitors, 3),
  }
  return { docs, meta }
}

module.exports = {
  HEADERS, normalizeName, formatTeeTime, parseScore, parseRound,
  getWorstRoundScore, getEspnTotal, getThru, roundsStarted,
  wdCompletedRounds, buildGolferDoc, buildSync, isCutPlayer, isWDPlayer,
}
