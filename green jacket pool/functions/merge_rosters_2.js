const admin = require('firebase-admin')
const serviceAccount = require('./serviceAccountKey.json')
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
const db = admin.firestore()

async function mergeRosters(canonicalEmail, ...dupeEmails) {
  console.log(`\nMerging into ${canonicalEmail}`)
  const canonSnap = await db.collection('rosters').doc(canonicalEmail).get()
  const canon = canonSnap.exists ? canonSnap.data() : { email: canonicalEmail, years: {} }
  let mergedYears = { ...(canon.years || {}) }

  for (const dupe of dupeEmails) {
    const snap = await db.collection('rosters').doc(dupe).get()
    if (!snap.exists) { console.log(`  ${dupe}: not found, skipping`); continue }
    const dupeYears = snap.data().years || {}
    console.log(`  ${dupe} → years: ${Object.keys(dupeYears).join(', ') || 'none'}`)
    for (const [year, picks] of Object.entries(dupeYears)) {
      if (!mergedYears[year]) {
        mergedYears[year] = picks
      } else {
        const allNums = new Set([...mergedYears[year].map(e => e.entryNumber), ...picks.map(e => e.entryNumber)])
        const merged = []
        for (const num of allNums) {
          merged.push(mergedYears[year].find(e => e.entryNumber === num) || picks.find(e => e.entryNumber === num))
        }
        mergedYears[year] = merged.sort((a,b) => a.entryNumber - b.entryNumber)
      }
    }
  }

  await db.collection('rosters').doc(canonicalEmail).set({
    email: canonicalEmail,
    playerName: canon.playerName || '',
    years: mergedYears,
    lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
  })
  console.log(`  ✓ Written to ${canonicalEmail}`)

  for (const dupe of dupeEmails) {
    const snap = await db.collection('rosters').doc(dupe).get()
    if (snap.exists) {
      await db.collection('rosters').doc(dupe).delete()
      console.log(`  ✓ Deleted ${dupe}`)
    }
  }
}

async function main() {
  await mergeRosters('camerondlincoln@gmail.com', 'cameronthegoose@gmail.com')
  await mergeRosters('mrhershfield@gmail.com',     'mjhfield@gmail.com')
  await mergeRosters('bmonzon@umich.edu',           'monzon.brandon@gmail.com')
  console.log('\nAll done!')
  process.exit(0)
}
main().catch(err => { console.error(err); process.exit(1) })
