const admin = require('firebase-admin')
const serviceAccount = require('./serviceAccountKey.json')
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
const db = admin.firestore()

function normalizeEmail(e) { return (e||'').toLowerCase().trim() }
function normalizeRank(r) {
  if (!r||r==='-') return {rankNum:999,isTied:false}
  const s=String(r)
  if (s.startsWith('T')) return {rankNum:parseInt(s.slice(1))||999,isTied:true}
  return {rankNum:Math.round(parseFloat(s))||999,isTied:false}
}
function rankLabel(r) {
  const {rankNum,isTied}=normalizeRank(r)
  return rankNum>=999?'-':isTied?`T${rankNum}`:String(rankNum)
}

async function importYear(year, entries) {
  console.log(`\nImporting ${year} Masters (${entries.length} entries)...`)
  const BS=400
  const scoringFormat = entries[0]?.note?.includes('prize money') ? 'prizeMoney' : 'toPar'
  await db.collection('history').doc(String(year)).set({
    year, tournament:'The Masters', scoringFormat,
    entryCount:entries.length,
    uniquePlayers:new Set(entries.map(e=>normalizeEmail(e.email))).size,
    importedAt:admin.firestore.FieldValue.serverTimestamp(),
  },{merge:true})
  console.log('  year metadata written')

  let batch=db.batch(),count=0
  for (const entry of entries) {
    const {rankNum,isTied}=normalizeRank(entry.rank)
    const docId=entry.teamName.replace(/[^a-zA-Z0-9]/g,'_').toLowerCase()
    batch.set(db.collection('history').doc(String(year)).collection('entries').doc(docId),
      {teamName:entry.teamName,playerName:entry.playerName,email:normalizeEmail(entry.email),
       entryNumber:entry.entryNumber||1,rank:rankLabel(entry.rank),rankNum,isTied,
       total:entry.total,payout:entry.payout||0,picks:entry.picks,
       groupScores:entry.groupScores||{},tieBreaker:entry.tieBreaker||0,
       ...(entry.note?{note:entry.note}:{})})
    if(++count%BS===0){await batch.commit();batch=db.batch()}
  }
  if(count%BS!==0) await batch.commit()
  console.log(`  ${count} entries written`)

  const byEmail={}
  for (const entry of entries) {
    const email=normalizeEmail(entry.email)
    if(!email) continue
    if(!byEmail[email]) byEmail[email]=[]
    byEmail[email].push(entry)
  }
  let rb=db.batch(),rc=0
  for (const [email,pes] of Object.entries(byEmail)) {
    rb.set(db.collection('rosters').doc(email),{
      email,playerName:pes[0].playerName,
      [`years.${year}`]:pes.map(e=>({entryNumber:e.entryNumber||1,teamName:e.teamName,
        rank:rankLabel(e.rank),rankNum:normalizeRank(e.rank).rankNum,
        total:e.total,payout:e.payout||0,picks:e.picks,groupScores:e.groupScores||{}})),
      lastUpdated:admin.firestore.FieldValue.serverTimestamp(),
    },{merge:true})
    if(++rc%BS===0){await rb.commit();rb=db.batch()}
  }
  if(rc%BS!==0) await rb.commit()
  console.log(`  ${rc} roster docs written`)
}

async function main() {
  await importYear(2025, require('./masters_2025_full.json'))

  // Update green jackets with correct 2025 winner
  await db.collection('history').doc('greenJackets').set({
    winners: [
      { name: 'Daniel McGrath', year: 2025 },
      { name: 'Patrick Patton', year: 2024 },
      { name: 'Kurt Jensen', year: 2023 },
      { name: 'Ryan McKenzie', year: 2022 },
      { name: 'Ann Marie Jensen', year: 2021 },
      { name: 'Tim Conlin', year: 2020 },
      { name: 'Grant Sininger', year: 2019 },
      { name: 'Prib', year: 2018 },
      { name: 'Paul Sauter', year: 2017 },
      { name: 'Andy Harris', year: 2016 },
    ],
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  })
  console.log('\nGreen Jackets updated (2025 winner: Daniel McGrath)')
  console.log('\nImport complete!')
  process.exit(0)
}
main().catch(err=>{console.error(err);process.exit(1)})
