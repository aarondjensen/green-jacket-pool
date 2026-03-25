/**
 * Deletes and reimports a single year's history data cleanly.
 * Usage: node reimport_year.js 2022
 */
const admin = require('firebase-admin')
const serviceAccount = require('./serviceAccountKey.json')
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
const db = admin.firestore()

const year = parseInt(process.argv[2])
if (!year) { console.error('Usage: node reimport_year.js <year>'); process.exit(1) }

function rankLabel(r) {
  if (!r || r === '-') return '-'
  const s = String(r)
  if (s.startsWith('T')) return s
  const n = Math.round(parseFloat(s))
  return isNaN(n) ? '-' : String(n)
}

async function deleteCollection(colRef) {
  let totalDeleted = 0
  while (true) {
    const snap = await colRef.limit(400).get()
    if (snap.empty) break
    const batch = db.batch()
    snap.docs.forEach(doc => batch.delete(doc.ref))
    await batch.commit()
    totalDeleted += snap.docs.length
    console.log(`  Deleted ${totalDeleted} docs so far...`)
    if (snap.docs.length < 400) break
  }
  console.log(`  Total deleted: ${totalDeleted} existing docs`)
}

async function main() {
  console.log(`\nReimporting ${year}...`)
  const entries = require(`./masters_${year}_full.json`)

  // Delete existing entries subcollection first
  const entriesCol = db.collection('history').doc(String(year)).collection('entries')
  await deleteCollection(entriesCol)

  // Write year metadata
  await db.collection('history').doc(String(year)).set({
    year, tournament: 'The Masters',
    entryCount: entries.length,
    uniquePlayers: new Set(entries.map(e => (e.email||'').toLowerCase().trim())).size,
    importedAt: admin.firestore.FieldValue.serverTimestamp(),
  })

  // Write entries
  const BATCH = 400
  let batch = db.batch(), count = 0
  for (const entry of entries) {
    const rn = entry.rankNum || 999
    const docId = ('r' + String(rn).padStart(4,'0') + '_' + entry.teamName.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 60))
    batch.set(entriesCol.doc(docId), {
      teamName: entry.teamName,
      playerName: entry.playerName || '',
      email: (entry.email||'').toLowerCase().trim(),
      entryNumber: entry.entryNumber || 1,
      rank: rankLabel(entry.rank),
      rankNum: rn,
      isTied: String(entry.rank||'').startsWith('T'),
      total: entry.total || 0,
      payout: entry.payout || 0,
      picks: entry.picks || [],
    })
    if (++count % BATCH === 0) { await batch.commit(); batch = db.batch() }
  }
  if (count % BATCH !== 0) await batch.commit()
  console.log(`  ✓ ${count} entries written`)

  // Update rosters — delete year key first, then rewrite
  const byEmail = {}
  for (const entry of entries) {
    const email = (entry.email||'').toLowerCase().trim()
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
  console.log(`\nDone! ${year} reimported cleanly.`)
  process.exit(0)
}

main().catch(err => { console.error(err); process.exit(1) })
