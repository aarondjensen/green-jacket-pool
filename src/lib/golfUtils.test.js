import { describe, it, expect } from 'vitest'
import {
  fieldHasStarted,
  groupsPayload,
  normalizeName, buildScoreMap, buildEspnIdMap, findScore, findScoreByIdOrName,
  mcEffectiveScore, computeTeamScore, rankEntries, isRosterComplete,
  payoutBaseAmounts, payoutsByRank, computePrizePool, fmtScore, fmtThru, fmtRoundCell, ordinal,
} from './golfUtils'

const rec = (fullName, extra = {}) => ({
  fullName, normalizedFullName: normalizeName(fullName),
  normalizedLastName: normalizeName(fullName.split(' ').slice(1).join(' ')),
  totalScore: 0, ...extra,
})

describe('normalizeName', () => {
  it('strips accents and special letters', () => {
    expect(normalizeName('Nicolai Højgaard')).toBe('nicolai hojgaard')
    expect(normalizeName('Ludvig Åberg')).toBe('ludvig aberg')
    expect(normalizeName("  Joaquín  Niemann ")).toBe('joaquin  niemann')
  })
})

describe('findScore', () => {
  const field = [
    rec('Tom Kim', { totalScore: -3 }), rec('Si Woo Kim', { totalScore: -1 }),
    rec('Min Woo Lee', { totalScore: 2 }), rec('Byeong Hun An', { totalScore: 5 }),
    rec('Brian Harman', { totalScore: 1 }), rec('Scottie Scheffler', { totalScore: -9 }),
  ]
  const map = buildScoreMap(field)

  it('matches exact full names', () => {
    expect(findScore('Tom Kim', map).totalScore).toBe(-3)
    expect(findScore('Si Woo Kim', map).totalScore).toBe(-1)
  })
  it('does not collide on shared last names', () => {
    expect(findScore('Michael Kim', map)).toBeNull()
  })
  it('never substring-matches (the old "an" bug)', () => {
    expect(findScore('Sam Burns', map)).toBeNull()
    expect(findScore('Brian Harman', map).totalScore).toBe(1)
  })
  it('matches a unique last name when the first initial agrees', () => {
    expect(findScore('Scott Scheffler', map)?.totalScore).toBe(-9)
    expect(findScore('Bubba Scheffler', map)).toBeNull()
  })
  it('matches by initials + last', () => {
    expect(findScore('S.W. Kim', map)?.totalScore).toBe(-1)
  })
  it('returns null for empty input', () => {
    expect(findScore('', map)).toBeNull()
  })
  it('prefers espnId', () => {
    const withIds = [rec('A Player', { espnId: '1', totalScore: 7 })]
    expect(findScoreByIdOrName('Someone Else', '1', buildScoreMap(withIds), buildEspnIdMap(withIds)).totalScore).toBe(7)
  })
})

