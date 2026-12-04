// Pool score math for one event, computed from the shared golf-data /live feed
// (https://golf-data-chi.vercel.app/api/v1/live). This is a direct port of the rules that used to run on
// raw ESPN leaderboard JSON inside index.js (parseLinescoreValue / getMaxLinescore / getWorstRoundScore /
// getEspnTotal / getThru): same penalty logic, same quirks. It was audited against 92 recorded 2025-26
// tournaments (see scripts/audit-scoring.js) before the switch. Do not "fix" a rule here without
// re-running that audit and deciding the pool-rule change on purpose.
//
// A /live player has: id, name, position, totalScore (to par, int|null), holes (int), phase ('pre'|'in'|'post'|''), teeTime (ISO|null),
// linescores [{ toPar: '-3'|'E'|'-'|null }] (EVERY ESPN entry, unplayed ones included), status ('CUT'|'WD'|'DQ'|''),
// headshot (url|null), isCut, isWD.

function normalizeName(name) {
  return (name || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()
}

// Tee time in ET, e.g. "12:25 PM". Unparseable input passes through.
function formatTeeTime(iso) {
  try {
    const d = new Date(iso)
    if (isNaN(d)) return iso
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
  } catch { return iso }
}

const isWDStatus = p => ['WD', 'DQ'].includes(p.status)

// Round `i` (0-based) score to par. WD/DQ: always maxScore. A round with an ESPN entry: its value (0 if
// E / '-' / blank). No entry and CUT: maxScore. Otherwise 0.
function roundValue(p, i, maxScore) {
  if (isWDStatus(p)) return maxScore
  const ls = p.linescores || []
  if (ls.length > i) {
    const v = ls[i]?.toPar
    if (v === 'E' || v === '-') return 0
    const n = parseInt(v)
    return isNaN(n) ? 0 : n
  }
  if (p.status === 'CUT') return maxScore
  return 0
}

// Highest real score in a round across the field (999 = "penalty" and excluded).
function maxRound(players, i) {
  let max = 0
  for (const p of players) {
    const v = roundValue(p, i, 999)
    if (v !== 999 && v > max) max = v
  }
  return max
}

// Worst real score in a round among players who played it, excluding cut/WD. null if nobody has.
function worstRound(players, i) {
  let worst = null
  for (const p of players) {
    if (p.isCut || isWDStatus(p)) continue
    const ls = p.linescores || []
    if (ls.length <= i) continue
    const dv = ls[i]?.toPar
    if (!dv || dv === '-') continue
    let score = 0
    if (dv !== 'E') {
      const n = parseInt(dv)
      if (isNaN(n)) continue
      score = n
    }
    if (worst === null || score > worst) worst = score
  }
  return worst
}

// -> { docs: [{ docId, data }], meta: { playerCount, worstRd1..4 } }
function computeEventScores(players, format = formatTeeTime) {
  const maxes = [0, 1, 2, 3].map(i => maxRound(players, i) + 1)
  const docs = players.map(p => {
    const fullName = p.name || ''
    const lastName = fullName.split(' ').slice(1).join(' ') || fullName
    const isCut = !!p.isCut
    const isWD = isWDStatus(p)
    const rd1 = roundValue(p, 0, maxes[0])
    const rd2 = roundValue(p, 1, maxes[1])
    const rd3 = roundValue(p, 2, maxes[2])
    // ESPN's total to par is authoritative for active players; rd4 is back-calculated from it (the current
    // round's linescore can lag). Cut/WD players have no total, so rd4 comes from the linescore / penalty.
    const total = (!isCut && !isWD) ? p.totalScore : null
    const hasTotal = total !== null && total !== undefined
    const rd4 = hasTotal ? total - rd1 - rd2 - rd3 : roundValue(p, 3, maxes[3])
    const totalScore = hasTotal ? total : rd1 + rd2 + rd3 + rd4
    // ESPN round-state rules the GJP UI is built around (unchanged from the raw-ESPN version): not started ->
    // tee time; on course OR any holes played -> the hole count as a string (a finished round reads "18");
    // finished with 0 holes -> "F" (done with the previous round, waiting on this one).
    const thru = isCut ? 'CUT'
      : p.phase === 'pre' ? (p.teeTime ? format(p.teeTime) : '-')
      : (p.phase === 'in' || p.holes > 0) ? String(p.holes || 0)
      : p.phase === 'post' ? 'F'
      : (p.teeTime ? format(p.teeTime) : '-')
    return {
      docId: normalizeName(fullName).replace(/\s+/g, '_'),
      data: {
        fullName, lastName,
        normalizedLastName: normalizeName(lastName),
        normalizedFullName: normalizeName(fullName),
        totalScore, rd1, rd2, rd3, rd4,
        position: isCut ? 'CUT' : (p.position || '-'),
        thru, isCut, isWD,
        headshot: p.headshot || `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${p.id}.png&w=96&h=70`,
        espnId: p.id || '',
      },
    }
  })
  return {
    docs,
    meta: {
      playerCount: docs.length,
      worstRd1: worstRound(players, 0), worstRd2: worstRound(players, 1),
      worstRd3: worstRound(players, 2), worstRd4: worstRound(players, 3),
    },
  }
}

// Fetches the normalized live feed for one event. Throws on any failure so callers never write partial data.
async function fetchLive(baseUrl, eventId, fetchImpl = fetch) {
  const r = await fetchImpl(`${baseUrl}/api/v1/live?event=${eventId}`, { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error(`golf-data /live ${r.status}`)
  const j = await r.json()
  if (!Array.isArray(j.players)) throw new Error('golf-data /live returned no players array')
  return j
}

module.exports = { computeEventScores, fetchLive, normalizeName, formatTeeTime }
