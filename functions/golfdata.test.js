const test = require('node:test')
const assert = require('node:assert/strict')
const { fetchScorecard, fetchDatagolfField, fetchFieldPhotos } = require('./golfdata')

const ok = json => async () => ({ ok: true, status: 200, json: async () => json })

test('scorecard: passes rounds through and encodes the ids in the URL', async () => {
  let seen
  const r = await fetchScorecard('401', '48 48', async url => { seen = url; return { ok: true, json: async () => ({ rounds: [{ number: 1, holes: [] }] }) } })
  assert.match(seen, /\/api\/v1\/scorecard\?event=401&athlete=48%2048$/)
  assert.deepEqual(r, { rounds: [{ number: 1, holes: [] }] })
})

test('scorecard: null on error status, network failure, or a payload without rounds', async () => {
  assert.equal(await fetchScorecard('1', '2', async () => ({ ok: false, status: 502 })), null)
  assert.equal(await fetchScorecard('1', '2', async () => { throw new Error('down') }), null)
  assert.equal(await fetchScorecard('1', '2', ok({ error: 'x' })), null)
})

test('datagolf field: returns the players, null when empty or unavailable', async () => {
  assert.deepEqual(await fetchDatagolfField(ok({ players: [{ name: 'A B', datagolfId: '1' }] })), [{ name: 'A B', datagolfId: '1' }])
  assert.equal(await fetchDatagolfField(ok({ players: [] })), null)
  assert.equal(await fetchDatagolfField(async () => ({ ok: false, status: 502 })), null)
})

test('field photos: https URLs only, keyed by the caller normalizer; null when absent', async () => {
  const norm = n => n.toLowerCase()
  const m = await fetchFieldPhotos(norm, ok({ photos: { 'Ann Lee': 'https://img/a.png', 'Bo Kim': 'http://insecure/b.png', 'Cy Park': 5 } }))
  assert.deepEqual([...m.entries()], [['ann lee', 'https://img/a.png']])
  assert.equal(await fetchFieldPhotos(norm, ok({ photos: {} })), null)
  assert.equal(await fetchFieldPhotos(norm, ok({})), null)
  assert.equal(await fetchFieldPhotos(norm, async () => ({ ok: false, status: 502 })), null)
})