describe('mcEffectiveScore', () => {
  const worst = { rd1: 4, rd2: 6, rd3: 8, rd4: 9 }
  const cut = { isCut: true, rd1: 1, rd2: 2, totalScore: 3 }
  it('passes through active players', () => {
    expect(mcEffectiveScore({ totalScore: -4 }, worst, 'worstPlusOne')).toBe(-4)
  })
  it('applies worst+1 to the missed rounds', () => {
    expect(mcEffectiveScore(cut, worst, 'worstPlusOne')).toBe(1 + 2 + 9 + 10)
  })
  it('supports other rules', () => {
    expect(mcEffectiveScore(cut, worst, 'worstScore')).toBe(1 + 2 + 8 + 9)
    expect(mcEffectiveScore(cut, worst, 'fixed5')).toBe(3 + 10)
    expect(mcEffectiveScore(cut, worst, 'zero')).toBe(0)
  })
  it('skips penalty for rounds that have not started', () => {
    expect(mcEffectiveScore(cut, { rd1: 4, rd2: 6, rd3: null, rd4: null }, 'worstPlusOne')).toBe(3)
  })
  it('league rule: WD on hole 17 of R1 takes the missed-cut penalty for all four rounds', () => {
    const wd = { isWD: true, rd1: 9, rd2: 9, rd3: 9, rd4: 9, completedRounds: 0 }
    const w = { rd1: 3, rd2: 4, rd3: 5, rd4: 6 }
    expect(mcEffectiveScore(wd, w, 'worstPlusOne')).toBe(4 + 5 + 6 + 7)
  })
  it('league rule: WD after 1 hole of R2 keeps R1 and takes the penalty for R2-R4', () => {
    const wd = { isWD: true, rd1: -2, rd2: 9, rd3: 9, rd4: 9, completedRounds: 1 }
    const w = { rd1: 3, rd2: 4, rd3: 5, rd4: 6 }
    expect(mcEffectiveScore(wd, w, 'worstPlusOne')).toBe(-2 + 5 + 6 + 7)
  })
  it('throws out a partial WD round', () => {
    const wd = { isWD: true, rd1: 0, rd2: 1, rd3: 5, completedRounds: 2 }
    expect(mcEffectiveScore(wd, worst, 'worstPlusOne')).toBe(1 + 9 + 10)
  })
})

describe('ranking & payouts', () => {
  const groups = [
    { id: 1, picksPerGroup: 1, golfers: [{ id: '1_a', name: 'Alpha One' }, { id: '1_b', name: 'Beta Two' }] },
    { id: 2, picksPerGroup: 1, golfers: [{ id: '2_c', name: 'Gamma Three' }, { id: '2_d', name: 'Delta Four' }] },
  ]
  const raw = [
    rec('Alpha One', { espnId: 'a', totalScore: -5 }), rec('Beta Two', { espnId: 'b', totalScore: 2 }),
    rec('Gamma Three', { espnId: 'c', totalScore: -1 }), rec('Delta Four', { espnId: 'd', totalScore: 3 }),
  ]
  const sm = buildScoreMap(raw), im = buildEspnIdMap(raw)
  const wr = { rd1: null, rd2: null, rd3: null, rd4: null }
  const entries = [
    { id: 'e1', golferIds: ['1_a', '2_c'] }, // -6
    { id: 'e2', golferIds: ['1_b', '2_d'] }, // +5
    { id: 'e3', golferIds: ['1_a', '2_c'] }, // -6 (tie with e1)
    { id: 'e4', golferIds: ['1_a'] },        // incomplete
  ]

  it('detects incomplete rosters', () => {
    expect(isRosterComplete(['1_a'], groups)).toBe(false)
    expect(isRosterComplete(['1_a', '2_c'], groups)).toBe(true)
    expect(isRosterComplete([], [])).toBe(true)
  })
  it('ranks with ties and pushes incomplete entries to the bottom, unranked', () => {
    const r = rankEntries(entries, groups, sm, im, 6, wr, 'worstPlusOne')
    expect(r.map(e => [e.id, e.rank])).toEqual([['e1', 1], ['e3', 1], ['e2', 3], ['e4', null]])
  })
  it('splits tied places evenly', () => {
    const r = rankEntries(entries, groups, sm, im, 6, wr, 'worstPlusOne')
    const base = payoutBaseAmounts([60, 30, 10], 300, 'percent') // 180, 90, 30
    expect(payoutsByRank(r, base)).toEqual({ 1: 135, 3: 30 })
  })
  it('honours explicit split type; falls back to heuristic', () => {
    expect(payoutBaseAmounts([200, 100], 300, 'dollars')).toEqual({ 1: 200, 2: 100 })
    expect(payoutBaseAmounts([200, 100], 300)).toEqual({ 1: 200, 2: 100 })
    expect(payoutBaseAmounts([60, 40], 1000)).toEqual({ 1: 600, 2: 400 })
    expect(payoutBaseAmounts([], 100)).toEqual({})
  })
  it('prize pool basis', () => {
    const list = [{ hasPaid: true }, { hasPaid: false }, { hasPaid: true }]
    expect(computePrizePool({ entryFee: 20 }, list)).toBe(60)
    expect(computePrizePool({ entryFee: 20, prizePoolBasis: 'paid' }, list)).toBe(40)
  })
  it('computeTeamScore ignores repeated picks and extras beyond picksPerGroup', () => {
    const one = computeTeamScore(['1_a', '2_c'], groups, sm, im, 2, wr, 'worstPlusOne')
    expect(computeTeamScore(['1_a', '1_a', '2_c'], groups, sm, im, 3, wr, 'worstPlusOne').players).toHaveLength(2)
    expect(computeTeamScore(['1_a', '1_a', '2_c'], groups, sm, im, 3, wr, 'worstPlusOne').score).toBe(one.score)
    // second pick from a one-pick group is dropped (first listed pick wins)
    const extra = computeTeamScore(['2_d', '1_a', '1_b', '2_c'], groups, sm, im, 4, wr, 'worstPlusOne')
    expect(extra.players.map(p => p.id).sort()).toEqual(['1_a', '2_d'])
  })
  it('computeTeamScore counts the best N', () => {
    const { score } = computeTeamScore(['1_a', '1_b', '2_c'], groups, sm, im, 2, wr, 'worstPlusOne')
    expect(score).toBe(-6)
  })
})

