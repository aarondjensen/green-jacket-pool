// ─── golfUtils.js ─────────────────────────────────────────────────────────────
// Shared utilities for score lookups, name normalization, MC penalty scoring,
// and tee-time / thru formatting. Used by Leaderboard, MyTeams, Stats, Players.
// Keep this file free of React imports — pure JS only.

// ── Name normalization ────────────────────────────────────────────────────────
// Handles accented characters AND Scandinavian special characters (ø, æ, ß)
// so golfers like Nicolai Højgaard match correctly across ESPN / Firestore.
export function normalizeName(name) {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')  // strip combining diacritics
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9\s]/gi, '')
    .toLowerCase()
    .trim()
}

// ── Score map builder ─────────────────────────────────────────────────────────
// Builds a keyed lookup object from an array of golferScore records.
// Keys: normalizedFullName, normalizedLastName, initials+lastName combos.
// Also indexes by espnId for reliable ID-based lookups.
export function buildScoreMap(rawScores) {
  const map = {}
  rawScores.forEach(s => {
    if (s.normalizedFullName) map[s.normalizedFullName] = s
    if (s.normalizedLastName) map[s.normalizedLastName] = s
    // Also index by initials+lastName for names like "Si Woo Kim" → "sw kim"
    if (s.fullName) {
      const parts = normalizeName(s.fullName).split(' ')
      if (parts.length >= 2) {
        const initials = parts.slice(0, -1).map(p => p[0]).join('')
        const lastName = parts[parts.length - 1]
        map[`${initials} ${lastName}`] = s
        map[`${initials}${lastName}`] = s
      }
    }
  })
  return map
}

// ── espnId-keyed map builder ────────────────────────────────────────────────
// Builds a separate lookup by espnId string for fast ID-first lookups.
export function buildEspnIdMap(rawScores) {
  const map = {}
  rawScores.forEach(s => {
    if (s.espnId) map[String(s.espnId)] = s
  })
  return map
}

// ── Fuzzy name-to-score lookup ────────────────────────────────────────────────
// Tries: exact normalized full name → last name → partial match → last name substring.
export function findScore(golferName, scoreMap) {
  const norm = normalizeName(golferName)
  if (scoreMap[norm]) return scoreMap[norm]
  const lastName = norm.split(' ').slice(-1)[0]
  if (scoreMap[lastName]) return scoreMap[lastName]
  for (const [key, val] of Object.entries(scoreMap)) {
    if (key.includes(norm) || norm.includes(key)) return val
    if (key.includes(lastName) && lastName.length > 3) return val
  }
  return null
}

// ── ID-first score lookup ────────────────────────────────────────────────────
// Tries espnId first (authoritative), falls back to name matching.
// espnId is the suffix of golfer.id (format: "groupId_espnId").
export function findScoreByIdOrName(golferName, espnId, scoreMap, espnIdMap) {
  if (espnId) {
    const byId = espnIdMap[String(espnId)]
    if (byId) return byId
  }
  return findScore(golferName, scoreMap)
}

// ── Worst round scores (live fallback) ───────────────────────────────────────
// Prefers syncMeta values written by Cloud Function, falls back to computing
// live from rawScores for rounds not yet captured in syncMeta.
export function computeWorstRoundScores(syncMeta, rawScores) {
  const fromMeta = {
    rd1: syncMeta?.worstRd1 ?? null,
    rd2: syncMeta?.worstRd2 ?? null,
    rd3: syncMeta?.worstRd3 ?? null,
    rd4: syncMeta?.worstRd4 ?? null,
  }
  const active = rawScores.filter(s => !s.isWD && !s.isCut)
  const liveWorst = (rdKey, laterRdKey) => {
    const played = active.filter(s =>
      s[rdKey] !== 0 ||
      (laterRdKey && s[laterRdKey] !== undefined && s[laterRdKey] !== 0)
    )
    if (played.length === 0) return null
    return Math.max(...played.map(s => s[rdKey]))
  }
  return {
    rd1: fromMeta.rd1 !== null ? fromMeta.rd1 : liveWorst('rd1', 'rd2'),
    rd2: fromMeta.rd2 !== null ? fromMeta.rd2 : liveWorst('rd2', 'rd3'),
    rd3: fromMeta.rd3 !== null ? fromMeta.rd3 : liveWorst('rd3', 'rd4'),
    rd4: fromMeta.rd4 !== null ? fromMeta.rd4 : liveWorst('rd4', null),
  }
}

