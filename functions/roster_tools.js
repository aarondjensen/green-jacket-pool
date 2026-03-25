const admin = require('firebase-admin')
const serviceAccount = require('./serviceAccountKey.json')
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
const db = admin.firestore()

// ── 1. Merge multiple roster docs into one canonical email ────────────────────
async function mergeRosters(canonicalEmail, ...dupeEmails) {
  console.log(`\nMerging into ${canonicalEmail}`)
  console.log(`Sources: ${dupeEmails.join(', ')}`)

  const canonSnap = await db.collection('rosters').doc(canonicalEmail).get()
  const canon = canonSnap.exists ? canonSnap.data() : { email: canonicalEmail, years: {} }

  let mergedYears = { ...(canon.years || {}) }

  for (const dupe of dupeEmails) {
    const snap = await db.collection('rosters').doc(dupe).get()
    if (!snap.exists) { console.log(`  ${dupe}: not found, skipping`); continue }
    const data = snap.data()
    const dupeYears = data.years || {}
    console.log(`  ${dupe} has years: ${Object.keys(dupeYears).join(', ') || 'none'}`)

    for (const [year, picks] of Object.entries(dupeYears)) {
      if (!mergedYears[year]) {
        // Year only exists in dupe — take it
        mergedYears[year] = picks
        console.log(`    Added year ${year} from ${dupe}`)
      } else {
        // Both have this year — merge entries by entryNumber, canonical wins conflicts
        const canonEntries = mergedYears[year]
        const dupeEntries = picks
        const allEntryNums = new Set([
          ...canonEntries.map(e => e.entryNumber),
          ...dupeEntries.map(e => e.entryNumber)
        ])
        const merged = []
        for (const num of allEntryNums) {
          const ce = canonEntries.find(e => e.entryNumber === num)
          const de = dupeEntries.find(e => e.entryNumber === num)
          merged.push(ce || de) // canonical wins
        }
        mergedYears[year] = merged.sort((a,b) => a.entryNumber - b.entryNumber)
        console.log(`    Merged year ${year} (${merged.length} entries)`)
      }
    }
  }

  // Write merged doc
  await db.collection('rosters').doc(canonicalEmail).set({
    email: canonicalEmail,
    playerName: canon.playerName || '',
    years: mergedYears,
    lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
  })
  console.log(`  ✓ Written to ${canonicalEmail}`)

  // Delete dupes
  for (const dupe of dupeEmails) {
    const snap = await db.collection('rosters').doc(dupe).get()
    if (snap.exists) {
      await db.collection('rosters').doc(dupe).delete()
      console.log(`  ✓ Deleted ${dupe}`)
    }
  }
}

// ── 2. Find potential duplicates by matching playerName ───────────────────────
async function findDuplicates() {
  console.log('\nScanning for potential duplicate rosters by name...\n')
  const snap = await db.collection('rosters').get()
  const byName = {}
  snap.forEach(doc => {
    const data = doc.data()
    const name = (data.playerName || '').toLowerCase().trim()
    if (!name) return
    if (!byName[name]) byName[name] = []
    byName[name].push({ email: doc.id, years: Object.keys(data.years || {}).sort() })
  })

  const dupes = Object.entries(byName).filter(([, docs]) => docs.length > 1)
  if (dupes.length === 0) {
    console.log('No duplicates found by name.')
    return
  }
  console.log(`Found ${dupes.length} names with multiple emails:\n`)
  for (const [name, docs] of dupes.sort((a,b) => a[0].localeCompare(b[0]))) {
    console.log(`  ${name}`)
    for (const d of docs) {
      console.log(`    ${d.email}  (years: ${d.years.join(', ') || 'none'})`)
    }
  }
}

// ── Run ───────────────────────────────────────────────────────────────────────
async function main() {
  // Merge Andy Harris's 3 emails into his Gmail
  await mergeRosters(
    'andrew.harrisa2@gmail.com',   // canonical
    'aharris@bdops.com',            // work email
    'aharris@bdop.com'              // typo
  )

  // Scan for other potential duplicates
  await findDuplicates()

  console.log('\nDone!')
  process.exit(0)
}

main().catch(err => { console.error(err); process.exit(1) })