describe('formatting', () => {
  it('fmtScore', () => { expect(fmtScore(0)).toBe('E'); expect(fmtScore(3)).toBe('+3'); expect(fmtScore(-2)).toBe('-2') })
  it('ordinal', () => { expect([1, 2, 3, 4, 11, 12, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '21st', '22nd']) })
  it('fmtThru', () => {
    expect(fmtThru('7')).toBe('Thru 7'); expect(fmtThru('F')).toBe('F')
    expect(fmtThru('10:05:00 AM')).toBe('10:05 AM'); expect(fmtThru('-', true)).toBe('MC')
  })
  it('fmtRoundCell shows tee time before a round starts, E mid-round', () => {
    expect(fmtRoundCell(0, true, '7', false, null)).toBe('E')
    expect(fmtRoundCell(0, true, '-', false, '12:55:00 PM')).toBe('12:55')
    expect(fmtRoundCell(-3, false, 'F', false, null)).toBe('-3')
  })
})

describe('groupsPayload', () => {
  it('derives the allowed ids and pick cap the Firestore rules check', () => {
    const groups = [
      { id: 'g1', picksPerGroup: 2, golfers: [{ id: 'g1_1' }, { id: 'g1_2' }, { id: 'g1_3' }] },
      { id: 'g2', golfers: [{ id: 'g2_9' }] },
    ]
    const doc = groupsPayload(groups, { updatedAt: 'x' })
    expect(doc.allowedIds).toEqual(['g1_1', 'g1_2', 'g1_3', 'g2_9'])
    expect(doc.maxPicks).toBe(3)
    expect(doc.updatedAt).toBe('x')
  })
  it('empty groups allow no picks', () => {
    expect(groupsPayload([])).toMatchObject({ allowedIds: [], maxPicks: 0 })
  })
})

describe('fieldHasStarted', () => {
  it('false before any scores', () => {
    expect(fieldHasStarted({}, [{ thru: '9:40 AM' }])).toBe(false)
  })
  it('false mid-R1 while players are on the course', () => {
    expect(fieldHasStarted({ worstRd1: 3 }, [{ thru: '7' }, { thru: '1:10 PM' }])).toBe(false)
  })
  it('true between R1 and R2 when nobody is on course', () => {
    expect(fieldHasStarted({ worstRd1: 3 }, [{ thru: '8:05 AM' }, { thru: 'F' }])).toBe(true)
  })
  it('true once round 2 has scores', () => {
    expect(fieldHasStarted({ worstRd1: 3, worstRd2: 1 }, [{ thru: '4' }])).toBe(true)
  })
})
