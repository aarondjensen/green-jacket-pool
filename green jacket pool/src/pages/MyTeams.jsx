import { useState, useEffect } from 'react'
import { db, collection, onSnapshot, doc, setDoc, deleteDoc, serverTimestamp, GOLFER_GROUPS, ALL_GOLFERS, scoreDisplay, scoreColor } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Plus, Edit3, Save, Trash2, Lock, X, Check, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react'

function GolferGroup({ group, selected, onSelect, golferScores, isLocked }) {
  const [open, setOpen] = useState(true)
  const selectedInGroup = group.golfers.find(g => g.id === selected)

  return (
    <div className="bg-white rounded-2xl border border-masters-light shadow-sm overflow-hidden">
      <button className="w-full flex items-center justify-between p-4 bg-masters-green/5 hover:bg-masters-green/10 transition-colors" onClick={() => setOpen(!open)}>
        <div className="flex items-center gap-2">
          <span className="text-masters-green font-bold text-sm">{group.name}</span>
          {selectedInGroup && <span className="bg-masters-green text-white text-xs px-2 py-0.5 rounded-full font-medium">✓ {selectedInGroup.name.split(' ').pop()}</span>}
        </div>
        {open ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
      </button>
      {open && (
        <div className="divide-y divide-gray-50">
          {group.golfers.map(golfer => {
            const gs = golferScores[golfer.id] || {}
            const isSelected = selected === golfer.id
            return (
              <button key={golfer.id} disabled={isLocked} onClick={() => !isLocked && onSelect(group.id, golfer.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 transition-colors text-left
                  ${isSelected ? 'bg-masters-green/10' : 'hover:bg-gray-50'}
                  ${isLocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
              >
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${isSelected ? 'border-masters-green bg-masters-green' : 'border-gray-300'}`}>
                  {isSelected && <Check size={11} className="text-white" strokeWidth={3} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${isSelected ? 'text-masters-green' : 'text-gray-700'}`}>{golfer.name}</p>
                  {gs.isCut && <p className="text-xs text-gray-400">Missed Cut</p>}
                </div>
                {gs.totalScore !== undefined && (
                  <div className="text-right">
                    <p className={`text-sm font-bold ${gs.isCut ? 'text-gray-400' : scoreColor(gs.totalScore)}`}>{gs.isCut ? 'CUT' : scoreDisplay(gs.totalScore)}</p>
                    {gs.position && <p className="text-xs text-gray-400">{gs.position}</p>}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function EntryEditor({ entry, entryNumber, userId, onSaved, onCancel, golferScores, isLocked }) {
  const [name, setName] = useState(entry?.entryName || `My Team ${entryNumber}`)
  const [picks, setPicks] = useState(() => {
    if (!entry?.golferIds) return {}
    const p = {}
    GOLFER_GROUPS.forEach((group, i) => { if (entry.golferIds[i]) p[group.id] = entry.golferIds[i] })
    return p
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const totalPicks = Object.keys(picks).length
  const complete = totalPicks === 7

  const handleSave = async () => {
    if (!complete) return setError('Please select one golfer from each group')
    setSaving(true)
    setError('')
    const golferIds = GOLFER_GROUPS.map(g => picks[g.id]).filter(Boolean)
    const entryId = entry?.id || `${userId}_${entryNumber}`
    try {
      await setDoc(doc(db, 'entries', entryId), {
        userId,
        entryName: name,
        entryNumber,
        golferIds,
        hasPaid: entry?.hasPaid || false,
        updatedAt: serverTimestamp(),
        createdAt: entry?.createdAt || serverTimestamp(),
      }, { merge: true })
      onSaved()
    } catch (err) {
      setError(err.message)
    }
    setSaving(false)
  }

  return (
    <div>
      <div className="mb-4">
        <label className="block text-xs font-semibold text-masters-dark uppercase tracking-wider mb-1.5">Team Name</label>
        <input type="text" value={name} onChange={e => setName(e.target.value)} disabled={isLocked}
          className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50"
          placeholder="Give your team a name..." maxLength={40} />
      </div>
      {isLocked && (
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
          <Lock size={16} className="text-amber-500" />
          <p className="text-sm text-amber-700 font-medium">Tournament has started — roster locked</p>
        </div>
      )}
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-semibold text-gray-600">Select 1 golfer per group</p>
        <span className={`text-sm font-bold ${complete ? 'text-masters-green' : 'text-gray-400'}`}>{totalPicks}/7</span>
      </div>
      <div className="space-y-3 mb-4">
        {GOLFER_GROUPS.map(group => (
          <GolferGroup key={group.id} group={group} selected={picks[group.id]} onSelect={(gId, golferId) => setPicks(prev => ({ ...prev, [gId]: golferId }))} golferScores={golferScores} isLocked={isLocked} />
        ))}
      </div>
      {error && <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-3"><AlertCircle size={16} className="text-red-500" /><p className="text-sm text-red-600">{error}</p></div>}
      {!isLocked && (
        <div className="flex gap-2 sticky bottom-4">
          <button onClick={onCancel} className="flex-1 py-3 rounded-xl border border-gray-200 text-gray-600 font-medium text-sm hover:bg-gray-50 transition-colors">Cancel</button>
          <button onClick={handleSave} disabled={!complete || saving} className="flex-1 py-3 rounded-xl bg-masters-green text-white font-semibold text-sm uppercase tracking-wider hover:bg-masters-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
            {saving ? 'Saving...' : <><Save size={14} /><span>Save Team</span></>}
          </button>
        </div>
      )}
    </div>
  )
}

export default function MyTeams() {
  const { user, profile } = useAuth()
  const [entries, setEntries] = useState([])
  const [golferScores, setGolferScores] = useState({})
  const [settings, setSettings] = useState({})
  const [editing, setEditing] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    const unsubEntries = onSnapshot(
      collection(db, 'entries'),
      (snap) => {
        const myEntries = snap.docs
          .filter(d => d.data().userId === user.uid)
          .map(d => ({ id: d.id, ...d.data() }))
        setEntries(myEntries)
        setLoading(false)
      }
    )
    const unsubScores = onSnapshot(collection(db, 'golferScores'), (snap) => {
      const s = {}
      snap.forEach(d => { s[d.id] = d.data() })
      setGolferScores(s)
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), (snap) => {
      if (snap.exists()) setSettings(snap.data())
    })
    return () => { unsubEntries(); unsubScores(); unsubSettings() }
  }, [user])

  const isLocked = settings.isLocked

  const handleDelete = async (entryId) => {
    if (!confirm('Delete this team?')) return
    await deleteDoc(doc(db, 'entries', entryId))
  }

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>

  if (editing !== null) {
    const entry = entries.find(e => e.entryNumber === editing)
    return (
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-5">
          <button onClick={() => setEditing(null)} className="p-2 rounded-xl hover:bg-gray-100"><X size={20} className="text-gray-500" /></button>
          <h2 className="font-display text-xl text-masters-dark">{entry ? 'Edit' : 'Create'} Team {editing}</h2>
        </div>
        <EntryEditor entry={entry} entryNumber={editing} userId={user.uid} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} golferScores={golferScores} isLocked={isLocked} />
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-6">
        <h2 className="font-display text-2xl text-masters-dark">My Teams</h2>
        <p className="text-gray-500 text-sm mt-1">
          {profile?.firstName} {profile?.lastName} • {entries.length}/2 teams
          {!profile?.hasPaid && <span className="text-orange-500 ml-2">• Payment pending</span>}
        </p>
      </div>
      {isLocked && (
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 mb-4">
          <Lock size={16} className="text-amber-500" />
          <p className="text-sm text-amber-700 font-medium">Tournament in progress — rosters are locked</p>
        </div>
      )}
      <div className="space-y-4">
        {[1, 2].map(num => {
          const entry = entries.find(e => e.entryNumber === num)
          if (entry) {
            const golferDetails = (entry.golferIds || []).map(id => ({
              id, name: ALL_GOLFERS.find(g => g.id === id)?.name || id,
              score: golferScores[id]?.totalScore ?? 0,
              isCut: golferScores[id]?.isCut || false,
            })).sort((a, b) => a.score - b.score)
            const countingScore = golferDetails.slice(0, 6).reduce((sum, g) => sum + g.score, 0)
            return (
              <div key={num} className="bg-white rounded-2xl border border-masters-light shadow-sm p-4">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="bg-masters-green text-white text-xs font-bold px-2 py-0.5 rounded-full">Team {num}</span>
                      {isLocked && <Lock size={12} className="text-amber-500" />}
                    </div>
                    <h3 className="font-display text-lg text-masters-dark mt-1">{entry.entryName}</h3>
                  </div>
                  <div className="text-right">
                    <p className={`text-2xl font-bold font-display ${scoreColor(countingScore)}`}>{scoreDisplay(countingScore)}</p>
                    <p className="text-xs text-gray-400">Best 6</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-1 mb-4">
                  {golferDetails.map((g, i) => (
                    <div key={g.id} className={`flex items-center justify-between py-1.5 px-2 rounded-lg ${i < 6 ? 'bg-masters-cream' : 'opacity-50 bg-gray-50'}`}>
                      <div className="flex items-center gap-2">
                        {i < 6 ? <span className="w-4 h-4 rounded-full bg-masters-green text-white text-xs flex items-center justify-center font-bold">{i+1}</span>
                          : <span className="w-4 h-4 rounded-full bg-gray-200 text-gray-400 text-xs flex items-center justify-center">✕</span>}
                        <span className="text-sm text-gray-700">{g.name}</span>
                      </div>
                      <span className={`text-sm font-semibold ${g.isCut ? 'text-gray-400' : scoreColor(g.score)}`}>{g.isCut ? 'CUT' : scoreDisplay(g.score)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  {!isLocked && (
                    <button onClick={() => setEditing(num)} className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-masters-green text-masters-green font-medium text-sm hover:bg-masters-green/5 transition-colors">
                      <Edit3 size={14} /> Edit Roster
                    </button>
                  )}
                  {!isLocked && (
                    <button onClick={() => handleDelete(entry.id)} className="p-2.5 rounded-xl border border-red-200 text-red-400 hover:bg-red-50 transition-colors">
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            )
          }
          return (
            <button key={num} onClick={() => setEditing(num)} disabled={isLocked}
              className="w-full bg-white rounded-2xl border-2 border-dashed border-masters-light p-6 text-center hover:border-masters-green hover:bg-masters-green/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed group">
              <div className="w-10 h-10 rounded-full bg-masters-green/10 flex items-center justify-center mx-auto mb-2 group-hover:bg-masters-green/20 transition-colors">
                <Plus size={20} className="text-masters-green" />
              </div>
              <p className="font-semibold text-masters-green">Create Team {num}</p>
              <p className="text-xs text-gray-400 mt-1">Pick 1 golfer from each of the 7 groups</p>
            </button>
          )
        })}
      </div>
      <div className="mt-6 p-4 bg-masters-cream rounded-2xl border border-masters-light">
        <p className="text-xs font-semibold text-masters-dark uppercase tracking-wider mb-2">Scoring Rules</p>
        <ul className="text-xs text-gray-600 space-y-1">
          <li>• Select 1 golfer from each of the 7 groups</li>
          <li>• Your score = best 6 of 7 golfers' scores relative to par</li>
          <li>• Lower score is better (like real golf)</li>
          <li>• Top 10% of entries win prize money</li>
        </ul>
      </div>
    </div>
  )
}
