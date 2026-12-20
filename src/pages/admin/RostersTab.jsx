import { useState, useEffect } from 'react'
import { db, doc, onSnapshot, setDoc, serverTimestamp } from '../../lib/firebase'
import { useFeedback } from '../../components/Feedback'
import { Save, Search, Edit2, X } from 'lucide-react'

// ─── EDIT ROSTER MODAL ────────────────────────────────────────────────────────
function EditRosterModal({ entry, groups, onClose }) {
  // Build initial picks: map each group to the golfer ID currently selected from it
  const initPicks = () => {
    const p = {}
    groups.forEach(group => {
      const picksAllowed = group.picksPerGroup || 1
      if (picksAllowed === 1) {
        const found = (entry.golferIds || []).find(id => group.golfers?.some(g => g.id === id))
        p[group.id] = found || ''
      } else {
        const found = (entry.golferIds || []).filter(id => group.golfers?.some(g => g.id === id))
        p[group.id] = found
      }
    })
    return p
  }

  const [picks, setPicks] = useState(initPicks)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    const golferIds = groups.flatMap(g => {
      const s = picks[g.id]
      return Array.isArray(s) ? s.filter(Boolean) : s ? [s] : []
    })
    await setDoc(doc(db, 'entries', entry.id), { golferIds, updatedAt: serverTimestamp() }, { merge: true })
    setSaving(false)
    setSaved(true)
    setTimeout(() => { setSaved(false); onClose() }, 800)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 px-0 sm:px-6">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-sm max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-gray-100 flex-shrink-0">
          <div>
            <h3 className="font-bold text-masters-dark text-base">{entry.entryName}</h3>
            <p className="text-xs text-gray-500 mt-0.5">Edit roster picks</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-600 p-1"><X size={18} /></button>
        </div>
        {/* Group selectors */}
        <div className="overflow-y-auto flex-1 px-5 py-3 space-y-3">
          {groups.map(group => {
            const picksAllowed = group.picksPerGroup || 1
            const golfers = group.golfers || []
            return (
              <div key={group.id}>
                <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-wider mb-1.5">{group.name}</p>
                {picksAllowed === 1 ? (
                  <select
                    value={picks[group.id] || ''}
                    onChange={e => setPicks(prev => ({ ...prev, [group.id]: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green bg-white"
                  >
                    <option value="">— Select a golfer —</option>
                    {golfers.map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-1.5">
                    {Array.from({ length: picksAllowed }).map((_, i) => {
                      const currentPicks = Array.isArray(picks[group.id]) ? picks[group.id] : []
                      const selectedAtSlot = currentPicks[i] || ''
                      const otherSelected = new Set(currentPicks.filter((id, idx) => idx !== i && id))
                      return (
                        <select
                          key={i}
                          value={selectedAtSlot}
                          onChange={e => {
                            const updated = [...(Array.isArray(picks[group.id]) ? picks[group.id] : [])]
                            updated[i] = e.target.value
                            setPicks(prev => ({ ...prev, [group.id]: updated }))
                          }}
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green bg-white"
                        >
                          <option value="">— Pick {i + 1} —</option>
                          {golfers.map(g => (
                            <option key={g.id} value={g.id} disabled={otherSelected.has(g.id)}>{g.name}</option>
                          ))}
                        </select>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {/* Footer */}
        <div className="flex gap-2 px-5 py-4 border-t border-gray-100 flex-shrink-0">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 font-medium hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving || saved}
            className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${saved ? 'bg-green-500 text-white' : 'bg-masters-green text-white disabled:opacity-50'}`}>
            {saved ? '✓ Saved' : saving ? 'Saving…' : 'Save Roster'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── ROSTERS TAB ──────────────────────────────────────────────────────────────
export function RostersTab({ entries, profiles }) {
  const { toast } = useFeedback()
  const [search, setSearch] = useState('')
  const [editingName, setEditingName] = useState({})
  const [saving, setSaving] = useState(null)
  const [groups, setGroups] = useState([])
  const [incompleteOnly, setIncompleteOnly] = useState(false)
  const [withdrawnFilter, setWithdrawnFilter] = useState(false)
  const [editingProfile, setEditingProfile] = useState(null)
  const [editingRoster, setEditingRoster] = useState(null)

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'groups'), snap => {
      if (snap.exists()) setGroups(snap.data().groups || [])
    })
    return unsub
  }, [])

  const allGolfers = groups.flatMap(g => g.golfers || [])
  const totalRequired = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)
  const profileMap = {}
  const incompleteCount = totalRequired > 0
    ? entries.filter(e => (e.golferIds || []).length < totalRequired).length
    : 0
  profiles.forEach(p => { profileMap[p.id] = p })

  const validGolferIds = new Set(allGolfers.map(g => g.id))
  const affectedEntryIds = new Set(
    entries
      .filter(e => (e.golferIds || []).some(id => !validGolferIds.has(id)))
      .map(e => e.id)
  )

  const saveEntryName = async (entryId, newName) => {
    if (!newName?.trim()) return
    setSaving(entryId)
    await setDoc(doc(db, 'entries', entryId), { entryName: newName.trim() }, { merge: true })
    setSaving(null)
    setEditingName(prev => { const n = {...prev}; delete n[entryId]; return n })
  }

  const fmtGolfer = (id) => {
    const g = allGolfers.find(x => x.id === id)
    if (!g) return null
    return g.name.trim().split(' ').slice(-1)[0] // last name only
  }

  const filtered = entries.filter(e => {
    if (incompleteOnly && totalRequired > 0 && (e.golferIds || []).length >= totalRequired) return false
    if (withdrawnFilter && !affectedEntryIds.has(e.id)) return false
    const q = search.toLowerCase()
    if (!q) return true
    const prof = profileMap[e.userId]
    const golferNames = (e.golferIds || []).map(id => fmtGolfer(id)).filter(Boolean).join(' ').toLowerCase()
    return e.entryName?.toLowerCase().includes(q) ||
      prof?.firstName?.toLowerCase().includes(q) ||
      prof?.lastName?.toLowerCase().includes(q) ||
      prof?.email?.toLowerCase().includes(q) ||
      golferNames.includes(q)
  })

  return (
    <div>
      {editingProfile && (
        <EditProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}
      {editingRoster && (
        <EditRosterModal
          entry={editingRoster}
          groups={groups}
          onClose={() => setEditingRoster(null)}
        />
      )}

      {/* Toolbar */}
      <div className="flex gap-2 mb-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-3 text-gray-500" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, or golfer..."
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
        </div>
        <button onClick={() => setIncompleteOnly(f => !f)}
          className={`flex-shrink-0 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${incompleteOnly ? 'bg-orange-500 text-white border-orange-500' : 'bg-white border-gray-200 text-gray-500 hover:border-orange-300 hover:text-orange-500'}`}>
          ⚠ {incompleteCount}
        </button>
        {affectedEntryIds.size > 0 && (
          <button onClick={() => setWithdrawnFilter(f => !f)}
            className={`flex-shrink-0 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${withdrawnFilter ? 'bg-red-500 text-white border-red-500' : 'bg-white border-red-200 text-red-500 hover:bg-red-50'}`}>
            🚫 {affectedEntryIds.size}
          </button>
        )}
      </div>

      {/* Notify users with incomplete rosters */}
      {incompleteCount > 0 && (
        <button
          onClick={() => {
            const incompleteEntries = entries.filter(e => totalRequired > 0 && (e.golferIds || []).length < totalRequired)
            const emails = [...new Set(incompleteEntries.map(e => profileMap[e.userId]?.email).filter(Boolean))]
            if (emails.length === 0) { toast('No email addresses found for incomplete rosters', 'info'); return }
            const subject = encodeURIComponent('Green Jacket Pool — Complete Your Roster')
            const body = encodeURIComponent('Hey!\n\nYour roster for The Green Jacket Pool is incomplete. Head to thegreenjacketpool.com to finish your picks before the tournament starts.\n\nThanks!')
            window.open(`mailto:?bcc=${emails.join(',')}&subject=${subject}&body=${body}`)
          }}
          className="w-full mb-3 flex items-center justify-center gap-2 py-2.5 rounded-xl border border-orange-300 bg-orange-50 text-orange-600 text-sm font-semibold hover:bg-orange-100 transition-colors">
          ✉ Email {incompleteCount} Incomplete Roster{incompleteCount !== 1 ? 's' : ''}
        </button>
      )}

      <div className="space-y-2">
        {filtered.map(entry => {
          const prof = profileMap[entry.userId] || {}
          const hasProfile = prof.firstName || prof.lastName
          const picks = entry.golferIds || []
          const isIncomplete = totalRequired > 0 && picks.length < totalRequired
          const isDrafting = editingName[entry.id] !== undefined
          const draftVal = editingName[entry.id] ?? entry.entryName ?? ''
          const userLabel = hasProfile
            ? [prof.firstName, prof.lastName].filter(Boolean).join(' ') + (prof.email ? ` · ${prof.email}` : '')
            : null

          return (
            <div key={entry.id} className={`bg-white rounded-xl border p-3 ${affectedEntryIds.has(entry.id) ? 'border-red-300 bg-red-50' : isIncomplete ? 'border-orange-300 bg-orange-50' : !hasProfile ? 'border-orange-200 bg-orange-50/50' : 'border-masters-light'}`}>
              {/* Team name + user inline */}
              <div className="flex items-start gap-2 mb-1">
                <input
                  value={isDrafting ? draftVal : (entry.entryName || '')}
                  onChange={e => setEditingName(prev => ({ ...prev, [entry.id]: e.target.value }))}
                  onFocus={() => { if (!isDrafting) setEditingName(prev => ({ ...prev, [entry.id]: entry.entryName || '' })) }}
                  onBlur={() => { if (isDrafting) saveEntryName(entry.id, draftVal) }}
                  onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                  placeholder="Team name..."
                  className={`text-sm font-bold bg-transparent focus:outline-none focus:border-b focus:border-masters-green min-w-0 truncate w-28 flex-shrink-0 ${affectedEntryIds.has(entry.id) ? 'text-red-700' : isIncomplete ? 'text-orange-700' : 'text-gray-800'}`}
                />
                <span className="text-gray-400 flex-shrink-0 text-sm">·</span>
                {userLabel
                  ? <button onClick={() => setEditingProfile({ id: entry.userId, firstName: prof.firstName || '', lastName: prof.lastName || '', email: prof.email })}
                      className="text-xs text-gray-500 truncate flex-1 mt-0.5 text-left hover:text-masters-green flex items-center gap-1">
                      {userLabel}
                      <Edit2 size={10} className="flex-shrink-0 opacity-50" />
                    </button>
                  : <button onClick={() => setEditingProfile({ id: entry.userId, firstName: '', lastName: '', email: prof.email || '' })}
                      className="text-xs text-orange-400 font-medium mt-0.5 flex-1 text-left hover:text-orange-600">
                      ⚠ No profile · {entry.userId?.slice(0,8)}…
                    </button>
                }
                {affectedEntryIds.has(entry.id) && (
                  <span className="text-xs font-semibold bg-red-100 text-red-600 px-2 py-0.5 rounded-full flex-shrink-0">🚫 WD</span>
                )}
                {isIncomplete && !affectedEntryIds.has(entry.id) && (
                  <span className="text-xs font-bold text-orange-500 flex-shrink-0">⚠ {picks.length}/{totalRequired}</span>
                )}
                {isDrafting && (
                  <button onClick={() => saveEntryName(entry.id, draftVal)} disabled={saving === entry.id}
                    className="text-xs bg-masters-green text-white px-2 py-0.5 rounded-lg font-semibold flex-shrink-0">
                    {saving === entry.id ? '…' : 'Save'}
                  </button>
                )}
                {/* Edit roster button */}
                <button
                  onClick={() => setEditingRoster(entry)}
                  className="flex-shrink-0 p-1 text-gray-400 hover:text-masters-green transition-colors ml-auto"
                  title="Edit picks">
                  <Edit2 size={13} />
                </button>
              </div>
              {/* Golfer picks — last names only, withdrawn picks highlighted */}
              {picks.length > 0
                ? <p className="text-xs leading-relaxed">
                    {picks.map(id => {
                      const name = fmtGolfer(id)
                      const isWD = !validGolferIds.has(id)
                      if (isWD) {
                        return <span key={id} className="text-red-500 font-semibold line-through">{name || id} </span>
                      }
                      return <span key={id} className="text-gray-500">{name}{' · '}</span>
                    })}
                  </p>
                : <p className="text-xs text-orange-400 font-medium">No picks made yet</p>
              }
            </div>
          )
        })}
        {filtered.length === 0 && <p className="text-center text-gray-500 py-8 text-sm">No entries yet</p>}
      </div>
    </div>
  )
}
