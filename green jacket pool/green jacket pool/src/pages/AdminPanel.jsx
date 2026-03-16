import { useState, useEffect } from 'react'
import { db, collection, doc, onSnapshot, updateDoc, setDoc, writeBatch, serverTimestamp, GOLFER_GROUPS, seedGolferScores } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Save, CheckCircle, XCircle, Search, Edit2, X, AlertTriangle, RefreshCw, Zap, ChevronDown, ChevronUp } from 'lucide-react'

const tabs = ['Sync', 'Scores', 'Payments', 'Rosters', 'Settings']

// ─── SYNC TAB ─────────────────────────────────────────────────────────────────
function SyncTab({ golferScores, settings, onSeedScores }) {
  const [syncing, setSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState(null)
  const [autoSync, setAutoSync] = useState(false)
  const [lastSync, setLastSync] = useState(null)

  useEffect(() => {
    if (!autoSync || !settings?.isActive) return
    const interval = setInterval(() => handleSync(), 5 * 60 * 1000)
    return () => clearInterval(interval)
  }, [autoSync, settings?.isActive])

  const handleSync = async () => {
    setSyncing(true)
    setSyncResult(null)
    try {
      // Calls a Firebase Cloud Function (or your own backend endpoint)
      // that fetches SportRadar data and writes to Firestore
      const resp = await fetch(`https://us-central1-${import.meta.env.VITE_FIREBASE_PROJECT_ID}.cloudfunctions.net/syncScores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      const data = await resp.json()
      setSyncResult(data)
      setLastSync(new Date())
    } catch (err) {
      setSyncResult({ success: false, error: err.message })
    }
    setSyncing(false)
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-masters-light p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-800">Live Score Sync</h3>
            <p className="text-xs text-gray-400 mt-0.5">SportRadar Golf API → Firestore</p>
          </div>
          <div className={`text-xs font-medium px-2.5 py-1 rounded-full ${settings?.isActive ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
            {settings?.isActive ? '● Live' : '○ Pre-Tourney'}
          </div>
        </div>
        <button onClick={handleSync} disabled={syncing} className="w-full bg-masters-green text-white py-4 rounded-xl font-bold text-sm uppercase tracking-wider hover:bg-masters-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
          <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
          {syncing ? 'Syncing Scores...' : 'Sync Scores Now'}
        </button>
        {lastSync && <p className="text-xs text-gray-400 text-center mt-2">Last synced {lastSync.toLocaleTimeString()}</p>}
      </div>

      {syncResult && (
        <div className={`rounded-2xl border p-4 ${syncResult.success ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100'}`}>
          <div className="flex items-start gap-2">
            {syncResult.success ? <CheckCircle size={18} className="text-green-500 flex-shrink-0 mt-0.5" /> : <XCircle size={18} className="text-red-500 flex-shrink-0 mt-0.5" />}
            <div>
              <p className={`text-sm font-semibold ${syncResult.success ? 'text-green-700' : 'text-red-700'}`}>
                {syncResult.success ? `Updated ${syncResult.updated} golfers` : 'Sync Failed'}
              </p>
              {!syncResult.success && <p className="text-xs text-red-600 mt-1">{syncResult.error}</p>}
              {syncResult.unmatched?.length > 0 && <p className="text-xs text-amber-600 mt-1">⚠ Unmatched: {syncResult.unmatched.join(', ')}</p>}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold text-gray-700">Auto-Sync Every 5 Min</p>
            <p className="text-xs text-gray-400">Only while this page is open</p>
          </div>
          <button onClick={() => setAutoSync(!autoSync)} className={`w-12 h-6 rounded-full transition-colors relative ${autoSync ? 'bg-masters-green' : 'bg-gray-200'}`}>
            <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${autoSync ? 'translate-x-6' : 'translate-x-0.5'}`} />
          </button>
        </div>
        {autoSync && <p className="mt-2 text-xs text-masters-green flex items-center gap-1"><Zap size={11} /> Auto-syncing enabled</p>}
      </div>

      {/* Initialize scores */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-sm font-semibold text-gray-700 mb-1">Initialize Golfer Scores</p>
        <p className="text-xs text-gray-400 mb-3">Run once to create Firestore docs for all golfers (safe to re-run).</p>
        <button onClick={onSeedScores} className="w-full py-2.5 rounded-xl border border-masters-green text-masters-green font-semibold text-sm hover:bg-masters-green/5 transition-colors">
          Seed Golfer Scores
        </button>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
        <div className="flex items-start gap-2">
          <AlertTriangle size={16} className="text-amber-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-amber-700 mb-2">Cloud Function Setup Required</p>
            <p className="text-xs text-amber-600 mb-2">To enable live sync, deploy the included Cloud Function:</p>
            <ol className="text-xs text-amber-700 space-y-1 list-decimal list-inside">
              <li>Get a SportRadar Golf API trial key at sportradar.com</li>
              <li><span className="font-mono bg-amber-100 px-1 rounded">cd functions && npm install</span></li>
              <li><span className="font-mono bg-amber-100 px-1 rounded">firebase deploy --only functions</span></li>
              <li>Set config: <span className="font-mono bg-amber-100 px-1 rounded">firebase functions:config:set sportradar.key="YOUR_KEY"</span></li>
            </ol>
            <p className="text-xs text-amber-600 mt-2">Until then, use the <strong>Scores tab</strong> for manual entry — updates push live instantly.</p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── SCORES TAB ───────────────────────────────────────────────────────────────
function ScoresTab({ golferScores }) {
  const [edits, setEdits] = useState({})
  const [saving, setSaving] = useState(false)
  const [openGroups, setOpenGroups] = useState(() => Object.fromEntries(GOLFER_GROUPS.map(g => [g.id, true])))

  const edit = (id, field, value) => setEdits(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))
  const getVal = (id, field, original) => edits[id]?.[field] !== undefined ? edits[id][field] : original

  const saveAll = async () => {
    setSaving(true)
    const batch = writeBatch(db)
    for (const [golferId, changes] of Object.entries(edits)) {
      batch.update(doc(db, 'golferScores', golferId), { ...changes, updatedAt: serverTimestamp() })
    }
    await batch.commit()
    setEdits({})
    setSaving(false)
  }

  const hasEdits = Object.keys(edits).length > 0

  return (
    <div>
      {hasEdits && (
        <div className="sticky top-0 bg-masters-green text-white px-4 py-3 rounded-xl mb-4 flex items-center justify-between z-10 shadow-lg">
          <span className="text-sm font-medium">{Object.keys(edits).length} unsaved changes</span>
          <button onClick={saveAll} disabled={saving} className="bg-white text-masters-green font-bold text-sm px-4 py-1.5 rounded-lg flex items-center gap-1.5">
            <Save size={14} /> {saving ? 'Saving...' : 'Save All'}
          </button>
        </div>
      )}
      <div className="bg-masters-cream rounded-xl p-3 mb-4 grid grid-cols-4 gap-2 text-xs text-gray-500 font-medium">
        <span className="col-span-1">Golfer</span>
        <span className="text-center">Score</span>
        <span className="text-center">Pos</span>
        <span className="text-center">CUT</span>
      </div>
      <div className="space-y-2">
        {GOLFER_GROUPS.map(group => (
          <div key={group.id} className="bg-white rounded-2xl border border-masters-light overflow-hidden">
            <button className="w-full flex items-center justify-between bg-masters-green/8 px-4 py-2.5 hover:bg-masters-green/12 transition-colors"
              onClick={() => setOpenGroups(prev => ({ ...prev, [group.id]: !prev[group.id] }))}>
              <p className="text-xs font-bold text-masters-green uppercase tracking-wider">{group.name}</p>
              {openGroups[group.id] ? <ChevronUp size={14} className="text-masters-green/60" /> : <ChevronDown size={14} className="text-masters-green/60" />}
            </button>
            {openGroups[group.id] && group.golfers.map(golfer => {
              const gs = golferScores[golfer.id] || {}
              const isDirty = !!edits[golfer.id]
              return (
                <div key={golfer.id} className={`flex items-center gap-2 px-3 py-2.5 border-t border-gray-50 ${isDirty ? 'bg-yellow-50' : ''}`}>
                  <span className={`flex-1 text-sm min-w-0 truncate ${isDirty ? 'font-semibold text-masters-dark' : 'text-gray-700'}`}>{golfer.name}</span>
                  <input type="number" value={getVal(golfer.id, 'totalScore', gs.totalScore ?? 0)}
                    onChange={e => edit(golfer.id, 'totalScore', parseInt(e.target.value) || 0)}
                    className="w-14 text-center text-sm border border-gray-200 rounded-lg py-1.5 px-1 focus:outline-none focus:ring-2 focus:ring-masters-green" />
                  <input type="text" value={getVal(golfer.id, 'position', gs.position ?? '')}
                    onChange={e => edit(golfer.id, 'position', e.target.value)}
                    className="w-12 text-center text-xs border border-gray-200 rounded-lg py-1.5 px-1 focus:outline-none focus:ring-2 focus:ring-masters-green" placeholder="T1" />
                  <label className="flex items-center gap-1 text-xs text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={getVal(golfer.id, 'isCut', gs.isCut ?? false)}
                      onChange={e => edit(golfer.id, 'isCut', e.target.checked)} className="w-3.5 h-3.5 accent-red-500" />
                    CUT
                  </label>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="text-xs text-gray-400 text-center mt-4">Score = relative to par (−5 = five under, +2 = two over)</p>
    </div>
  )
}

// ─── PAYMENTS TAB ─────────────────────────────────────────────────────────────
function PaymentsTab({ profiles }) {
  const [search, setSearch] = useState('')
  const paid = profiles.filter(p => p.hasPaid).length

  const filtered = profiles.filter(p => {
    const q = search.toLowerCase()
    return !q || p.firstName?.toLowerCase().includes(q) || p.lastName?.toLowerCase().includes(q) || p.email?.toLowerCase().includes(q)
  })

  const togglePaid = async (profileId, hasPaid) => {
    await updateDoc(doc(db, 'profiles', profileId), { hasPaid, paidAt: hasPaid ? new Date().toISOString() : null })
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="bg-green-50 rounded-2xl p-3 text-center border border-green-100">
          <p className="text-2xl font-bold text-green-600">{paid}</p>
          <p className="text-xs text-green-600 font-medium">Paid</p>
        </div>
        <div className="bg-orange-50 rounded-2xl p-3 text-center border border-orange-100">
          <p className="text-2xl font-bold text-orange-500">{profiles.length - paid}</p>
          <p className="text-xs text-orange-500 font-medium">Unpaid</p>
        </div>
      </div>
      <div className="relative mb-4">
        <Search size={14} className="absolute left-3 top-3 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search entrants..."
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
      </div>
      <div className="space-y-2">
        {filtered.map(p => (
          <div key={p.id} className={`flex items-center gap-3 p-3 rounded-xl border ${p.hasPaid ? 'bg-green-50 border-green-100' : 'bg-white border-gray-100'}`}>
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0 ${p.hasPaid ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-gray-500'}`}>
              {p.firstName?.[0]}{p.lastName?.[0]}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm text-gray-800">{p.firstName} {p.lastName}</p>
              <p className="text-xs text-gray-400 truncate">{p.email}</p>
              {p.paidAt && <p className="text-xs text-green-500">Paid {new Date(p.paidAt).toLocaleDateString()}</p>}
            </div>
            <button onClick={() => togglePaid(p.id, !p.hasPaid)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex-shrink-0
                ${p.hasPaid ? 'bg-green-100 text-green-600 hover:bg-red-100 hover:text-red-600' : 'bg-gray-100 text-gray-500 hover:bg-green-100 hover:text-green-600'}`}>
              {p.hasPaid ? <><CheckCircle size={12} /> Paid</> : <><XCircle size={12} /> Mark Paid</>}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── ROSTERS TAB ──────────────────────────────────────────────────────────────
function RostersTab({ entries, golferScores }) {
  const [editingEntry, setEditingEntry] = useState(null)
  const [picks, setPicks] = useState({})
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  const filtered = entries.filter(e => {
    const q = search.toLowerCase()
    return !q || e.entryName?.toLowerCase().includes(q) || e.firstName?.toLowerCase().includes(q) || e.lastName?.toLowerCase().includes(q)
  })

  const startEdit = (entry) => {
    setEditingEntry(entry)
    const p = {}
    GOLFER_GROUPS.forEach((group, i) => { if (entry.golferIds?.[i]) p[group.id] = entry.golferIds[i] })
    setPicks(p)
  }

  const saveEntry = async () => {
    setSaving(true)
    const golferIds = GOLFER_GROUPS.map(g => picks[g.id]).filter(Boolean)
    await updateDoc(doc(db, 'entries', editingEntry.id), { golferIds, updatedAt: serverTimestamp() })
    setSaving(false)
    setEditingEntry(null)
  }

  if (editingEntry) return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setEditingEntry(null)} className="p-2 rounded-xl hover:bg-gray-100"><X size={18} className="text-gray-500" /></button>
        <div>
          <p className="font-semibold text-gray-800">{editingEntry.entryName}</p>
          <p className="text-xs text-gray-400">{editingEntry.firstName} {editingEntry.lastName}</p>
        </div>
      </div>
      <div className="space-y-3 mb-4">
        {GOLFER_GROUPS.map(group => (
          <div key={group.id} className="bg-white rounded-xl border border-masters-light p-3">
            <p className="text-xs font-bold text-masters-green mb-2 uppercase tracking-wider">{group.name}</p>
            <div className="space-y-1">
              {group.golfers.map(g => (
                <label key={g.id} className="flex items-center gap-2.5 cursor-pointer p-1.5 rounded-lg hover:bg-gray-50">
                  <input type="radio" name={`group-${group.id}`} checked={picks[group.id] === g.id} onChange={() => setPicks(prev => ({ ...prev, [group.id]: g.id }))} className="accent-masters-green" />
                  <span className="text-sm text-gray-700">{g.name}</span>
                  {golferScores[g.id]?.isCut && <span className="text-xs text-red-400 font-medium">CUT</span>}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button onClick={saveEntry} disabled={saving} className="w-full bg-masters-green text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
        <Save size={16} /> {saving ? 'Saving...' : 'Save Roster'}
      </button>
    </div>
  )

  return (
    <div>
      <div className="relative mb-4">
        <Search size={14} className="absolute left-3 top-3 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search entries..."
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
      </div>
      <div className="space-y-2">
        {filtered.map(entry => (
          <div key={entry.id} className="bg-white rounded-xl border border-masters-light p-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="font-medium text-sm text-gray-800">{entry.entryName}</p>
              <p className="text-xs text-gray-400">{entry.firstName} {entry.lastName} • Team {entry.entryNumber}</p>
            </div>
            <button onClick={() => startEdit(entry)} className="flex items-center gap-1.5 px-3 py-2 bg-masters-green/10 text-masters-green rounded-lg text-xs font-semibold hover:bg-masters-green/20 transition-colors flex-shrink-0">
              <Edit2 size={12} /> Edit
            </button>
          </div>
        ))}
        {filtered.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">No entries found</p>}
      </div>
    </div>
  )
}

// ─── SETTINGS TAB ─────────────────────────────────────────────────────────────
function SettingsTab({ settings }) {
  const [form, setForm] = useState(settings || { isActive: false, isLocked: false, topPercentPaid: 10, entryFee: 0, prizePool: 0 })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => { setForm(settings || {}) }, [settings])

  const save = async () => {
    setSaving(true)
    await setDoc(doc(db, 'settings', 'tournament'), { ...form, updatedAt: serverTimestamp() }, { merge: true })
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const Toggle = ({ field, label, desc, activeColor }) => (
    <div className="flex items-center justify-between py-3 border-b border-gray-50 last:border-0">
      <div><p className="text-sm font-medium text-gray-700">{label}</p>{desc && <p className="text-xs text-gray-400 mt-0.5">{desc}</p>}</div>
      <button onClick={() => setForm(prev => ({ ...prev, [field]: !prev[field] }))}
        className={`w-12 h-6 rounded-full transition-colors relative flex-shrink-0 ml-4`}
        style={{ backgroundColor: form[field] ? activeColor : '#e5e7eb' }}>
        <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form[field] ? 'translate-x-6' : 'translate-x-0.5'}`} />
      </button>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Tournament Status</p>
        <Toggle field="isActive" label="Tournament Active" desc="Shows LIVE badge on leaderboard" activeColor="#1a5c38" />
        <Toggle field="isLocked" label="Lock All Rosters" desc="Prevents any roster changes" activeColor="#f59e0b" />
      </div>
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Prize Pool</p>
        <div className="space-y-3">
          {[['entryFee', 'Entry Fee ($)'], ['prizePool', 'Total Prize Pool ($)']].map(([field, label]) => (
            <div key={field}>
              <label className="text-xs text-gray-500 mb-1 block">{label}</label>
              <input type="number" value={form[field] || ''} onChange={e => setForm(prev => ({ ...prev, [field]: parseFloat(e.target.value) || 0 }))}
                className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" placeholder="0" />
            </div>
          ))}
          <div>
            <label className="text-xs text-gray-500 mb-1 block">Top % of entries paid out</label>
            <input type="number" min="1" max="50" value={form.topPercentPaid || 10} onChange={e => setForm(prev => ({ ...prev, topPercentPaid: parseInt(e.target.value) || 10 }))}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
          </div>
        </div>
      </div>
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
        <p className="text-sm font-semibold text-amber-700 mb-1">To grant admin access</p>
        <p className="text-xs text-amber-600">In Firebase Console → Firestore → profiles → find user → set <span className="font-mono bg-amber-100 px-1 rounded">isAdmin: true</span></p>
      </div>
      <button onClick={save} disabled={saving} className="w-full bg-masters-green text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
        {saved ? <><CheckCircle size={16} /> Saved!</> : saving ? 'Saving...' : <><Save size={16} /> Save Settings</>}
      </button>
    </div>
  )
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function AdminPanel() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState('Sync')
  const [golferScores, setGolferScores] = useState({})
  const [entries, setEntries] = useState([])
  const [profiles, setProfiles] = useState([])
  const [settings, setSettings] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const unsubScores = onSnapshot(collection(db, 'golferScores'), snap => {
      const s = {}; snap.forEach(d => { s[d.id] = { id: d.id, ...d.data() } }); setGolferScores(s)
    })
    const unsubEntries = onSnapshot(collection(db, 'entries'), async snap => {
      // Join with profile data
      const raw = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      // Fetch profile names for display (cached approach)
      const { getDocs, collection: fsCol } = await import('firebase/firestore'); const profileSnap = await getDocs(fsCol(db, 'profiles'))
      const profileMap = {}
      profileSnap.forEach(d => { profileMap[d.id] = d.data() })
      setEntries(raw.map(e => ({ ...e, firstName: profileMap[e.userId]?.firstName, lastName: profileMap[e.userId]?.lastName })))
      setLoading(false)
    })
    const unsubProfiles = onSnapshot(collection(db, 'profiles'), snap => {
      setProfiles(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
    })
    return () => { unsubScores(); unsubEntries(); unsubProfiles(); unsubSettings() }
  }, [])

  const handleSeedScores = async () => {
    await seedGolferScores()
    alert('Golfer scores initialized!')
  }

  if (!profile?.isAdmin) return (
    <div className="text-center py-20">
      <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4"><X size={24} className="text-red-400" /></div>
      <p className="text-gray-500 font-medium">Admin access required</p>
    </div>
  )

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-5">
        <h2 className="font-display text-2xl text-masters-dark">Admin Panel</h2>
        <p className="text-gray-500 text-sm mt-1">
          {entries.length} entries • {profiles.filter(p => p.hasPaid).length}/{profiles.length} paid
          {settings.isLocked && <span className="text-amber-500 ml-2">• Locked</span>}
          {settings.isActive && <span className="text-green-500 ml-2">• Live</span>}
        </p>
      </div>
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 mb-5 overflow-x-auto">
        {tabs.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap px-2 ${activeTab === tab ? 'bg-white text-masters-green shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            {tab}
          </button>
        ))}
      </div>
      {activeTab === 'Sync' && <SyncTab golferScores={golferScores} settings={settings} onSeedScores={handleSeedScores} />}
      {activeTab === 'Scores' && <ScoresTab golferScores={golferScores} />}
      {activeTab === 'Payments' && <PaymentsTab profiles={profiles} />}
      {activeTab === 'Rosters' && <RostersTab entries={entries} golferScores={golferScores} />}
      {activeTab === 'Settings' && <SettingsTab settings={settings} />}
    </div>
  )
}
