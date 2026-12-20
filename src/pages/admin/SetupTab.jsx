import { useState, useEffect } from 'react'
import { db, collection, doc, setDoc, serverTimestamp, getDocs, writeBatch, getDoc, deleteField } from '../../lib/firebase'
import { useFeedback } from '../../components/Feedback'
import { Save, CheckCircle, X, RefreshCw, Plus, Archive } from 'lucide-react'
import { buildScoreMap, buildEspnIdMap, computeWorstRoundScores, groupsPayload, rankEntries, computePrizePool, payoutBaseAmounts, payoutsByRank } from '../../lib/golfUtils'
import { ScoresTab } from './ScoresTab'

// ─── PAYOUT BREAKDOWN ─────────────────────────────────────────────────────────
// ── Auto-generate payout structure ────────────────────────────────────────────
// Rules:
//   • Paid spots = ceil(entries × topPercent / 100)
//   • Last spot ≈ 150% of buy-in, rounded to nearest $5
//   • First place ≈ 26% of pool, rounded to nearest $10
//   • Middle spots smoothly decrease, each rounded to $5 or $10
//   • Total must equal prize pool exactly (remainder goes to 1st)
function generatePayouts(entryFee, totalEntries, topPercent = 10) {
  const pool = entryFee * totalEntries
  if (pool <= 0 || totalEntries <= 0) return []

  const numPaid = Math.max(1, Math.ceil(totalEntries * (topPercent / 100)))
  if (numPaid === 1) return [pool]

  const lastPayout = Math.round((entryFee * 1.5) / 5) * 5 || 5
  const firstTarget = Math.round((pool * 0.26) / 10) * 10

  if (numPaid === 2) {
    const second = Math.min(lastPayout, pool - firstTarget)
    return [pool - second, second]
  }

  // Build a raw curve from 1st to last using a power curve
  // Higher exponent = steeper top-heavy distribution
  const raw = []
  for (let i = 0; i < numPaid; i++) {
    // t goes from 0 (first) to 1 (last)
    const t = i / (numPaid - 1)
    // Power curve: first gets most, last gets least
    const weight = Math.pow(1 - t, 1.8)
    raw.push(weight)
  }

  // Scale weights so first ≈ firstTarget and last ≈ lastPayout
  // Solve: firstTarget = raw[0] * scale + offset, lastPayout = raw[last] * scale + offset
  const rawFirst = raw[0]
  const rawLast = raw[numPaid - 1]
  const scale = (firstTarget - lastPayout) / (rawFirst - rawLast)
  const offset = lastPayout - rawLast * scale

  const unrounded = raw.map(w => w * scale + offset)

  // Round: top 3 spots to nearest $10, rest to nearest $5
  const rounded = unrounded.map((val, i) => {
    const unit = i < 3 ? 10 : 5
    return Math.max(unit, Math.round(val / unit) * unit)
  })

  // Fix total: adjust 1st place to absorb any difference
  const currentSum = rounded.reduce((s, v) => s + v, 0)
  const diff = pool - currentSum
  rounded[0] += diff

  // If 1st place adjustment made it weird, round it to $10 and spread remainder
  const r0mod = rounded[0] % 10
  if (r0mod !== 0) {
    const adj = r0mod <= 5 ? -r0mod : (10 - r0mod)
    rounded[0] += adj
    // Spread the -adj across middle spots
    let remaining = -adj
    for (let i = 1; i < rounded.length - 1 && remaining !== 0; i++) {
      const nudge = remaining > 0 ? 5 : -5
      if (rounded[i] + nudge >= 5) {
        rounded[i] += nudge
        remaining -= nudge
      }
    }
    // If still off, just put it on 1st
    if (remaining !== 0) rounded[0] += remaining
  }

  return rounded
}