// ── MC / WD / DQ effective score ─────────────────────────────────────────────
// Applies the admin-configured penalty rule to MC/WD/DQ golfers.
//
// Key rules:
//   - MC: always completed R1+R2. Penalty replaces R3 and R4.
//   - WD/DQ: can happen in any round. If a player starts a round but doesn't
//     finish it (e.g., withdraws on hole 12 of R3), their partial round score
//     is THROWN OUT and replaced with the penalty. Only fully completed rounds
//     count toward their actual score.
//
// completedRounds (written by the sync from ESPN data):
//   - MC → 2 (cut is always after R2)
//   - WD/DQ between rounds (finished R2, withdrew before R3) → 2
//   - WD/DQ mid-round (started R3, withdrew on hole 12) → 2 (partial R3 thrown out)
//   - WD before starting any round → 0
//
// mcPenaltyRule options (from settings.mcPenaltyRule):
//   'worstPlusOne' (default) — worst active score of the day + 1 per missed round
//   'worstScore'             — worst active score of the day per missed round
//   'fixed5'                 — +5 per missed round
//   'fixed10'                — +10 per missed round
//   'zero'                   — treat MC/WD as even par (effectiveScore = 0)
export function mcEffectiveScore(espnScore, worstRoundScores, mcPenaltyRule) {
  if (!espnScore) return 0
  if (!espnScore.isCut && !espnScore.isWD) return espnScore.totalScore ?? 0

  const rule = mcPenaltyRule || 'worstPlusOne'

  // 'zero' rule: MC/WD players treated as even par
  if (rule === 'zero') return 0

  // ── Determine how many rounds were FULLY COMPLETED ──
  // Primary: completedRounds written by the sync (uses ESPN thru/status to
  // distinguish "finished round then withdrew" from "withdrew mid-round").
  // Fallback: MC = 2. WD/DQ without completedRounds = assume roundsPlayed - 1
  // (conservative — treats their last linescored round as partial).
  let completed
  if (espnScore.completedRounds !== undefined && espnScore.completedRounds !== null) {
    completed = espnScore.completedRounds
  } else if (espnScore.isCut) {
    completed = 2
  } else {
    // WD/DQ fallback when completedRounds hasn't been written yet.
    // Conservative: assume last round was partial unless roundsPlayed is 0.
    const rp = espnScore.roundsPlayed ?? 0
    completed = Math.max(0, rp - 1)
  }

  // ── Base score: sum of only fully completed rounds ──
  const rdScores = [espnScore.rd1 ?? 0, espnScore.rd2 ?? 0, espnScore.rd3 ?? 0, espnScore.rd4 ?? 0]
  let base = 0
  for (let i = 0; i < Math.min(completed, 4); i++) {
    base += rdScores[i]
  }

  // ── Penalty per missed/incomplete round ──
  const penaltyForRound = (rdKey) => {
    const worst = worstRoundScores[rdKey]
    switch (rule) {
      case 'worstPlusOne': return worst !== null ? worst + 1 : 0
      case 'worstScore':   return worst !== null ? worst : 0
      case 'fixed5':       return 5
      case 'fixed10':      return 10
      default:             return worst !== null ? worst + 1 : 0
    }
  }

  // Add penalty for every round from completed+1 through 4,
  // but only if that round has actually started in the tournament
  // (worstRoundScores[rdKey] !== null means active players have scores for it).
  const roundKeys = ['rd1', 'rd2', 'rd3', 'rd4']
  let score = base
  for (let i = completed; i < 4; i++) {
    if (worstRoundScores[roundKeys[i]] !== null) {
      score += penaltyForRound(roundKeys[i])
    }
  }

  return score
}

// ── Compute a team's total score ──────────────────────────────────────────────
// Shared by Leaderboard, MyTeams, Stats — single source of truth.
// golferIds: array of "groupId_espnId" strings
// groups: array of group objects with .golfers[]
// scoreMap: name-keyed score map from buildScoreMap
// espnIdMap: espnId-keyed map from buildEspnIdMap
// countingCount: number of best scores to count
// worstRoundScores: { rd1, rd2, rd3, rd4 } from computeWorstRoundScores
// mcPenaltyRule: string from settings.mcPenaltyRule
export function computeTeamScore(golferIds, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule) {
  if (!golferIds || golferIds.length === 0) return { score: 0, players: [] }

  const allGroupGolfers = (groups || []).flatMap(g => g.golfers || [])

  const players = golferIds.map(id => {
    const golfer = allGroupGolfers.find(g => g.id === id)
    if (!golfer) return null
    const espnId = id.split('_').slice(1).join('_') || null
    const espnScore = findScoreByIdOrName(golfer.name, espnId, scoreMap, espnIdMap)
    const isCut = espnScore?.isCut || false
    const isWD = espnScore?.isWD || false
    const totalScore = espnScore?.totalScore ?? 0
    const effectiveScore = mcEffectiveScore(espnScore, worstRoundScores, mcPenaltyRule)
    const thruVal = espnScore?.thru || '-'
    const hasStarted = !!(espnScore?.hasStarted || (espnScore?.roundsPlayed ?? 0) > 0)
    const completedRounds = espnScore?.completedRounds ?? (isCut ? 2 : isWD ? Math.max(0, (espnScore?.roundsPlayed ?? 0) - 1) : null)
    const roundsPlayed = espnScore?.roundsPlayed ?? 0
    return {
      id,
      name: golfer.name,
      headshot: golfer.headshot || '',
      lastName: golfer.name.split(' ').slice(-1)[0],
      totalScore,
      effectiveScore,
      position: espnScore?.position || '-',
      thru: thruVal,
      hasStarted,
      completedRounds,
      roundsPlayed,
      isCut,
      isWD,
      rd1: espnScore?.rd1 ?? 0,
      rd2: espnScore?.rd2 ?? 0,
      rd3: espnScore?.rd3 ?? 0,
      rd4: espnScore?.rd4 ?? 0,
    }
  }).filter(Boolean)
    .sort((a, b) => a.effectiveScore - b.effectiveScore)

  const counting = players.slice(0, countingCount)
  const score = counting.reduce((sum, p) => sum + p.effectiveScore, 0)

  const playersWithEffective = players.map((p, i) => ({
    ...p,
    penalized: i < countingCount && (p.isCut || p.isWD),
  }))

  return { score, players: playersWithEffective }
}

