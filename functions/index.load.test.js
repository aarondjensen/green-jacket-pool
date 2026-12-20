// Smoke test: index.js must load and export every function. Catches SDK upgrades that break the
// admin/functions imports (which no other test exercises).
const test = require('node:test')
const assert = require('node:assert')

test('index.js loads and exports all functions', () => {
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-gjp'
  const mod = require('./index.js')
  for (const name of ['syncScores', 'syncScoresScheduled', 'getField', 'getScorecard', 'resetTournament', 'scrapeDatagolfField', 'backupFirestore']) {
    assert.ok(mod[name], `${name} should be exported`)
  }
})

test('auth module loads', () => {
  assert.strictEqual(typeof require('./auth').authorize, 'function')
})