function PayoutBreakdown({ form, setForm, entries }) {
  const totalEntries = entries.length
  const entryFee = parseFloat(form.entryFee) || 0
  const topPercent = parseInt(form.topPercentPaid) || 10
  const prizePool = entryFee * totalEntries

  // splits are dollar amounts
  const initSplits = () => {
    const saved = form.payoutSplits
    if (saved && saved.length > 0) return saved
    return generatePayouts(entryFee, totalEntries, topPercent)
  }

  const [splits, setSplits] = useState(initSplits)
  const numPaid = splits.length

  const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)

  // Auto-regenerate when entries or entry fee changes
  const autoGenerate = () => {
    const newSplits = generatePayouts(entryFee, totalEntries, topPercent)
    setSplits(newSplits)
    setForm(prev => ({ ...prev, payoutSplits: newSplits }))
  }

  const addSplit = () => {
    const newSplits = [...splits, 0]
    setSplits(newSplits)
    setForm(prev => ({ ...prev, payoutSplits: newSplits }))
  }

  const removeSplit = (i) => {
    if (splits.length <= 1) return
    const newSplits = splits.filter((_, idx) => idx !== i)
    setSplits(newSplits)
    setForm(prev => ({ ...prev, payoutSplits: newSplits }))
  }

  const updateSplit = (i, val) => {
    const newSplits = [...splits]
    newSplits[i] = parseFloat(val) || 0
    setSplits(newSplits)
    setForm(prev => ({ ...prev, payoutSplits: newSplits }))
  }

  const ordinal = (n) => {
    const s = ['th','st','nd','rd']
    const v = n % 100
    return n + (s[(v-20)%10] || s[v] || s[0])
  }

  return (
    <div className="bg-white rounded-2xl border border-masters-light p-4">
      <p className="text-xs font-bold text-gray-500 tracking-wider mb-3">Prize Pool</p>

      {/* Inputs row */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label className="text-xs text-gray-500 mb-1 block">Entry Fee ($)</label>
          <input type="number" value={form.entryFee || ''} min="0"
            onChange={e => setForm(prev => ({ ...prev, entryFee: parseFloat(e.target.value) || 0 }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" placeholder="0" />
        </div>
        <div>
          <label className="text-xs text-gray-500 mb-1 block">Top % paid out</label>
          <input type="number" min="1" max="50" value={form.topPercentPaid || 10}
            onChange={e => setForm(prev => ({ ...prev, topPercentPaid: parseInt(e.target.value) || 10 }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
        </div>
      </div>

      {/* Calculated totals */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="bg-masters-green/5 rounded-xl p-2.5 text-center border border-masters-green/10">
          <p className="text-lg font-bold text-masters-green">{totalEntries}</p>
          <p className="text-xs text-gray-500">Entries</p>
        </div>
        <div className="bg-masters-gold/10 rounded-xl p-2.5 text-center border border-masters-gold/20">
          <p className="text-lg font-bold text-masters-dark">${prizePool.toLocaleString()}</p>
          <p className="text-xs text-gray-500">Prize Pool</p>
        </div>
        <div className="bg-blue-50 rounded-xl p-2.5 text-center border border-blue-100">
          <p className="text-lg font-bold text-blue-600">{splits.length}</p>
          <p className="text-xs text-gray-500">Paid spots</p>
        </div>
      </div>

      {/* Payout breakdown */}
      {prizePool > 0 && numPaid > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-gray-500 tracking-wider">Payout Breakdown</p>
            <button onClick={autoGenerate}
              className="flex items-center gap-1 text-xs font-semibold text-blue-500 hover:text-blue-700 transition-colors">
              <RefreshCw size={11} /> Auto-generate
            </button>
          </div>
          <div className="space-y-2 mb-3">
            {splits.map((amount, i) => {
              const pct = prizePool > 0 ? ((parseFloat(amount)||0) / prizePool * 100) : 0
              return (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-masters-dark w-7 flex-shrink-0">{ordinal(i + 1)}</span>
                  <div className="flex-1 bg-gray-100 rounded-full h-2 relative overflow-hidden">
                    <div className="h-2 rounded-full bg-masters-green transition-all"
                      style={{ width: `${pct}%` }} />
                  </div>
                  <input type="number" value={amount === 0 ? '' : amount} min="0" step="5"
                    placeholder="0"
                    onChange={e => updateSplit(i, e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                    className="w-14 text-xs text-center border border-gray-200 rounded-lg py-1 focus:outline-none focus:ring-1 focus:ring-masters-green" />
                  <span className="text-xs text-gray-500 flex-shrink-0 w-10 text-right">{pct.toFixed(1)}%</span>
                  {splits.length > 1 && (
                    <button onClick={() => removeSplit(i)} className="text-red-300 hover:text-red-500 flex-shrink-0 ml-0.5">
                      <X size={12} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex items-center justify-between mt-3">
            <span className={`text-xs font-semibold ${splitSum === prizePool ? 'text-masters-green' : 'text-orange-500'}`}>
              Total: ${splitSum.toLocaleString()}
              {splitSum !== prizePool ? ` — ${splitSum < prizePool ? 'under' : 'over'} by $${Math.abs(prizePool - splitSum).toLocaleString()}` : ' ✓'}
            </span>
            <button onClick={addSplit}
              className="flex items-center gap-1 text-xs font-semibold text-masters-green hover:text-masters-dark border border-masters-green/30 hover:border-masters-green px-2.5 py-1.5 rounded-lg transition-colors">
              <Plus size={12} /> Add Spot
            </button>
          </div>
        </div>
      )}

      {prizePool === 0 && (
        <p className="text-xs text-gray-500 text-center py-2">Enter entry fee to see payout breakdown</p>
      )}
    </div>
  )
}

// ─── SETTINGS TAB ─────────────────────────────────────────────────────────────
export function SetupTab({ settings, entries, profiles }) {
  const { toast, confirm } = useFeedback()
  const [form, setForm] = useState({
    isActive: false,
    isLocked: false,
    topPercentPaid: 10,
    entryFee: 0,
    prizePool: 0,
    countingPlayers: 6,
    ...settings
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setForm(prev => ({ ...prev, ...settings }))
  }, [settings])

  // The invite code lives in settings/signup (admin-only to read; the Firestore rules check it when a
  // profile is created) — never in settings/tournament, which every member can read. The join form
  // reads only settings/signupGate = { required }, a public yes/no that is kept in step with the code.
  const [signupLoaded, setSignupLoaded] = useState(false)
  useEffect(() => {
    let cancelled = false
    getDoc(doc(db, 'settings', 'signup')).then(snap => {
      if (cancelled) return
      // Fall back to a legacy code still stored on the tournament doc
      if (snap.exists()) setForm(prev => ({ ...prev, inviteCode: snap.data().inviteCode || '' }))
      // Publish the yes/no for the join form (also migrates a code set before the gate doc existed).
      const required = !!(snap.exists() && (snap.data().inviteCode || '').trim())
      getDoc(doc(db, 'settings', 'signupGate')).then(g => {
        if (!g.exists() || g.data().required !== required) {
          return setDoc(doc(db, 'settings', 'signupGate'), { required, updatedAt: serverTimestamp() })
        }
      }).catch(() => {})
      setSignupLoaded(true)
    }).catch(() => { if (!cancelled) setSignupLoaded(true) })
    return () => { cancelled = true }
  }, [])

  const saveNow = async (updatedForm) => {
    setSaving(true)
    try {
      const { inviteCode, ...rest } = updatedForm
      await setDoc(doc(db, 'settings', 'tournament'), {
        ...rest,
        inviteCode: deleteField(),
        payoutSplitType: rest.payoutSplitType || 'dollars', // the breakdown editor stores dollar amounts
        updatedAt: serverTimestamp(),
      }, { merge: true })
      if (signupLoaded) {
        await setDoc(doc(db, 'settings', 'signup'), { inviteCode: (inviteCode || '').trim(), updatedAt: serverTimestamp() }, { merge: true })
        await setDoc(doc(db, 'settings', 'signupGate'), { required: !!(inviteCode || '').trim(), updatedAt: serverTimestamp() })
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      toast("Couldn't save settings: " + err.message, 'error')
    }
    setSaving(false)
  }

  const save = () => saveNow(form)

  // Score Sync master switch (settings/tournament.liveScoring). This is the ONLY
  // control that enables the scheduled ESPN sync — the function fails closed, so
  // if this is off (or unset) it does no work and incurs no Firestore usage.
  const toggleSync = async () => {
    const turningOn = !form.liveScoring
    const ok = await confirm(turningOn
      ? { title: 'Enable live score syncing?', message: 'During tournament hours (Thu–Sun, 7:30am–8pm ET) the server polls ESPN every minute and writes scores to the database. Only turn this on for an active tournament — leaving it on in the off-season runs up Firestore usage charges.', confirmText: 'Enable' }
      : { title: 'Turn off live score syncing?', message: 'Live scores will stop updating. Do this once the tournament is over to stop off-season charges.', confirmText: 'Turn off' })
    if (!ok) return
    const next = { ...form, liveScoring: turningOn }
    setForm(next)
    saveNow(next)
  }

  const handleToggle = async (field) => {
    const currentVal = form[field]
    // Turning off a live toggle — confirm first
    if (currentVal) {
      const labels = { isActive: 'Tournament Active', isLocked: 'Lock Rosters' }
      const warnings = {
        isActive: 'Turn off "Tournament Active"? This will hide picks and stats from all users.',
        isLocked: 'Unlock rosters? This will allow entrants to change their picks again.',
      }
      const ok = await confirm({ title: `Turn off "${labels[field] || field}"?`, message: warnings[field] || '', confirmText: 'Turn off', danger: true })
      if (!ok) return
    }
    const next = { ...form, [field]: !currentVal }
    setForm(next)
    saveNow(next)
  }

  const Toggle = ({ field, label, desc, activeColor = '#1a5c38' }) => (
    <div style={{display:'flex', alignItems:'flex-start', justifyContent:'space-between', padding:'12px 0', borderBottom:'1px solid #f9fafb', gap:'12px', width:'100%', boxSizing:'border-box'}}>
      <div style={{minWidth:0, flex:1}}>
        <p className="text-sm font-medium text-gray-700">{label}</p>
        {desc && <p className="text-xs text-gray-500 mt-0.5">{desc}</p>}
      </div>
      <button onClick={() => handleToggle(field, activeColor)}
        style={{width:'48px', height:'24px', borderRadius:'9999px', backgroundColor: form[field] ? activeColor : '#e5e7eb', position:'relative', flexShrink:0, marginTop:'2px', border:'none', cursor:'pointer', transition:'background-color 0.2s'}}>
        <span style={{position:'absolute', top:'2px', width:'20px', height:'20px', backgroundColor:'white', borderRadius:'9999px', boxShadow:'0 1px 3px rgba(0,0,0,0.2)', transition:'transform 0.2s', transform: form[field] ? 'translateX(26px)' : 'translateX(2px)', display:'block'}} />
      </button>
    </div>
  )

  return (
    <div className="space-y-4">
      {/* Score Sync master switch — controls the scheduled ESPN sync (billable) */}
      <div className={`rounded-2xl border p-4 transition-colors ${form.liveScoring ? 'bg-masters-green/5 border-masters-green/40' : 'bg-gray-50 border-gray-200'}`}>
        <div style={{display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:'12px'}}>
          <div style={{minWidth:0, flex:1}}>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${form.liveScoring ? 'bg-masters-green animate-pulse' : 'bg-gray-300'}`} />
              <p className="text-sm font-semibold text-gray-800">Score Sync</p>
            </div>
            <p className={`text-xs mt-1 font-medium ${form.liveScoring ? 'text-masters-green' : 'text-gray-500'}`}>
              {form.liveScoring
                ? 'Live syncing is ON — polling ESPN during tournament hours'
                : 'Paused — no ESPN polling, no database writes'}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Turn this ON for an active tournament and OFF once it ends. Leaving it on in the off-season runs up Firestore usage charges.
            </p>
          </div>
          <button onClick={toggleSync}
            aria-label="Toggle score sync"
            style={{width:'48px', height:'24px', borderRadius:'9999px', backgroundColor: form.liveScoring ? '#1a5c38' : '#e5e7eb', position:'relative', flexShrink:0, marginTop:'2px', border:'none', cursor:'pointer', transition:'background-color 0.2s'}}>
            <span style={{position:'absolute', top:'2px', width:'20px', height:'20px', backgroundColor:'white', borderRadius:'9999px', boxShadow:'0 1px 3px rgba(0,0,0,0.2)', transition:'transform 0.2s', transform: form.liveScoring ? 'translateX(26px)' : 'translateX(2px)', display:'block'}} />
          </button>
        </div>
      </div>

      {/* Embed Scores section */}
      <ScoresTab />

      {/* Scoring config */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 tracking-wider mb-3">Scoring Rules</p>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-500 mb-1 block">Counting players (best X of all picks)</label>
            <input type="number" min="1" max="20" value={form.countingPlayers}
              onChange={e => setForm(prev => ({ ...prev, countingPlayers: parseInt(e.target.value) || 6 }))}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
            <p className="text-xs text-gray-500 mt-1">e.g. 6 = best 6 of 7, or 7 = best 7 of 8</p>
          </div>
          <div className="pt-2 border-t border-gray-100">
            <label className="text-xs font-semibold text-gray-600 block mb-2">MC / WD / DQ Penalty Rule</label>
            <select value={form.mcPenaltyRule || 'worstPlusOne'}
              onChange={e => setForm(prev => ({ ...prev, mcPenaltyRule: e.target.value }))}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm mb-1">
              <option value="worstPlusOne">Worst score of the day + 1 stroke</option>
              <option value="worstScore">Worst score of the day (no penalty)</option>
              <option value="fixed5">Fixed: +5</option>
              <option value="fixed10">Fixed: +10</option>
              <option value="zero">Score of 0 (even par)</option>
            </select>
            <p className="text-xs text-gray-500">
              {{
                worstPlusOne: 'e.g. if worst finisher is +8, MC golfers score +9',
                worstScore: 'MC golfers receive the same score as the worst finisher',
                fixed5: 'All MC/WD/DQ golfers score +5 regardless of field',
                fixed10: 'All MC/WD/DQ golfers score +10 regardless of field',
                zero: 'MC/WD/DQ golfers are treated as even par (0)',
              }[form.mcPenaltyRule || 'worstPlusOne']}
            </p>
          </div>
        </div>
      </div>

      {/* Prize pool */}
      <PayoutBreakdown form={form} setForm={setForm} entries={entries} />

      {/* Invite code */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 tracking-wider mb-3">Registration</p>
        <div>
          <label className="text-xs text-gray-500 mb-1 block">Invite Code (required to join)</label>
          <input type="text" value={form.inviteCode || ''} 
            onChange={e => setForm(prev => ({ ...prev, inviteCode: e.target.value }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm"
            placeholder="e.g. masters2027" />
          <p className="text-xs text-gray-500 mt-1">New members enter this code when they first sign in. Leave blank to allow open registration.</p>
        </div>
      </div>

      {/* Pool details shown to members */}
      <div className="bg-white rounded-2xl border border-masters-light p-4 space-y-3">
        <p className="text-xs font-bold text-gray-500 tracking-wider">Pool Details</p>
        <div>
          <label htmlFor="set-edition" className="text-xs text-gray-500 mb-1 block">Edition year (header)</label>
          <input id="set-edition" type="number" value={form.editionYear || ''} placeholder="Auto"
            onChange={e => setForm(prev => ({ ...prev, editionYear: e.target.value ? parseInt(e.target.value, 10) : '' }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
          <p className="text-xs text-gray-500 mt-1">Leave blank to roll over automatically each May.</p>
        </div>
        <div>
          <label htmlFor="set-lock" className="text-xs text-gray-500 mb-1 block">Picks lock time (shown to members)</label>
          <input id="set-lock" type="datetime-local"
            value={form.lockTime ? new Date(new Date(form.lockTime) - new Date(form.lockTime).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''}
            onChange={e => setForm(prev => ({ ...prev, lockTime: e.target.value ? new Date(e.target.value).toISOString() : '' }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
          <p className="text-xs text-gray-500 mt-1">Informational — rosters actually lock when you turn on "Lock Rosters" or Go Live.</p>
        </div>
        <div>
          <label htmlFor="set-pay" className="text-xs text-gray-500 mb-1 block">How to pay (shown to unpaid members)</label>
          <input id="set-pay" type="text" value={form.paymentInstructions || ''} maxLength={200}
            onChange={e => setForm(prev => ({ ...prev, paymentInstructions: e.target.value }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm"
            placeholder="e.g. Venmo @your-handle or hand cash to Aaron" />
        </div>
        <div>
          <label htmlFor="set-basis" className="text-xs text-gray-500 mb-1 block">Prize pool is based on</label>
          <select id="set-basis" value={form.prizePoolBasis || 'all'}
            onChange={e => setForm(prev => ({ ...prev, prizePoolBasis: e.target.value }))}
            className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm">
            <option value="all">All entries</option>
            <option value="paid">Only entries marked paid</option>
          </select>
        </div>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
        <p className="text-sm font-semibold text-amber-700 mb-1">To grant admin access</p>
        <p className="text-xs text-amber-600">Firebase Console → Firestore → profiles → find your user doc → add field <span className="font-mono bg-amber-100 px-1 rounded">isAdmin: true</span></p>
      </div>

      <button onClick={save} disabled={saving}
        className="w-full bg-masters-green text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
        {saved ? <><CheckCircle size={16} /> Saved!</> : saving ? 'Saving...' : <><Save size={16} /> Save Settings</>}
      </button>

      {/* Reset for new tournament */}
      <EmailPrivacyCard profiles={profiles} />
      <ArchiveTournamentCard settings={settings} entries={entries} profiles={profiles} />
      <ResetTournamentCard entryCount={entries.length} />
    </div>
  )
}

// One-off, idempotent: moves member emails out of data every member can read.
//  • profiles/{uid}.email  → contacts/{uid}.email (admin + owner only)
//  • history entries / greenJackets winners: strip `email`, keeping the winner
//    link by flagging the entry (isGreenJacket) / recording userId instead.
function EmailPrivacyCard({ profiles }) {
  const { toast, confirm } = useFeedback()
  const [running, setRunning] = useState(false)
  const legacyCount = profiles.filter(p => p.legacyEmail).length

  const run = async () => {
    if (!(await confirm({
      title: 'Hide member emails?',
      message: 'Moves every email into a private contacts record and strips emails from profiles and past-year history. Safe to run more than once.',
      confirmText: 'Run migration',
    }))) return
    setRunning(true)
    try {
      const commit = async (ops) => {
        for (let i = 0; i < ops.length; i += 400) {
          const batch = writeBatch(db)
          ops.slice(i, i + 400).forEach(fn => fn(batch))
          await batch.commit()
        }
      }
      const emailToUid = {}
      const profSnap = await getDocs(collection(db, 'profiles'))
      const profOps = []
      profSnap.forEach(d => {
        const email = d.data().email
        if (!email) return
        emailToUid[email.toLowerCase().trim()] = d.id
        profOps.push(b => b.set(doc(db, 'contacts', d.id), { email, updatedAt: serverTimestamp() }, { merge: true }))
        profOps.push(b => b.update(d.ref, { email: deleteField() }))
      })
      // Contacts written by members themselves also identify winners
      const contactSnap = await getDocs(collection(db, 'contacts'))
      contactSnap.forEach(d => { if (d.data().email) emailToUid[d.data().email.toLowerCase().trim()] = d.id })
      await commit(profOps)

      const gjRef = doc(db, 'history', 'greenJackets')
      const gjSnap = await getDoc(gjRef)
      const winners = gjSnap.exists() ? (gjSnap.data().winners || []) : []
      const winnerEmailsByYear = {}
      winners.forEach(w => {
        if (w.email) (winnerEmailsByYear[w.year] = winnerEmailsByYear[w.year] || new Set()).add(w.email.toLowerCase().trim())
      })

      const histOps = []
      const years = await getDocs(collection(db, 'history'))
      for (const y of years.docs) {
        if (!/^\d{4}$/.test(y.id)) continue
        const entrySnap = await getDocs(collection(db, 'history', y.id, 'entries'))
        entrySnap.forEach(d => {
          const email = (d.data().email || '').toLowerCase().trim()
          if (d.data().email === undefined) return
          const patch = { email: deleteField() }
          if (email && winnerEmailsByYear[y.id]?.has(email)) patch.isGreenJacket = true
          histOps.push(b => b.update(d.ref, patch))
        })
      }
      if (winners.some(w => w.email !== undefined)) {
        histOps.push(b => b.set(gjRef, {
          winners: winners.map(({ email, ...rest }) => ({
            ...rest,
            userId: rest.userId || (email && emailToUid[email.toLowerCase().trim()]) || '',
          })),
        }))
      }
      await commit(histOps)
      toast(`Done: ${profOps.length / 2} profiles and ${histOps.length} history records updated`, 'success')
    } catch (err) {
      toast('Migration failed: ' + err.message, 'error')
    }
    setRunning(false)
  }

  return (
    <div className="bg-white rounded-2xl border border-masters-light p-4">
      <p className="text-xs font-bold text-gray-500 tracking-wider mb-1">Email privacy</p>
      <p className="text-xs text-gray-500 mb-3">
        Emails are now kept in a private record only you and the member can read. Run this once to move
        existing emails out of profiles and past-year history{legacyCount ? ` (${legacyCount} profiles still hold one)` : ''}.
      </p>
      <button onClick={run} disabled={running}
        className="px-4 py-2 rounded-lg bg-masters-green text-white text-sm font-semibold disabled:opacity-60">
        {running ? 'Working…' : 'Hide member emails'}
      </button>
    </div>
  )
}

function ArchiveTournamentCard({ settings, entries, profiles }) {
  const { toast, confirm } = useFeedback()
  const [archiving, setArchiving] = useState(false)
  const [done, setDone] = useState(false)
  const [year, setYear] = useState(new Date().getFullYear())

  const handleArchive = async () => {
    if (!entries.length) { toast('No entries to archive.', 'info'); return }
    const ok = await confirm({
      title: `Archive to History → ${year}?`,
      message: `This saves a snapshot of ${entries.length} entries: the current leaderboard, picks, scores and payouts. It REPLACES anything already archived for ${year} (the old copy is kept as a backup) and does NOT clear current data — use "Reset for New Tournament" afterward.`,
      confirmText: 'Archive',
    })
    if (!ok) return

    setArchiving(true)
    try {
      // Load all data needed for score computation
      const scoresSnap = await getDocs(collection(db, 'golferScores'))
      const rawScores = scoresSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      const scoreMap = buildScoreMap(rawScores)
      const espnIdMap = buildEspnIdMap(rawScores)

      const syncSnap = await getDoc(doc(db, 'settings', 'syncMeta'))
      const syncMeta = syncSnap.exists() ? syncSnap.data() : {}
      // Scores are only trustworthy if the last sync was for the configured tournament. A sync of some
      // other event leaves its scores mixed into golferScores, and archiving then records nonsense.
      if (settings.espnEventId && syncMeta.eventId && String(syncMeta.eventId) !== String(settings.espnEventId)) {
        toast(`Not archived: the scores on file are from event ${syncMeta.eventId}, but the tournament is set to ${settings.espnEventId}. Sync the right event first.`, 'error')
        setArchiving(false)
        return
      }
      const worstRoundScores = computeWorstRoundScores(syncMeta, rawScores)

      const groupsSnap = await getDoc(doc(db, 'settings', 'groups'))
      const groups = groupsSnap.exists() ? groupsSnap.data().groups || [] : []

      const countingCount = settings.countingPlayers || 6
      const mcPenaltyRule = settings.mcPenaltyRule || 'worstPlusOne'

      // Same ranking and payout code as the Leaderboard: incomplete rosters are listed last
      // and unranked, ties share a rank, and the prize pool honours the paid-only setting.
      const ranked = rankEntries(entries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule)
      const entryFee = parseFloat(settings.entryFee) || 0
      const prizePool = computePrizePool(settings, entries)
      const payoutByRank = payoutsByRank(ranked, payoutBaseAmounts(settings.payoutSplits, prizePool, settings.payoutSplitType))

      // Build profile lookup
      const profMap = {}
      profiles.forEach(p => { profMap[p.id] = p })

      // Replace, don't append: archiving twice (or over an import) used to leave two
      // different "winners" in the same year.
      const oldEntries = await getDocs(collection(db, 'history', String(year), 'entries'))
      // Keep a copy first so a bad run can be undone: history/backup-<year>-<time>/entries/*
      if (oldEntries.docs.length) {
        const backupId = `backup-${year}-${Date.now()}`
        await setDoc(doc(db, 'history', backupId), { year, backedUpAt: serverTimestamp(), entryCount: oldEntries.docs.length })
        for (let i = 0; i < oldEntries.docs.length; i += 400) {
          const bk = writeBatch(db)
          oldEntries.docs.slice(i, i + 400).forEach(d => bk.set(doc(db, 'history', backupId, 'entries', d.id), d.data()))
          await bk.commit()
        }
      }
      for (let i = 0; i < oldEntries.docs.length; i += 400) {
        const delBatch = writeBatch(db)
        oldEntries.docs.slice(i, i + 400).forEach(d => delBatch.delete(d.ref))
        await delBatch.commit()
      }

      // Write year metadata
      await setDoc(doc(db, 'history', String(year)), {
        year,
        entryCount: entries.length,
        entryFee,
        prizePool,
        countingPlayers: countingCount,
        archivedAt: serverTimestamp(),
      })

      // Write entries in batches
      let batch = writeBatch(db)
      let batchCount = 0
      for (const entry of ranked) {
        const prof = profMap[entry.userId]
        const playerName = prof ? `${prof.firstName || ''} ${prof.lastName || ''}`.trim() : ''
        const tieCount = entry.rank ? ranked.filter(e => e.rank === entry.rank).length : 0
        const rankLabel = !entry.rank ? '-' : tieCount > 1 ? `T${entry.rank}` : String(entry.rank)

        // Build picks as golfer names (for historical display)
        const picks = (entry.players || []).map(p => p.name)

        const historyEntry = {
          rank: rankLabel,
          rankNum: entry.rank || 999,
          teamName: entry.entryName || '',
          playerName,
          userId: entry.userId || '',
          total: entry.score,
          payout: (entry.rank && payoutByRank[entry.rank]) || 0,
          picks,
          golferIds: entry.golferIds || [],
        }

        const entryRef = doc(collection(db, 'history', String(year), 'entries'))
        batch.set(entryRef, historyEntry)
        batchCount++

        if (batchCount >= 450) {
          await batch.commit()
          batch = writeBatch(db)
          batchCount = 0
        }
      }
      if (batchCount > 0) await batch.commit()

      // Update greenJackets with winner(s)
      const winners = ranked.filter(e => e.rank === 1)  // unranked (incomplete) teams have rank null
      if (winners.length > 0) {
        const gjSnap = await getDoc(doc(db, 'history', 'greenJackets'))
        const existingWinners = gjSnap.exists() ? gjSnap.data().winners || [] : []
        // Remove any existing entry for this year, then add new
        const filtered = existingWinners.filter(w => w.year !== year)
        for (const w of winners) {
          const prof = profMap[w.userId]
          const name = prof ? `${prof.firstName || ''} ${prof.lastName || ''}`.trim() : w.entryName
          filtered.push({ year, name, userId: w.userId || '', entryName: w.entryName, score: w.score })
        }
        filtered.sort((a, b) => b.year - a.year)
        await setDoc(doc(db, 'history', 'greenJackets'), { winners: filtered })
      }

      setDone(true)
      setTimeout(() => setDone(false), 5000)
    } catch (err) {
      toast('Archive failed: ' + err.message, 'error')
      console.error(err)
    }
    setArchiving(false)
  }

  return (
    <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
      <p className="text-sm font-semibold text-blue-700 mb-1">Archive Tournament to History</p>
      <p className="text-xs text-blue-500 mb-3">Saves a snapshot of the leaderboard, picks, scores, and payouts. Run this before resetting.</p>
      <div className="flex items-center gap-2 mb-3">
        <label className="text-xs font-medium text-blue-600">Year:</label>
        <input type="number" value={year} onChange={e => setYear(parseInt(e.target.value) || new Date().getFullYear())}
          className="w-20 px-2 py-1 text-sm border border-blue-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400" />
        <span className="text-xs text-blue-400">{entries.length} entries</span>
      </div>
      <button onClick={handleArchive} disabled={archiving}
        className="w-full py-2.5 rounded-xl font-semibold text-sm border border-blue-300 text-blue-600 hover:bg-blue-100 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
        {done ? <><CheckCircle size={15} className="text-green-500" /> Archived to {year}!</> : archiving ? 'Archiving...' : <><Archive size={15} /> Archive to History</>}
      </button>
    </div>
  )
}

function ResetTournamentCard({ entryCount = 0 }) {
  const { toast, confirm } = useFeedback()
  const [resetting, setResetting] = useState(false)
  const [done, setDone] = useState(false)

  const handleReset = async () => {
    // Warn loudly if this year's results haven't been saved to History yet
    let archived = true
    try { archived = (await getDoc(doc(db, 'history', String(new Date().getFullYear())))).exists() } catch { /* ignore */ }
    const ok = await confirm({
      title: 'Reset for new tournament?',
      message: `${archived ? '' : `⚠ You have NOT archived ${new Date().getFullYear()} to History yet. Archive first, or this data is gone for good.\n\n`}This will permanently:\n• Delete ${entryCount} entries & picks\n• Clear all golfer scores and group data\n• Reset sync metadata and tournament settings\n• Reset every member's paid status\n\nProfiles, the player database (headshots), history and payout settings are kept.`,
      confirmText: 'Reset everything',
      danger: true,
      requireText: 'RESET',
    })
    if (!ok) return
    setResetting(true)
    try {
      // Clear golferScores collection
      const scoresSnap = await getDocs(collection(db, 'golferScores'))
      let batch = writeBatch(db)
      let count = 0
      scoresSnap.forEach(d => { batch.delete(d.ref); count++; })
      if (count > 0) await batch.commit()

      // Players collection is NOT cleared — it's a permanent ESPN ID + headshot cache
      // that accumulates across tournaments

      // Clear all entries (team picks)
      const entriesSnap = await getDocs(collection(db, 'entries'))
      batch = writeBatch(db)
      count = 0
      entriesSnap.forEach(d => { batch.delete(d.ref); count++; })
      if (count > 0) await batch.commit()

      // Clear group data
      await setDoc(doc(db, 'settings', 'groups'), groupsPayload([]))

      // Reset hasPaid on all profiles
      const profilesSnap = await getDocs(collection(db, 'profiles'))
      batch = writeBatch(db)
      count = 0
      profilesSnap.forEach(d => {
        if (d.data().hasPaid) {
          batch.update(d.ref, { hasPaid: false, paymentType: '', paymentMethod: '', paidAt: null, paymentDate: null })
          count++
        }
      })
      if (count > 0) await batch.commit()

      // Reset syncMeta
      await setDoc(doc(db, 'settings', 'syncMeta'), {
        lastSync: null, playerCount: 0, eventId: '', source: '',
      })

      // Reset tournament settings — preserve entryFee, payoutSplits, countingPlayers, mcPenaltyRule
      await setDoc(doc(db, 'settings', 'tournament'), {
        isActive: false,
        isLocked: false,
        liveScoring: false,
        espnEventId: '',
      }, { merge: true })

      setDone(true)
      setTimeout(() => setDone(false), 4000)
    } catch (err) {
      toast('Reset failed: ' + err.message, 'error')
    }
    setResetting(false)
  }

  return (
    <div className="bg-red-50 border border-red-200 rounded-2xl p-4">
      <p className="text-sm font-semibold text-red-700 mb-3">Reset for New Tournament</p>
      <button onClick={handleReset} disabled={resetting}
        className="w-full py-2.5 rounded-xl font-semibold text-sm border border-red-300 text-red-600 hover:bg-red-100 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
        {done ? <><CheckCircle size={15} className="text-green-500" /> Reset complete</> : resetting ? 'Resetting...' : '🔄 Reset for New Tournament'}
      </button>
    </div>
  )
}
