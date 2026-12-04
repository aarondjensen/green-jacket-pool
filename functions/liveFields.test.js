const test = require('node:test')
const assert = require('node:assert/strict')
const { liveFields, fetchLiveMap } = require('./liveFields')
const fmt = iso => `T:${iso.slice(11, 16)}`
const fb = { position: '-', thru: 'FB' }

test('position and thru come from live', () => {
  assert.deepEqual(liveFields({ position: 'T3', thru: '9' }, {}, fb, fmt), { position: 'T3', thru: '9' })
  assert.deepEqual(liveFields({ position: '1', thru: 'F' }, {}, fb, fmt), { position: '1', thru: 'F' })
})
test('not started: tee time formatted by the caller', () => {
  assert.deepEqual(liveFields({ position: 'T8', thru: '', teeTime: '2026-12-04T17:25:00.000Z' }, {}, fb, fmt), { position: 'T8', thru: 'T:17:25' })
})
test('cut is always CUT/CUT; WD keeps the local position', () => {
  assert.deepEqual(liveFields({ position: 'CUT', thru: '' }, { isCut: true }, fb, fmt), { position: 'CUT', thru: 'CUT' })
  assert.deepEqual(liveFields({ position: 'WD', thru: '' }, { isWD: true }, fb, fmt), { position: '-', thru: 'FB' })
})
test('no live row, or empty live fields, falls back to local values', () => {
  assert.deepEqual(liveFields(undefined, {}, fb, fmt), fb)
  assert.deepEqual(liveFields({ position: '', thru: '', teeTime: null }, {}, fb, fmt), fb)
})
test('fetchLiveMap keys by id and returns an empty map on any failure', async () => {
  const ok = async () => ({ ok: true, json: async () => ({ players: [{ id: 7, name: 'A' }, { name: 'no id' }] }) })
  const m = await fetchLiveMap('https://x', '1', ok)
  assert.equal(m.size, 1); assert.equal(m.get('7').name, 'A')
  assert.equal((await fetchLiveMap('https://x', '1', async () => ({ ok: false }))).size, 0)
  assert.equal((await fetchLiveMap('https://x', '1', async () => { throw new Error('x') })).size, 0)
})
