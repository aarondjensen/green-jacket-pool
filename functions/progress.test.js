// Round-progress fields written next to the audited scores (scoring.js progressFields / withProgress).
// The audited score fields must stay byte-identical; these only ADD keys.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), zlib = require('zlib'), path = require('path')
const { computeEventScores, withProgress, progressFields } = require('./scoring')

const fmt = iso => `T(${iso})`
const P = o => ({ id: '1', name: 'A B', position: 'T5', totalScore: 0, holes: 0, phase: '', teeTime: null, linescores: [], status: '', isCut: false, isWD: false, ...o })
const ls = (...v) => v.map(toPar => ({ toPar }))

test('not started: no fields, tee time recorded for round 1', () => {
  assert.deepEqual(progressFields(P({ phase: 'pre', teeTime: 'X', linescores: ls('-', '-', '-', '-') }), fmt), { teeTime1: 'T(X)' })
  assert.deepEqual(progressFields(P({}), fmt), {})
})

test('between rounds: started, rounds played, next tee time (even par counts as played)', () => {
  const f = progressFields(P({ phase: 'pre', teeTime: 'X', linescores: ls('E', '-', '-', '-') }), fmt)
  assert.deepEqual(f, { hasStarted: true, roundsPlayed: 1, teeTime2: 'T(X)' })
})

test('on course: no tee time field', () => {
  const f = progressFields(P({ phase: 'in', holes: 7, teeTime: 'X', totalScore: -2, linescores: ls('-3', '+1', '-', '-') }), fmt)
  assert.deepEqual(f, { hasStarted: true, roundsPlayed: 2 })
})

test('cut always completed 2 rounds', () => {
  const f = progressFields(P({ isCut: true, status: 'CUT', linescores: ls('+2', '+3', '-', '-') }), fmt)
  assert.equal(f.completedRounds, 2); assert.equal(f.hasStarted, true)
})

test('WD flagged as cut by the feed (pre-cut withdrawal) counts the rounds actually played', () => {
  const f = progressFields(P({ status: 'WD', isWD: true, isCut: true, holes: 0, linescores: ls('-3', '-', '-') }), fmt)
  assert.equal(f.completedRounds, 1)
})

test('WD: before playing = 0; between rounds keeps them; mid-round throws the partial round out', () => {
  assert.equal(progressFields(P({ status: 'WD', isWD: true }), fmt).completedRounds, 0)
  assert.equal(progressFields(P({ status: 'WD', isWD: true, holes: 0, linescores: ls('-1', '+2', '-', '-') }), fmt).completedRounds, 2)
  assert.equal(progressFields(P({ status: 'WD', isWD: true, holes: 12, linescores: ls('-1', '+2', '+1', '-') }), fmt).completedRounds, 2)
  assert.equal(progressFields(P({ status: 'DQ', isWD: true, holes: 18, linescores: ls('-1', '+2', '+1', '-') }), fmt).completedRounds, 3)
})

test('league rule examples: WD on hole 17 of R1 loses all four rounds; WD after 1 hole of R2 keeps only R1', () => {
  const players = [
    P({ name: 'Early Out', status: 'WD', isWD: true, holes: 17, linescores: ls('+1', '-', '-', '-') }),
    P({ name: 'Second Rd', status: 'WD', isWD: true, holes: 1, linescores: ls('-2', 'E', '-', '-') }),
    P({ name: 'After Two', status: 'DQ', isWD: true, holes: 0, linescores: ls('-1', '+3', '-', '-') }),
  ]
  const { docs } = computeEventScores(players)
  const out = Object.fromEntries(withProgress(docs, players, fmt).map(d => [d.data.fullName, d.data]))
  const penalty = r => docs.find(d => d.data.fullName === r).data  // stored penalty values before overrides
  assert.equal(out['Early Out'].completedRounds, 0)
  assert.equal(out['Early Out'].rd1, penalty('Early Out').rd1, 'R1 abandoned on hole 17 stays a penalty round')
  assert.equal(out['Second Rd'].completedRounds, 1)
  assert.equal(out['Second Rd'].rd1, -2, 'R1 untouched (real score)')
  assert.equal(out['Second Rd'].rd2, penalty('Second Rd').rd2, 'R2 abandoned: penalty')
  assert.equal(out['Second Rd'].rd3, penalty('Second Rd').rd3)
  assert.equal(out['After Two'].completedRounds, 2)
  assert.equal([out['After Two'].rd1, out['After Two'].rd2].join(), '-1,3')
})

