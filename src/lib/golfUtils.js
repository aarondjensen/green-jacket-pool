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

// ── MC / WD effective score ───────────────────────────────────────────────────
// For cut/WD golfers, add penalty strokes for each round they missed.
export function mcEffectiveScore(espnScore, worstRoundScores) {
  if (!espnScore) return 0
  if (!espnScore.isCut && !espnScore.isWD) return espnScore.totalScore ?? 0
  let score = espnScore.totalScore ?? 0
  if (worstRoundScores?.rd3 != null) score += worstRoundScores.rd3 + 1
  if (worstRoundScores?.rd4 != null) score += worstRoundScores.rd4 + 1
  return score
}

// ── Thru / tee-time display ───────────────────────────────────────────────────
// Returns a human-readable string for a golfer's current round status.
//
// thru field values from Firestore (set by Cloud Function / Admin sync):
//   "F"         → finished the round
//   "6"         → in progress, thru hole 6
//   "10:05 AM"  → hasn't teed off, tee time
//   "CUT"       → missed cut
//   "-"         → unknown / not started
//
// Returns one of:
//   "F"         → finished
//   "T6"        → thru 6 holes
//   "10:05 AM"  → tee time (not started)
//   ""          → nothing useful to show
export function fmtThru(thru, isCut, isWD) {
  if (isCut) return 'MC'
  if (isWD) return 'WD'
  if (!thru || thru === '-' || thru === 'CUT') return ''
  if (thru === 'F') return 'F'
  const n = parseInt(thru)
  if (!isNaN(n) && n > 0) return `Thru ${n}`
  // Looks like a tee time — strip any seconds component
  const cleaned = thru.replace(/:(\d{2})(\s*(AM|PM))/i, '$2').trim()
  return cleaned
}

// ── Is a golfer "not started" this round? ─────────────────────────────────────
// Returns true when thru contains a tee time (not a hole number, not F/CUT).
export function isNotStarted(thru) {
  if (!thru || thru === '-' || thru === 'F' || thru === 'CUT') return false
  const n = parseInt(thru)
  if (!isNaN(n)) return false  // it's a hole number or 0
  return true  // it's a tee time string
}

// ── Round cell display (active round aware) ───────────────────────────────────
// For the currently active round, uses thru to distinguish "E" from "not started".
// For completed rounds, treats 0 as E always.
export function fmtRoundCell(val, isActiveRound, thru, isMC) {
  const fmt = (v) => {
    if (v === null || v === undefined) return '—'
    if (v === 0) return 'E'
    return v > 0 ? `+${v}` : `${v}`
  }
  // Completed rounds (not active): always show score, 0 = E
  if (!isActiveRound) return fmt(val)
  if (isMC) return val !== 0 ? fmt(val) : '—'
  if (val !== 0) return fmt(val)
  // val is 0 on the active round — use thru to distinguish E from not-started
  if (!thru || thru === '-' || thru === '0' || thru === 0) return '—'
  const thruNum = parseInt(thru)
  if (!isNaN(thruNum) && thruNum > 0) return 'E'  // in progress at even par
  if (thru === 'F') return 'E'                      // finished at even par
  // thru is a tee time string — player hasn't started this round yet, show tee time
  return thru.replace(/:(\d{2})(\s*(AM|PM))/i, '$2').trim() || '—'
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