// ── Common formatting helpers ────────────────────────────────────────────────
export function fmtScore(score) {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}

export function scoreColor(score) {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'text-gray-700'
  return n < 0 ? 'text-red-700' : 'text-gray-800'
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

// ── Thru / tee-time display ───────────────────────────────────────────────────
export function fmtThru(thru, isCut, isWD) {
  if (isCut) return 'MC'
  if (isWD) return 'WD'
  if (!thru || thru === '-' || thru === 'CUT') return ''
  if (thru === 'F') return 'F'
  // Strict check: only pure digit strings are hole numbers (not "1:30 PM")
  if (/^\d+$/.test(thru) && parseInt(thru) > 0) return `Thru ${thru}`
  // Tee time — strip seconds only if present: "10:05:00 AM" → "10:05 AM"
  const cleaned = thru.replace(/(\d{1,2}:\d{2}):\d{2}(\s*(AM|PM))/i, '$1$2').trim()
  return cleaned
}

// ── Is a golfer "not started" this round? ─────────────────────────────────────
export function isNotStarted(thru) {
  if (!thru || thru === '-' || thru === 'F' || thru === 'CUT') return false
  const n = parseInt(thru)
  if (!isNaN(n)) return false
  return true
}

// ── Round cell display (active round aware) ───────────────────────────────────
export function fmtRoundCell(val, isActiveRound, thru, isMC, roundTeeTime) {
  const fmt = (v) => {
    if (v === null || v === undefined) return '—'
    if (v === 0) return 'E'
    return v > 0 ? `+${v}` : `${v}`
  }
  // Helper to compact tee time strings for narrow columns:
  // "12:55:00 PM" → "12:55", "1:30 PM" → "1:30"
  const cleanTeeTime = (t) => {
    if (!t) return '—'
    let s = t.replace(/(\d{1,2}:\d{2}):\d{2}(\s*(AM|PM))?/i, '$1').trim()
    s = s.replace(/\s*(AM|PM)/i, '').trim()
    return s || '—'
  }

  if (!isActiveRound) return fmt(val)
  if (isMC) return val !== 0 ? fmt(val) : '—'
  if (val !== 0) return fmt(val)
  // val is 0 for the active round — distinguish between:
  //   "in progress at even par" → thru is purely a number like "6" → show E
  //   "hasn't started this round" → thru is a tee time like "1:30 PM", or 'F', or dash
  if (!thru || thru === '-' || thru === '0' || thru === 0) {
    return roundTeeTime ? cleanTeeTime(roundTeeTime) : '—'
  }
  // Strict check: thru is a hole number ONLY if it's purely digits (e.g. "6", "14")
  // This avoids matching tee times like "1:30 PM" which parseInt would parse as 1
  if (/^\d+$/.test(thru) && parseInt(thru) > 0) return 'E'  // mid-round at even
  // thru === 'F' means they finished the PREVIOUS round but haven't started this one
  if (thru === 'F') return roundTeeTime ? cleanTeeTime(roundTeeTime) : '—'
  // Anything else is a tee time string — display it
  return cleanTeeTime(thru)
}

// ── Format golfer score for leaderboard expanded row ─────────────────────────
export function fmtGolferScore(isCut, isWD, totalScore, effectiveScore, thru) {
  if (isCut) return effectiveScore !== undefined && effectiveScore !== totalScore
    ? `MC (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
    : 'MC'
  if (isWD) return effectiveScore !== undefined && effectiveScore !== totalScore
    ? `WD (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
    : 'WD'
  if (isNotStarted(thru)) return fmtThru(thru, false, false)
  const n = Number(totalScore)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}