test('round 4 stays at 0 while an earlier round is in progress (in-progress score lands in that round)', () => {
  const players = [
    // R1 -1 done, R2 in progress with no entry yet: total already -3
    P({ name: 'Mid Two', phase: 'in', holes: 9, totalScore: -3, linescores: ls('-1', '-', '-', '-') }),
    // R1+R2 done (-1, -2), R3 in progress, entry blank: total -6
    P({ name: 'Mid Three', phase: 'in', holes: 5, totalScore: -6, linescores: ls('-1', '-2', '-', '-') }),
    // R3 done, R4 in progress, entry blank: this IS round 4
    P({ name: 'Mid Four', phase: 'in', holes: 5, totalScore: -9, linescores: ls('-1', '-2', '-3', '-') }),
    // consistent feed: nothing to move
    P({ name: 'Steady', phase: 'post', holes: 18, totalScore: -3, linescores: ls('-1', '-2', '-', '-') }),
  ]
  const { docs } = computeEventScores(players)
  const out = Object.fromEntries(withProgress(docs, players, fmt).map(d => [d.data.fullName, d.data]))
  const rds = n => [out[n].rd1, out[n].rd2, out[n].rd3, out[n].rd4].join()
  assert.equal(rds('Mid Two'), '-1,-2,0,0')
  assert.equal(rds('Mid Three'), '-1,-2,-3,0')
  assert.equal(rds('Mid Four'), '-1,-2,-3,-3')
  assert.equal(rds('Steady'), '-1,-2,0,0')
  for (const n of Object.keys(out)) assert.equal(out[n].totalScore, players.find(p => p.name === n).totalScore, 'total is never changed')
})

test('withProgress leaves every audited field untouched, over the whole recorded corpus', () => {
  const corpus = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'test-data', 'corpus.json.gz'))))
  let checked = 0
  for (const id of Object.keys(corpus)) {
    const players = corpus[id].players
    const { docs } = computeEventScores(players)
    const merged = withProgress(docs, players)
    merged.forEach((m, i) => {
      const wd = players[i].status === 'WD' || players[i].status === 'DQ'
      for (const k of Object.keys(docs[i].data)) {
        if (wd && /^(rd[1-4]|totalScore)$/.test(k)) continue // WD/DQ: completed rounds take their real score
        assert.deepEqual(m.data[k], docs[i].data[k], `${id} ${docs[i].docId} ${k}`)
      }
      if (wd) {
        const c = m.data.completedRounds
        for (let r = 1; r <= 4; r++) {
          const real = players[i].linescores[r - 1]?.toPar
          if (r <= c) assert.equal(m.data['rd' + r], real === 'E' ? 0 : parseInt(real), `${id} ${docs[i].docId} completed rd${r} is the real score`)
          else assert.equal(m.data['rd' + r], docs[i].data['rd' + r], `${id} ${docs[i].docId} rd${r} stays penalty`)
        }
      }
      assert.equal(m.docId, docs[i].docId)
      const p = players[i]
      if (p.isCut && p.status !== 'WD' && p.status !== 'DQ') assert.equal(m.data.completedRounds, 2)
      if (m.data.roundsPlayed !== undefined) assert.ok(m.data.roundsPlayed >= 1 && m.data.roundsPlayed <= 4)
      if (p.status === 'WD' || p.status === 'DQ') {
        assert.ok(m.data.completedRounds >= 0 && m.data.completedRounds <= (m.data.roundsPlayed || 0))
      }
      checked++
    })
  }
  assert.ok(checked > 10000)
})
