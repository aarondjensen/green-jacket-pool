const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSync, getThru, wdCompletedRounds, getWorstRoundScore } = require('./espn')

const ls = (...vals) => vals.map(v => ({ displayValue: v }))
const active = (name, id, lines, total, status = {}) => ({
  athlete: { displayName: name, id },
  linescores: ls(...lines),
  statistics: [{ name: 'scoreToPar', displayValue: total }],
  status: { type: { name: 'STATUS_ACTIVE' }, displayValue: '', thru: 9, position: { displayValue: 'T5' }, ...status },
})

test('WD player keeps real completed-round scores (not inflated penalty)', () => {
  const field = [
    active('Active One', '1', ['-3', '-2', '-1'], '-6'),
    active('Active Two', '2', ['+1', '+2', '+3'], '+6'),
    {
      athlete: { displayName: 'Wally Withdrew', id: '3' },
      linescores: ls('-1', '+2', '+4'),
      status: { type: { name: 'STATUS_FINISHED' }, displayValue: 'WD', thru: 12 },
    },
  ]
  const { docs } = buildSync(field)
  const wd = docs.find(d => d.docId === 'wally_withdrew').data
  assert.equal(wd.isWD, true)
  assert.equal(wd.rd1, -1)
  assert.equal(wd.rd2, 2)
  // thru 12 + not finished type → R3 was partial
  assert.equal(wd.roundsPlayed, 3)
})

test('wdCompletedRounds throws out a partial round', () => {
  assert.equal(wdCompletedRounds({ status: { type: { name: 'STATUS_ACTIVE' }, thru: 12 } }, 3), 2)
  assert.equal(wdCompletedRounds({ status: { type: { name: 'STATUS_FINISHED' }, thru: 18 } }, 3), 3)
  assert.equal(wdCompletedRounds({ status: { thru: 0 } }, 2), 2)
  assert.equal(wdCompletedRounds({ status: {} }, 0), 0)
})

test('MC players get no pre-filled R3/R4 before those rounds start', () => {
  const field = [
    active('Active One', '1', ['-3', '-2'], '-5'),
    {
      athlete: { displayName: 'Cutty Mark', id: '9' },
      linescores: ls('+4', '+5', '+9', '+9'), // ESPN pre-filled penalty rounds
      status: { type: { name: 'STATUS_CUT' }, displayValue: 'CUT' },
    },
  ]
  const { docs, meta } = buildSync(field)
  const mc = docs.find(d => d.docId === 'cutty_mark').data
  assert.equal(mc.rd3, 0)
  assert.equal(mc.rd4, 0)
  assert.equal(mc.completedRounds, 2)
  assert.equal(meta.worstRd3, null)
  assert.equal(meta.worstRd2, -2)
})

test('active total comes from ESPN, E parses to 0', () => {
  const { docs } = buildSync([active('Even Steven', '5', ['E', 'E'], 'E')])
  assert.equal(docs[0].data.totalScore, 0)
})

test('getThru: scheduled → tee time, finished → F, active → hole', () => {
  assert.equal(getThru({ status: { type: { name: 'STATUS_FINISHED' } } }, false), 'F')
  assert.equal(getThru({ status: { type: { name: 'STATUS_ACTIVE' }, thru: 7 } }, false), '7')
  assert.equal(getThru({ status: {} }, true), 'CUT')
  assert.match(getThru({ status: { type: { name: 'STATUS_SCHEDULED' }, displayValue: '2026-04-10T13:05:00Z' } }, false), /\d:\d{2}/)
})

test('worst round ignores cut/WD and unplayed rounds', () => {
  const field = [
    active('A', '1', ['-1', '-', '-'], '-1'),
    active('B', '2', ['+3', '-', '-'], '+3'),
    { athlete: { displayName: 'C', id: '3' }, linescores: ls('+9'), status: { displayValue: 'WD' } },
  ]
  assert.equal(getWorstRoundScore(field, 0), 3)
  assert.equal(getWorstRoundScore(field, 1), null)
})
