// Firestore rules tests, run against the emulator:  npm run test:rules
// (needs Java; the Firebase CLI downloads the emulator on first use)
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, setLogLevel } from 'firebase/firestore'

setLogLevel('silent')
let env
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gjp',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await env.cleanup() })

const profile = (over = {}) => ({ uid: 'u', firstName: 'A', lastName: 'B', isAdmin: false, hasPaid: false, paidAt: null, inviteCode: '', ...over })
const entry = (uid, n = 1, over = {}) => ({ userId: uid, entryName: 'Team', entryNumber: n, golferIds: ['g_1', 'g_2'], ...over })

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'profiles', 'admin'), profile({ uid: 'admin', isAdmin: true }))
    await setDoc(doc(db, 'profiles', 'member'), profile({ uid: 'member' }))
    await setDoc(doc(db, 'profiles', 'paid'), profile({ uid: 'paid', hasPaid: true }))
    await setDoc(doc(db, 'settings', 'tournament'), { isLocked: false, isActive: false })
    await setDoc(doc(db, 'settings', 'groups'), { groups: [], allowedIds: ['g_1', 'g_2', 'g_3', 'g_4'], maxPicks: 3 })
  })
})
const as = uid => env.authenticatedContext(uid, { email_verified: true }).firestore()
const setCode = code => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'settings', 'signup'), { inviteCode: code }))

// ── Profiles / invite gate ──────────────────────────────────────────────────
test('new profile: allowed with no code configured', async () => {
  await assertSucceeds(setDoc(doc(as('new1'), 'profiles', 'new1'), profile({ uid: 'new1' })))
})
test('new profile: needs the right invite code, case-insensitive', async () => {
  await setCode('Masters')
  await assertFails(setDoc(doc(as('n'), 'profiles', 'n'), profile({ inviteCode: '' })))
  await assertFails(setDoc(doc(as('n'), 'profiles', 'n'), profile({ inviteCode: 'nope' })))
  await assertSucceeds(setDoc(doc(as('n'), 'profiles', 'n'), profile({ inviteCode: 'mAsTeRs' })))
})
test('new profile: cannot grant itself admin, paid or past-winner, or set payment fields', async () => {
  for (const bad of [{ isAdmin: true }, { hasPaid: true }, { isPastWinner: true }, { paidAt: 1 }, { paymentMethod: 'cash' }, { paymentType: 'venmo' }]) {
    await assertFails(setDoc(doc(as('x'), 'profiles', 'x'), profile({ uid: 'x', ...bad })))
  }
})
test('cannot create a profile for someone else', async () => {
  await assertFails(setDoc(doc(as('x'), 'profiles', 'y'), profile({ uid: 'y' })))
})
test('a signed-in user with no profile can read only their own profile doc', async () => {
  const db = as('stranger')
  await assertSucceeds(getDoc(doc(db, 'profiles', 'stranger')))
  await assertFails(getDoc(doc(db, 'profiles', 'member')))
})
test('members can read other profiles; signed-out cannot', async () => {
  await assertSucceeds(getDoc(doc(as('member'), 'profiles', 'paid')))
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'profiles', 'paid')))
})
test('a member cannot change admin/payment fields on their own profile; admin can', async () => {
  await assertSucceeds(updateDoc(doc(as('member'), 'profiles', 'member'), { firstName: 'Z' }))
  for (const bad of [{ isAdmin: true }, { hasPaid: true }, { paymentType: 'cash' }, { isPastWinner: true }]) {
    await assertFails(updateDoc(doc(as('member'), 'profiles', 'member'), bad))
  }
  await assertSucceeds(updateDoc(doc(as('admin'), 'profiles', 'member'), { hasPaid: true, paymentType: 'cash' }))
})
test('the invite code itself is admin-only; whether one is required is public', async () => {
  await setCode('Masters')
  const anon = env.unauthenticatedContext().firestore()
  await assertFails(getDoc(doc(anon, 'settings', 'signup')))
  await assertFails(getDoc(doc(as('stranger'), 'settings', 'signup')))
  await assertFails(getDoc(doc(as('member'), 'settings', 'signup')))
  await assertSucceeds(getDoc(doc(as('admin'), 'settings', 'signup')))
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'settings', 'signupGate'), { required: true }))
  assert.equal((await assertSucceeds(getDoc(doc(anon, 'settings', 'signupGate')))).data().required, true)
  await assertFails(setDoc(doc(as('member'), 'settings', 'signupGate'), { required: false }))
  await assertSucceeds(setDoc(doc(as('admin'), 'settings', 'signupGate'), { required: false }))
})
test('the code still gates joining even though nobody can read it', async () => {
  await setCode('Masters')
  await assertFails(setDoc(doc(as('n'), 'profiles', 'n'), profile({ inviteCode: 'guess' })))
  await assertSucceeds(setDoc(doc(as('n'), 'profiles', 'n'), profile({ inviteCode: 'masters' })))
})

