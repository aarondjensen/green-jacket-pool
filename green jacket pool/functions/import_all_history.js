const admin = require('firebase-admin')
const serviceAccount = require('./serviceAccountKey.json')
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
const db = admin.firestore()

function normalizeEmail(e) { return (e||'').toLowerCase().trim() }
function rankLabel(r) {
  if (!r || r === '-') return '-'
  const s = String(r)
  if (s.startsWith('T')) return s
  const n = Math.round(parseFloat(s))
  return isNaN(n) ? '-' : String(n)
}

async function importYear(year, entries) {
  console.log(`\nImporting ${year} (${entries.length} entries)...`)
  const BATCH = 400

  await db.collection('history').doc(String(year)).set({
    year, tournament: 'The Masters',
    entryCount: entries.length,
    uniquePlayers: new Set(entries.map(e => normalizeEmail(e.email))).size,
    importedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true })

  // Write entries
  let batch = db.batch(), count = 0
  for (const entry of entries) {
    const rn = entry.rankNum || 999
    const docId = entry.teamName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 80)
    batch.set(
      db.collection('history').doc(String(year)).collection('entries').doc(docId),
      {
        teamName: entry.teamName,
        playerName: entry.playerName || '',
        email: normalizeEmail(entry.email),
        entryNumber: entry.entryNumber || 1,
        rank: rankLabel(entry.rank),
        rankNum: rn,
        isTied: String(entry.rank || '').startsWith('T'),
        total: entry.total || 0,
        payout: entry.payout || 0,
        picks: entry.picks || [],
      }
    )
    if (++count % BATCH === 0) { await batch.commit(); batch = db.batch() }
  }
  if (count % BATCH !== 0) await batch.commit()
  console.log(`  ✓ ${count} entries written`)

  // Write rosters
  const byEmail = {}
  for (const entry of entries) {
    const email = normalizeEmail(entry.email)
    if (!email) continue
    if (!byEmail[email]) byEmail[email] = { email, playerName: entry.playerName || '', entries: [] }
    byEmail[email].entries.push(entry)
  }
  let rb = db.batch(), rc = 0
  for (const [email, person] of Object.entries(byEmail)) {
    rb.set(db.collection('rosters').doc(email), {
      email,
      playerName: person.playerName,
      [`years.${year}`]: person.entries.map(e => ({
        entryNumber: e.entryNumber || 1,
        teamName: e.teamName,
        rank: rankLabel(e.rank),
        rankNum: e.rankNum || 999,
        total: e.total || 0,
        payout: e.payout || 0,
        picks: e.picks || [],
      })),
      lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true })
    if (++rc % BATCH === 0) { await rb.commit(); rb = db.batch() }
  }
  if (rc % BATCH !== 0) await rb.commit()
  console.log(`  ✓ ${rc} roster docs updated`)
}

async function main() {
  const years = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]
  for (const year of years) {
    const data = require(`./masters_${year}_full.json`)
    await importYear(year, data)
  }

  // Update green jackets
  await db.collection('history').doc('greenJackets').set({
    winners: [
      { name: 'Daniel McGrath',   year: 2025 },
      { name: 'Patrick Patton',   year: 2024 },
      { name: 'Kurt Jensen',      year: 2023 },
      { name: 'Ryan McKenzie',    year: 2022 },
      { name: 'Ann Marie Jensen', year: 2021 },
      { name: 'Tim Conlin',       year: 2020 },
      { name: 'Grant Sininger',   year: 2019 },
      { name: 'Prib',             year: 2018 },
      { name: 'Paul Sauter',      year: 2017 },
      { name: 'Andy Harris',      year: 2016 },
    ],
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  })
  console.log('\n✓ Green Jackets updated')
  console.log('\nAll done!')
  process.exit(0)
}

main().catch(err => { console.error(err); process.exit(1) })
