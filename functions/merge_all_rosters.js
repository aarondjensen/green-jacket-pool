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
    const yearKeys = Object.keys(dupeYears)
    console.log(`  ${dupe} → years: ${yearKeys.join(', ') || 'none'}`)

    for (const [year, picks] of Object.entries(dupeYears)) {
      if (!mergedYears[year]) {
        mergedYears[year] = picks
      } else {
        const allNums = new Set([
          ...mergedYears[year].map(e => e.entryNumber),
          ...picks.map(e => e.entryNumber)
        ])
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
  console.log(`  ✓ Written`)

  for (const dupe of dupeEmails) {
    const snap = await db.collection('rosters').doc(dupe).get()
    if (snap.exists) {
      await db.collection('rosters').doc(dupe).delete()
      console.log(`  ✓ Deleted ${dupe}`)
    }
  }
}

async function main() {
  await mergeRosters('andrew.roether@gmail.com',   'fantasyfootballplayoffpool@gmail.com')
  await mergeRosters('chrisparker4889@gmail.com',  'christopher.t.parker@adient.com')
  await mergeRosters('dpitz6@gmail.com',            'dpitz2@aol.com')
  await mergeRosters('hhadden@umich.edu',           'hhaddwn@umich.edu')
  await mergeRosters('johnlarrison23@gmail.com',    'johnlarrison23@hotmail.com')
  await mergeRosters('lutzfamily@twc.com',          'david.lutz@mygrande.net')
  await mergeRosters('mikesmcbrayer@gmail.com',     'mikesmcbrayer@yahoo.com')
  await mergeRosters('arcweez06@gmail.com',         'p.w.wesenberg@gmail.com')
  await mergeRosters('rossmartin12@gmail.com',      'ross.martin@chicagobooth.edu')
  await mergeRosters('scottjaw@hotmail.com',        's.row.adds@gmail.com', 'scott.rhoades29@gmail.com', 'srhoades@la-z-boy.com')

  console.log('\nAll merges complete!')
  process.exit(0)
}

main().catch(err => { console.error(err); process.exit(1) })