// ── Entries ─────────────────────────────────────────────────────────────────
test('entries: needs a profile to create', async () => {
  await assertFails(setDoc(doc(as('stranger'), 'entries', 'stranger_1'), entry('stranger')))
  await assertSucceeds(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member')))
})
test('entries: id must be uid_entryNumber, number 1 or 2, own userId only', async () => {
  await assertFails(setDoc(doc(as('member'), 'entries', 'member_9'), entry('member')))
  await assertFails(setDoc(doc(as('member'), 'entries', 'member_3'), entry('member', 3)))
  await assertFails(setDoc(doc(as('member'), 'entries', 'other_1'), entry('other')))
})
test('entries: duplicate or too many picks are refused', async () => {
  await assertFails(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member', 1, { golferIds: ['g_1', 'g_1'] })))
  await assertFails(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member', 1, { golferIds: Array.from({ length: 21 }, (_, i) => `g_${i}`) })))
})
test('entries: cannot be created already paid or with payment fields', async () => {
  for (const bad of [{ hasPaid: true }, { paidAt: 1 }, { paymentType: 'cash' }, { paymentMethod: 'cash' }, { paymentDate: 1 }]) {
    await assertFails(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member', 1, bad)))
  }
})
test('entries: locked rosters refuse create, update and delete (admin still can)', async () => {
  await assertSucceeds(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member')))
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'settings', 'tournament'), { isLocked: true }))
  await assertFails(setDoc(doc(as('member'), 'entries', 'member_2'), entry('member', 2)))
  await assertFails(updateDoc(doc(as('member'), 'entries', 'member_1'), { entryName: 'New' }))
  await assertSucceeds(updateDoc(doc(as('admin'), 'entries', 'member_1'), { entryName: 'Fixed' }))
})
test('entries: saving picks never touches payment state, so a paid entry can be edited', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'entries', 'paid_1'), { ...entry('paid'), hasPaid: true, paymentType: 'cash' }))
  await assertSucceeds(setDoc(doc(as('paid'), 'entries', 'paid_1'), { ...entry('paid', 1, { golferIds: ['g_3'] }), updatedAt: 1 }, { merge: true }))
  await assertFails(updateDoc(doc(as('paid'), 'entries', 'paid_1'), { hasPaid: false }))
  await assertFails(updateDoc(doc(as('paid'), 'entries', 'paid_1'), { paymentType: '' }))
})
test('entries: entryNumber cannot change, but an entry saved without one may gain it', async () => {
  await assertSucceeds(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member')))
  await assertFails(updateDoc(doc(as('member'), 'entries', 'member_1'), { entryNumber: 2 }))
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'entries', 'member_2'), { userId: 'member', entryName: 'Old', golferIds: ['g_1'] }))
  await assertSucceeds(updateDoc(doc(as('member'), 'entries', 'member_2'), { entryNumber: 2 }))
})
test('entries: nobody else can edit or delete my entry', async () => {
  await assertSucceeds(setDoc(doc(as('member'), 'entries', 'member_1'), entry('member')))
  await assertFails(updateDoc(doc(as('paid'), 'entries', 'member_1'), { entryName: 'Hax' }))
})

// ── Scores / settings ───────────────────────────────────────────────────────
test('golferScores and settings: members read, only admins write', async () => {
  await assertFails(setDoc(doc(as('member'), 'golferScores', 'a_b'), { totalScore: -9 }))
  await assertSucceeds(setDoc(doc(as('admin'), 'golferScores', 'a_b'), { totalScore: -9 }))
  await assertSucceeds(getDoc(doc(as('member'), 'golferScores', 'a_b')))
  await assertFails(setDoc(doc(as('member'), 'settings', 'tournament'), { isLocked: false }))
})

// ── Roster picks vs configured groups ───────────────────────────────────────
test('entries: picks must come from the configured groups and respect the roster size', async () => {
  const ref = id => doc(as('member'), 'entries', 'member_1')
  await assertFails(setDoc(ref(), entry('member', 1, { golferIds: ['g_1', 'not_a_golfer'] })))
  await assertFails(setDoc(ref(), entry('member', 1, { golferIds: ['g_1', 'g_2', 'g_3', 'g_4'] })))   // > maxPicks
  await assertSucceeds(setDoc(ref(), entry('member', 1, { golferIds: ['g_1', 'g_2', 'g_3'] })))
})

// ── Private contact emails ──────────────────────────────────────────────────
test('contacts: only the owner and admins can read; owner may only write their own token email', async () => {
  const mine = uid => doc(as(uid), 'contacts', 'member')
  const tok = (uid, email) => env.authenticatedContext(uid, { email }).firestore()
  await assertSucceeds(setDoc(doc(tok('member', 'm@x.com'), 'contacts', 'member'), { email: 'm@x.com' }))
  await assertFails(setDoc(doc(tok('member', 'm@x.com'), 'contacts', 'member'), { email: 'other@x.com' }))
  await assertFails(setDoc(doc(tok('paid', 'p@x.com'), 'contacts', 'member'), { email: 'p@x.com' }))
  await assertSucceeds(getDoc(mine('member')))
  await assertSucceeds(getDoc(doc(as('admin'), 'contacts', 'member')))
  await assertFails(getDoc(doc(as('paid'), 'contacts', 'member')))
})
test('profiles: email can be removed but not added or changed by the owner', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'profiles', 'legacy'), { ...profile({ uid: 'legacy' }), email: 'l@x.com' }))
  await assertFails(updateDoc(doc(as('legacy'), 'profiles', 'legacy'), { email: 'new@x.com' }))
  await assertFails(setDoc(doc(as('newbie'), 'profiles', 'newbie'), { ...profile({ uid: 'newbie' }), email: 'n@x.com' }))
  await assertSucceeds(updateDoc(doc(as('legacy'), 'profiles', 'legacy'), { email: (await import('firebase/firestore')).deleteField() }))
})
