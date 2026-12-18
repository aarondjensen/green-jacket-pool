// Audit of functions/scoring.js against 90 recorded 2025-26 PGA Tour events (cuts, WD/DQ, no-cut, majors, playoffs).
//   test-data/corpus.json.gz         the /live feed for each event (what scoring.js receives)
//   test-data/legacy-golden.json.gz  what the ORIGINAL raw-ESPN code in index.js wrote for the same events
//   test-data/expected.json.gz       what scoring.js writes today (reviewed; the only change vs legacy is position)
// Run: node --test functions/scoring.audit.test.js
// If this fails you changed pool scoring. If that was intended, regenerate expected.json.gz on purpose.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), zlib = require('zlib'), path = require('path')
const { computeEventScores } = require('./scoring')

const load = n => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'test-data', n))))
const corpus = load('corpus.json.gz'), expected = load('expected.json.gz'), legacy = load('legacy-golden.json.gz')
const ids = Object.keys(corpus)

const run = id => {
  const { docs, meta } = computeEventScores(corpus[id].players)
  return { docs: Object.fromEntries(docs.map(d => [d.docId, d.data])), meta: (({ playerCount, ...m }) => ({ playerCount, ...m }))(meta) }
}

test('corpus covers the cases that matter', () => {
  const all = ids.flatMap(id => corpus[id].players)
  assert.ok(ids.length >= 85)
  assert.ok(all.length > 10000)
  assert.ok(all.some(p => p.status === 'CUT') && all.some(p => p.status === 'WD') && all.some(p => p.status === 'DQ'))
  assert.ok(ids.some(id => corpus[id].players.every(p => !p.isCut)), 'has a no-cut event')
})

test('scoring.js reproduces the reviewed expected output on every event', () => {
  for (const id of ids) {
    const got = run(id)
    assert.deepEqual(got.docs, expected[id].docs, `${corpus[id].name} (${id}) docs`)
    assert.deepEqual(got.meta, expected[id].meta, `${corpus[id].name} (${id}) meta`)
  }
})

test('parity with the original raw-ESPN code: identical except position', () => {
  let compared = 0
  for (const id of ids) {
    const got = run(id), old = legacy[id]
    assert.deepEqual(Object.keys(got.docs).sort(), Object.keys(old.docs).sort(), `${id} same golfers`)
    for (const [docId, g] of Object.entries(got.docs)) {
      const o = old.docs[docId]
      const { position: gp, ...gRest } = g, { position: op, ...oRest } = o
      assert.deepEqual(gRest, oRest, `${corpus[id].name} ${docId}`)
      // position: the original always wrote '-' (it read a field ESPN does not send); CUT players matched.
      if (g.isCut) assert.equal(gp, op); else { assert.equal(op, '-'); assert.match(gp, /^T?\d+$/) }
      compared++
    }
    // eslint-disable-next-line no-unused-vars
    const { playerCount: _a, ...gm } = got.meta, { playerCount: _b, ...om } = old.meta
    assert.deepEqual(gm, om, `${corpus[id].name} worst-round meta`)
  }
  assert.ok(compared > 10000, `compared ${compared} golfer docs`)
})

test('thru keeps the original semantics: finished rounds read as the hole count, cut as CUT', () => {
  const docs = Object.values(run(ids[0]).docs)
  assert.ok(docs.every(d => d.isCut ? d.thru === 'CUT' : d.thru === '18'))
})
