// ─── golfUtils.js ─────────────────────────────────────────────────────────────
// Shared utilities for score lookups, name normalization, MC penalty scoring,
// tee-time / thru formatting, and display helpers.
// Used by Leaderboard, MyTeams, Stats, Players, History.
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
export function fmtThru(thru, isCut, isWD) {
  if (isCut) return 'MC'
  if (isWD) return 'WD'
  if (!thru || thru === '-' || thru === 'CUT') return ''
  if (thru === 'F') return 'F'
  const n = parseInt(thru)
  if (!isNaN(n) && n > 0) return `T${n}`
  const cleaned = thru.replace(/:(\d{2})(\s*(AM|PM))/i, '$2').trim()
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
export function fmtRoundCell(val, isActiveRound, thru, isMC) {
  const fmt = (v) => {
    if (v === null || v === undefined) return '—'
    if (v === 0) return 'E'
    return v > 0 ? `+${v}` : `${v}`
  }
  if (!isActiveRound) return fmt(val)
  if (isMC) return val !== 0 ? fmt(val) : '—'
  if (val !== 0) return fmt(val)
  if (!thru || thru === '-' || thru === '0' || thru === 0) return '—'
  const thruNum = parseInt(thru)
  if (!isNaN(thruNum) && thruNum > 0) return 'E'
  if (thru === 'F') return 'E'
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


// ═══════════════════════════════════════════════════════════════════════════════
// Display & formatting helpers — consolidated from all components
// ═══════════════════════════════════════════════════════════════════════════════

// ── Format score for display ──────────────────────────────────────────────────
// Universal: E for zero, +N for positive, -N for negative.
export function fmtScore(score) {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}

// ── Score color (Tailwind class) ──────────────────────────────────────────────
// Consistent across all views:
//   under par → red-600, over par → gray-800, even → gray-600
export function scoreColor(score) {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'text-gray-600'
  return n < 0 ? 'text-red-600' : 'text-gray-800'
}

// ── Ordinal suffix ────────────────────────────────────────────────────────────
// 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd", etc.
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

// ── Extract last name ─────────────────────────────────────────────────────────
export function getLastName(fullName) {
  if (!fullName) return ''
  const parts = fullName.trim().split(' ')
  return parts.length > 1 ? parts[parts.length - 1] : fullName
}

// ── Format score with MC/WD penalty ───────────────────────────────────────────
// Shows "MC (+8)" or "WD (+12)" when effective differs from raw, plain "MC"/"WD" otherwise.
export function fmtScoreWithPenalty(score, effectiveScore) {
  if (!score) return '-'
  const { isCut, isWD, totalScore } = score
  const label = isCut ? 'MC' : isWD ? 'WD' : null
  if (!label) return fmtScore(totalScore)
  if (effectiveScore !== undefined && effectiveScore !== totalScore) {
    return `${label} (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
  }
  return label
}

// ── Compute team score ────────────────────────────────────────────────────────
// Shared logic for ranking entries on the leaderboard and MyTeams.
export function computeTeamScore(golferIds, groups, scoreMap, countingCount, worstRoundScores = {}) {
  if (!golferIds || golferIds.length === 0) return { score: 0, players: [] }
  const allGroupGolfers = (groups || []).flatMap(g => g.golfers || [])
  const players = golferIds.map(id => {
    const golfer = allGroupGolfers.find(g => g.id === id)
    if (!golfer) return null
    const espnScore = findScore(golfer.name, scoreMap)
    const isCut = espnScore?.isCut || false
    const isWD = espnScore?.isWD || false
    const totalScore = espnScore?.totalScore ?? 0
    const effectiveScore = mcEffectiveScore(espnScore ? { ...espnScore, isCut, isWD } : null, worstRoundScores)
    return {
      id,
      name: golfer.name,
      lastName: getLastName(golfer.name),
      totalScore,
      effectiveScore,
      position: espnScore?.position || '-',
      thru: espnScore?.thru || '-',
      isCut,
      isWD,
    }
  }).filter(Boolean).sort((a, b) => a.effectiveScore - b.effectiveScore)
  const counting = players.slice(0, countingCount)
  const score = counting.reduce((sum, p) => sum + p.effectiveScore, 0)
  const playersWithEffective = players.map((p, i) => ({ ...p, penalized: i < countingCount && (p.isCut || p.isWD) }))
  return { score, players: playersWithEffective }
}

// ── Payout calculator ─────────────────────────────────────────────────────────
// Shared between Leaderboard and MyTeams. Takes settings, entry count,
// and a ranked entries array (each entry needs a .rank number).
export function computePayouts(settings, totalEntries, rankedEntries) {
  const splits = settings.payoutSplits
  const entryFee = parseFloat(settings.entryFee) || 0
  const prizePool = entryFee * totalEntries
  if (!splits || splits.length === 0 || prizePool === 0) return {}
  const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)
  if (splitSum === 0) return {}
  const looksLikeDollars = prizePool > 0 && Math.abs(splitSum - prizePool) < prizePool * 0.5 && splitSum > 200
  const baseAmounts = {}
  splits.forEach((val, i) => {
    const v = parseFloat(val) || 0
    baseAmounts[i + 1] = looksLikeDollars ? v : (v / splitSum) * prizePool
  })
  const rankGroups = {}
  rankedEntries.forEach(e => {
    const r = parseInt(e.rank)
    if (!rankGroups[r]) rankGroups[r] = 0
    rankGroups[r]++
  })
  const map = {}
  Object.entries(rankGroups).forEach(([rank, tieCount]) => {
    const r = parseInt(rank)
    if (tieCount === 1) {
      if (baseAmounts[r]) map[r] = Math.round(baseAmounts[r])
    } else {
      let combined = 0
      for (let i = 0; i < tieCount; i++) combined += baseAmounts[r + i] || 0
      if (combined > 0) map[r] = Math.round(combined / tieCount)
    }
  })
  return map
}

// ── Avatar helpers ────────────────────────────────────────────────────────────
// Consistent green palette for initials avatars across all views.
export const AVATAR_COLORS = ['#1a5c38', '#2d6a4f', '#1b4332', '#40916c', '#52b788']

export function getAvatarColor(name) {
  return AVATAR_COLORS[(name?.charCodeAt(0) || 0) % AVATAR_COLORS.length]
}

export function getInitials(name) {
  const parts = (name || '').trim().split(' ')
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
  return (parts[0]?.[0] || '?').toUpperCase()
}
