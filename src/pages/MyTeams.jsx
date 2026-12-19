import { useState, useEffect, useMemo, useCallback } from 'react'
import { rosterSaveError } from '../lib/authErrors'
import { db, collection, onSnapshot, doc, setDoc, deleteDoc, serverTimestamp } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Plus, Edit3, Save, Trash2, Lock, X, Check, CheckCircle, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react'
import { useFeedback } from '../components/Feedback'
import Avatar from '../components/Avatar'
import {
  buildScoreMap, buildEspnIdMap, findScoreByIdOrName,
  computeWorstRoundScores, mcEffectiveScore as mcEffGolf,
  rankEntries, isRosterComplete, computePrizePool, payoutBaseAmounts, payoutsByRank,
  fmtScore, scoreColor, ordinal
} from '../lib/golfUtils'

function GolferGroup({ group, selected, onSelect, isLocked, forceExpanded }) {
  const picksAllowed = group.picksPerGroup || 1
  const selectedArr = Array.isArray(selected) ? selected : (selected ? [selected] : [])
  const groupComplete = selectedArr.length >= picksAllowed
  const [collapsed, setCollapsed] = useState(false)

  // Auto-collapse when complete, auto-expand when incomplete or force-expanded
  useEffect(() => {
    if (forceExpanded) setCollapsed(false)
    else setCollapsed(groupComplete)
  }, [groupComplete, forceExpanded])

  const handleSelect = (golferId) => {
    if (isLocked) return
    if (picksAllowed === 1) {
      const newVal = selectedArr.includes(golferId) ? '' : golferId
      onSelect(group.id, newVal)
    } else {
      const newSelected = selectedArr.includes(golferId)
        ? selectedArr.filter(id => id !== golferId)
        : selectedArr.length < picksAllowed ? [...selectedArr, golferId] : selectedArr
      onSelect(group.id, newSelected)
    }
  }

  // Get selected golfer objects for collapsed summary
  const selectedGolfers = selectedArr.map(id => group.golfers?.find(g => g.id === id)).filter(Boolean)

  return (
    <div id={`group-${group.id}`} className={`rounded-2xl shadow-sm overflow-hidden border-2 transition-all duration-300 ${groupComplete ? 'border-masters-green bg-green-100' : 'border-gray-200 scoreboard'}`} style={{scrollMarginTop: '200px'}}>
      {/* Header — tappable to toggle collapse. 3-col grid keeps group name always centered */}
      <button onClick={() => setCollapsed(c => !c)} aria-expanded={!collapsed} className={`w-full grid px-3 py-2.5 transition-colors ${groupComplete ? 'bg-masters-green/20' : 'bg-gray-50'}`} style={{gridTemplateColumns: '1fr auto 1fr'}}>
        {/* Left: selected golfer name(s) */}
        <span className="text-xs text-masters-green font-medium truncate self-center text-left">
          {collapsed && selectedGolfers.length > 0
            ? selectedGolfers.map(g => {
                const parts = g.name.split(' ')
                return parts.length > 1 ? `${parts[0][0]}. ${parts[parts.length-1]}` : g.name
              }).join(', ')
            : ''}
        </span>
        {/* Center: group name — always perfectly centered */}
        <span className={`font-bold text-sm text-center flex-shrink-0 transition-colors px-3 ${groupComplete ? 'text-masters-green' : 'text-gray-700'}`}>{group.name}</span>
        {/* Right: pick counter */}
        <span className="self-center flex justify-end">
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${groupComplete ? 'bg-masters-green/10 text-masters-green' : 'bg-orange-100 text-orange-600'}`}>
            {selectedArr.length}/{picksAllowed}
          </span>
        </span>
      </button>
      {/* 3-column golfer grid — hidden when collapsed */}
      {!collapsed && (
        <div className="px-3 py-3">
          <div className="grid grid-cols-3 gap-y-3 gap-x-2 pb-1 place-items-center">
            {(group.golfers || []).map(golfer => {
              const isSelected = selectedArr.includes(golfer.id)
              const nameParts = golfer.name.split(' ')
              const lastNameStr = nameParts.length > 1 ? `${nameParts[0][0]}. ${nameParts[nameParts.length-1]}` : golfer.name
              return (
                <button key={golfer.id} disabled={isLocked} onClick={() => handleSelect(golfer.id)}
                  aria-pressed={isSelected} aria-label={`${golfer.name}${isSelected ? ', selected' : ''}`}
                  className={`flex flex-col items-center gap-1 transition-all ${isLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                  <div className="relative p-1">
                    <Avatar name={golfer.name} src={golfer.headshot} className="w-16 h-16" textClass="text-lg" ring=""
                      style={{
                        border: isSelected ? '3px solid #1a5c38' : '2px solid #e5e7eb',
                        outline: isSelected ? '2px solid #1a5c38' : 'none',
                        outlineOffset: '2px',
                      }} />
                    {isSelected && (
                      <div className="absolute bottom-0 right-0 w-5 h-5 bg-masters-green rounded-full flex items-center justify-center shadow">
                        <Check size={11} className="text-white" strokeWidth={3} />
                      </div>
                    )}
                  </div>
                  <span className={`font-semibold text-center leading-tight w-full truncate ${isSelected ? 'text-masters-green' : 'text-gray-600'}`}
                    style={{ fontSize: 'clamp(11px, 2.8vw, 14px)' }}>
                    {lastNameStr}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function EntryEditor({ entry, entryNumber, userId, groups, onSaved, onCancel, isLocked, profile }) {
  const { toast } = useFeedback()
  const playerLabel = (() => {
    const first = profile?.firstName?.[0] || ''
    const last = profile?.lastName || ''
    return first && last ? `${first}. ${last}` : profile?.firstName || ''
  })()
  const defaultName = () => {
    if (entry?.entryName) return entry.entryName.slice(0, 20)
    return '' // Start empty to encourage custom names
  }
  const [name, setName] = useState(defaultName)
  const [picks, setPicks] = useState(() => {
    if (!entry?.golferIds || !groups.length) return {}
    // Map existing golferIds back to group picks
    const p = {}
    groups.forEach(group => {
      const picksAllowed = group.picksPerGroup || 1
      if (picksAllowed === 1) {
        const found = entry.golferIds.find(id => group.golfers?.some(g => g.id === id))
        if (found) p[group.id] = found
      } else {
        const found = entry.golferIds.filter(id => group.golfers?.some(g => g.id === id))
        if (found.length) p[group.id] = found
      }
    })
    return p
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // For new entries with no picks yet, show team name prompt first
  const isNewEntry = !entry?.golferIds?.length
  const [namingStep, setNamingStep] = useState(isNewEntry)
  const [editingName, setEditingName] = useState(false)
  const [focusedGroupId, setFocusedGroupId] = useState(null)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [wasComplete, setWasComplete] = useState(false)

  const [showSavedToast, setShowSavedToast] = useState(false)

  const autoSave = async (newPicks, newName) => {
    const currentName = newName !== undefined ? newName : name
    const allPicks = groups.flatMap(g => {
      const s = newPicks[g.id]
      return Array.isArray(s) ? s : s ? [s] : []
    })
    if (allPicks.length === 0) return
    const entryId = entry?.id || `${userId}_${entryNumber}`
    try {
      await setDoc(doc(db, 'entries', entryId), {
        userId, entryName: currentName, entryNumber, golferIds: allPicks,
        hasPaid: entry?.hasPaid || false,
        updatedAt: serverTimestamp(),
        createdAt: entry?.createdAt || serverTimestamp(),
      }, { merge: true })
      setShowSavedToast(true)
      setTimeout(() => setShowSavedToast(false), 1500)
    } catch (e) {
      console.error('Auto-save failed', e)
      toast(rosterSaveError(e, isLocked), 'error')
    }
  }

  const totalRequired = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)
  const totalPicked = groups.reduce((sum, g) => {
    const s = picks[g.id]
    return sum + (Array.isArray(s) ? s.length : s ? 1 : 0)
  }, 0)
  // complete when every group has the required number of picks
  const complete = groups.length > 0 && groups.every(g => {
    const s = picks[g.id]
    const required = g.picksPerGroup || 1
    const picked = Array.isArray(s) ? s.length : s ? 1 : 0
    return picked >= required
  })

  // Show confirmation modal when roster transitions from incomplete to complete
  useEffect(() => {
    if (complete && !wasComplete && !isLocked) {
      setShowConfirmation(true)
    }
    setWasComplete(complete)
  }, [complete])

  const handleSave = async () => {
    if (!complete) return setError(`Please complete all picks (${totalPicked}/${totalRequired})`)
    setSaving(true)
    setError('')
    // Flatten all picks into a single golferIds array
    const golferIds = groups.flatMap(g => {
      const s = picks[g.id]
      return Array.isArray(s) ? s : s ? [s] : []
    })
    const entryId = entry?.id || `${userId}_${entryNumber}`
    try {
      await setDoc(doc(db, 'entries', entryId), {
        userId, entryName: name, entryNumber, golferIds,
        hasPaid: entry?.hasPaid || false,
        updatedAt: serverTimestamp(),
        createdAt: entry?.createdAt || serverTimestamp(),
      }, { merge: true })
      onSaved()
    } catch (err) {
      setError(rosterSaveError(err, isLocked))
    }
    setSaving(false)
  }

  // One golfer per group slot (first pick per group), indexed by group position
  const selectedByGroup = groups.map(g => {
    const sel = picks[g.id]
    const ids = Array.isArray(sel) ? sel : sel ? [sel] : []
    const firstId = ids[0]
    return firstId ? g.golfers?.find(gl => gl.id === firstId) || null : null
  })

  // ── Team name prompt screen (new entries only) ────────────────────────────
  if (namingStep) {
    const firstName = profile?.firstName || 'Your'
    const placeholder = `${firstName}'s Picks`
    return (
      <div className="max-w-sm mx-auto pt-4 px-4">
        <div className="text-center mb-8">
          <h2 className="font-display text-2xl text-white mb-1">Name Your Team</h2>
          <p className="text-white/60 text-sm">Get creative — you can change this later</p>
        </div>
        <div className="scoreboard rounded-2xl p-6 shadow-lg">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { if (!name.trim()) setName(placeholder); setNamingStep(false) } }}
            autoFocus
            maxLength={20}
            placeholder={placeholder}
            className="w-full text-xl font-bold text-masters-dark text-center border-b-2 border-gray-200 focus:border-masters-green focus:outline-none py-2 mb-1 transition-colors placeholder-gray-300"
          />
          <p className={`text-xs text-right mb-4 ${name.length >= 18 ? 'text-orange-400' : 'text-gray-400'}`}>{name.length}/20</p>
          {playerLabel && (
            <p className="text-center text-xs text-gray-500 mb-4">{playerLabel}{entryNumber === 2 ? ' · Entry 2' : ''}</p>
          )}
          <button
            onClick={() => {
              const finalName = name.trim() || placeholder
              setName(finalName)
              setNamingStep(false)
              autoSave(picks, finalName)
            }}
            className="w-full py-3 rounded-xl bg-masters-green text-white font-bold text-sm transition-colors hover:bg-masters-dark">
            Continue to Picks →
          </button>
          <button onClick={onCancel} className="w-full mt-2 py-2 text-sm text-gray-500 hover:text-gray-600 transition-colors">
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative">
      {/* Saved toast */}
      {showSavedToast && (
        <div className="fixed top-24 left-0 right-0 z-50 flex justify-center pointer-events-none"
          style={{ animation: 'fadeInDown 1.5s ease-in-out' }}>
          <div className="bg-masters-gold text-masters-dark px-5 py-2 rounded-full shadow-lg text-xs font-bold tracking-wider flex items-center gap-1.5 pointer-events-auto">
            <CheckCircle size={13} /> Saved
          </div>
        </div>
      )}
      {/* Sticky team header */}
      <div id="team-sticky-header" className="sticky top-0 z-30 bg-masters-dark/95 backdrop-blur-md border-b border-white/10 -mx-4 px-4 py-3 mb-4">
        {/* Row 1: team name + back button */}
        <div className="flex items-center justify-between mb-2">
          <div className="min-w-0 flex-1">
            {editingName && !isLocked ? (
              <input
                value={name}
                onChange={e => setName(e.target.value.slice(0, 20))}
                onBlur={() => { setEditingName(false); autoSave(picks, name.trim() || 'My Team') }}
                onKeyDown={e => { if (e.key === 'Enter') { e.target.blur() } }}
                autoFocus
                maxLength={20}
                className="bg-white/10 border border-white/30 rounded-lg px-2 py-1 text-white font-display text-lg font-bold w-full focus:outline-none focus:border-masters-gold"
              />
            ) : (
              <button
                onClick={() => !isLocked && setEditingName(true)}
                className="flex items-center gap-1.5 group">
                <span className="text-white font-display text-lg font-bold truncate">
                  {name || 'Team name…'}
                </span>
                {!isLocked && <Edit3 size={11} className="text-white/55 group-hover:text-white/60 flex-shrink-0 transition-colors" />}
              </button>
            )}
          </div>
          <button onClick={onCancel}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white/60 hover:text-white bg-white/10 hover:bg-white/15 transition-colors flex-shrink-0 ml-3">
            Done
          </button>
        </div>
        {/* Row 2: one slot per group, click empty to scroll to that group */}
        <div className="flex justify-between px-1 pb-0.5">
          {groups.map((groupForSlot, i) => {
            const golfer = selectedByGroup[i]
            return golfer ? (
              <div key={golfer.id} className="flex flex-col items-center gap-0.5" style={{width: `${100/groups.length}%`, maxWidth: `${100/groups.length}%`}}>
                <Avatar name={golfer.name} src={golfer.headshot} className="w-8 h-8" ring="border-2 border-masters-gold/60" textClass="text-xs" />
                <span className="text-white/70 leading-none text-center truncate w-full" style={{fontSize:'11px'}}>{golfer.name.split(' ').slice(-1)[0]}</span>
              </div>
            ) : (
              <button key={i} onClick={() => {
                if (groupForSlot) {
                  setFocusedGroupId(groupForSlot.id)
                  setTimeout(() => setFocusedGroupId(null), 1000)
                  const el = document.getElementById(`group-${groupForSlot.id}`)
                  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
              }} className="flex flex-col items-center gap-0.5" style={{width: `${100/groups.length}%`, maxWidth: `${100/groups.length}%`}}>
                <div className="w-8 h-8 rounded-full border-2 border-dashed border-white/20 hover:border-masters-gold/50 transition-colors" />
              </button>
            )
          })}
        </div>
      </div>

      {isLocked && (
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
          <Lock size={16} className="text-amber-500" />
          <p className="text-sm text-amber-700 font-medium">Tournament has started — roster locked</p>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="text-center py-12 scoreboard rounded-2xl">
          <p className="text-gray-500 font-medium">Groups not set up yet</p>
          <p className="text-xs text-gray-500 mt-1">The admin needs to create groups before you can pick</p>
        </div>
      ) : (
        <div className="space-y-3 mb-4" style={{paddingTop: '4px'}}>
          {groups.map((group) => {
            return (
              <GolferGroup key={group.id} group={group}
                selected={picks[group.id]}
                onSelect={(gId, val) => {
                  const newPicks = { ...picks, [gId]: val }
                  setPicks(newPicks)
                  autoSave(newPicks)
                }}
                isLocked={isLocked}
                forceExpanded={focusedGroupId === group.id} />
            )
          })}
        </div>
      )}
      {error && <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-3"><AlertCircle size={16} className="text-red-500" /><p className="text-sm text-red-600">{error}</p></div>}

      {/* Roster confirmation modal */}
      {showConfirmation && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setShowConfirmation(false)}>
          <div role="dialog" aria-modal="true" aria-label="Roster complete" className="w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="scoreboard rounded-2xl shadow-2xl px-4 pt-4 pb-4 border-2 border-masters-light">
              {/* Header */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-display text-lg text-masters-dark font-bold truncate">{name || 'My Team'}</h3>
                  <CheckCircle size={16} className="text-masters-green flex-shrink-0" />
                </div>
              </div>

              {/* Golfer grid — 4 columns matching MyTeams card */}
              <div className="grid grid-cols-4 gap-1.5 mb-4">
                {groups.flatMap(group => {
                  const picksAllowed = group.picksPerGroup || 1
                  const sel = picks[group.id]
                  const pickedIds = Array.isArray(sel) ? sel : sel ? [sel] : []
                  return pickedIds.slice(0, picksAllowed).map(id => {
                    const golfer = group.golfers?.find(g => g.id === id)
                    if (!golfer) return null
                    const displayName = golfer.name.split(' ').length > 1
                      ? `${golfer.name[0]}. ${golfer.name.split(' ').pop()}`
                      : golfer.name
                    return (
                      <div key={id} className="flex flex-col items-center gap-0.5">
                        <Avatar name={golfer.name} src={golfer.headshot} />
                        <span className="text-xs text-gray-700 font-semibold truncate w-full text-center leading-tight">
                          {displayName}
                        </span>
                      </div>
                    )
                  }).filter(Boolean)
                })}
              </div>

              {/* Action buttons */}
              <div className="flex gap-2">
                <button onClick={() => setShowConfirmation(false)}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors flex items-center justify-center gap-1.5">
                  <Edit3 size={14} /> Edit
                </button>
                <button onClick={() => { setShowConfirmation(false); handleSave() }}
                  disabled={saving}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm bg-masters-green text-white hover:bg-masters-green/90 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60">
                  <Check size={14} /> {saving ? 'Saving...' : 'Submit Entry'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

const fmtLockTime = (v) => {
  if (!v) return null
  const d = new Date(v)
  if (isNaN(d)) return null
  return d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
}

export default function MyTeams() {
  const { user, profile } = useAuth()
  const { toast } = useFeedback()
  const [entries, setEntries] = useState([])
  const [allEntries, setAllEntries] = useState([])
  const [groups, setGroups] = useState([])
  const [golferScores, setGolferScores] = useState({})
  const [settings, setSettings] = useState({})
  const [syncMeta, setSyncMeta] = useState(null)
  const [editing, setEditing] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    const unsubEntries = onSnapshot(collection(db, 'entries'), snap => {
      const all = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      setAllEntries(all)
      setEntries(all.filter(d => d.userId === user.uid))
      setLoading(false)
    }, () => setLoading(false))
    const unsubGroups = onSnapshot(doc(db, 'settings', 'groups'), snap => {
      if (snap.exists()) setGroups(snap.data().groups || [])
    })
    const unsubScores = onSnapshot(collection(db, 'golferScores'), snap => {
      const s = {}
      snap.forEach(d => { s[d.id] = d.data() })
      setGolferScores(s)
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
    })
    const unsubSyncMeta = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    return () => { unsubEntries(); unsubGroups(); unsubScores(); unsubSettings(); unsubSyncMeta() }
  }, [user])

  const isLocked = settings.isLocked || settings.isActive
  const isActive = !!settings.isActive
  const countingCount = settings.countingPlayers || 6
  const mcPenaltyRule = settings.mcPenaltyRule || 'worstPlusOne'
  const totalRequired = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)

  // Build a flat golfer map from groups for display
  const allGolfers = groups.flatMap(g => g.golfers || [])

  // Build score lookup maps from golferScores (same source as all other tabs)
  const rawScoresArr = useMemo(() => Object.values(golferScores), [golferScores])
  const scoreMap = useMemo(() => buildScoreMap(rawScoresArr), [rawScoresArr])
  const espnIdMap = useMemo(() => buildEspnIdMap(rawScoresArr), [rawScoresArr])

  const worstRoundScores = useMemo(() =>
    computeWorstRoundScores(syncMeta, rawScoresArr),
  [syncMeta, rawScoresArr])

  const mcEffectiveScore = useCallback((s) =>
    mcEffGolf(s, worstRoundScores, mcPenaltyRule),
  [worstRoundScores, mcPenaltyRule])

  // Look up by espnId first (authoritative), fall back to name matching
  const findGolferScore = useCallback((name, espnId) =>
    findScoreByIdOrName(name, espnId, scoreMap, espnIdMap),
  [scoreMap, espnIdMap])

  // One ranking pass for everyone (complete rosters only), memoised on the data
  // it actually depends on — including live scores.
  const ranked = useMemo(() =>
    rankEntries(allEntries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule),
  [allEntries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule])

  const rankInfoById = useMemo(() => {
    const counts = {}
    ranked.forEach(e => { if (e.rank) counts[e.rank] = (counts[e.rank] || 0) + 1 })
    const map = {}
    ranked.forEach(e => { if (e.rank) map[e.id] = { rank: e.rank, isTie: counts[e.rank] > 1 } })
    return map
  }, [ranked])

  const payoutByRank = useMemo(() =>
    payoutsByRank(ranked, payoutBaseAmounts(settings.payoutSplits, computePrizePool(settings, allEntries), settings.payoutSplitType)),
  [ranked, settings, allEntries])

  const [deleteTarget, setDeleteTarget] = useState(null) // { id, entryName }

  const handleDelete = (entryId, entryName, hasPaid, paymentType) => {
    if (isLocked) return
    setDeleteTarget({ id: entryId, entryName, hasPaid, paymentType })
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteDoc(doc(db, 'entries', deleteTarget.id))
      toast('Team deleted', 'success')
    } catch (err) {
      console.error('Delete failed', err)
      toast("Couldn't delete that team. It may be locked.", 'error')
    }
    setDeleteTarget(null)
  }

  // Auto-open team 1 editor for new users
  useEffect(() => {
    if (!loading && entries.length === 0 && groups.length > 0 && editing === null) {
      setEditing(1)
    }
  }, [loading, entries.length, groups.length])

  if (loading) return <div className="flex items-center justify-center h-64" role="status" aria-label="Loading"><div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin motion-reduce:animate-none" /></div>

  if (editing !== null) {
    const entry = entries.find(e => e.entryNumber === editing)
    return (
      <div className="max-w-2xl mx-auto">
        <EntryEditor entry={entry} entryNumber={editing} userId={user.uid} groups={groups}
          onSaved={() => setEditing(null)} onCancel={() => setEditing(null)}
          isLocked={isLocked} profile={profile} />
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-3 flex items-center gap-2 flex-wrap">
        <h2 className="font-display text-2xl text-white">My Teams</h2>
        {allEntries.length > 0 && (() => {
          const paidEntries = entries.filter(e => e.hasPaid)
          const allPaid = paidEntries.length === entries.length && entries.length > 0
          const somePaid = paidEntries.length > 0 && !allPaid
          if (allPaid) return (
            <span className="flex items-center gap-1.5 bg-masters-green text-white text-xs font-bold px-2.5 py-1 rounded-full">
              ✓ Paid
            </span>
          )
          if (somePaid) return (
            <span className="bg-masters-gold/20 text-masters-gold text-xs font-bold px-2.5 py-1 rounded-full border border-masters-gold/40">
              {paidEntries.length}/{entries.length} Paid
            </span>
          )
          return <span className="bg-masters-gold/20 text-masters-gold text-xs font-bold px-2.5 py-1 rounded-full border border-masters-gold/40">Unpaid</span>
        })()}
        {isLocked && (
          <span className="flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold px-2.5 py-1 rounded-full">
            <Lock size={11} className="text-amber-500 flex-shrink-0" />
            Tournament in progress
          </span>
        )}
      </div>
      {(() => {
        const lockStr = !isLocked ? fmtLockTime(settings.lockTime) : null
        const fee = parseFloat(settings.entryFee) || 0
        const owes = entries.some(e => !e.hasPaid)
        if (isLocked || (!lockStr && !(fee > 0 && owes))) return null
        return (
          <div className="bg-white/10 border border-white/15 rounded-xl px-3 py-2.5 mb-3 text-sm text-white/85 space-y-1">
            {lockStr && (
              <p className="flex items-center gap-1.5"><Lock size={13} className="text-masters-gold flex-shrink-0" aria-hidden="true" />
                Picks lock <strong className="text-white">{lockStr}</strong></p>
            )}
            {fee > 0 && owes && (
              <p>Entry fee <strong className="text-white">${fee}</strong> per team
                {settings.paymentInstructions ? <> — {settings.paymentInstructions}</> : ' — see the pool admin to pay.'}</p>
            )}
          </div>
        )
      })()}
      <div className="flex flex-col gap-3">
        {[1, 2].map(num => {
          const entry = entries.find(e => e.entryNumber === num)
          if (entry) {
            const golferDetails = (entry.golferIds || []).map(id => {
              const golfer = allGolfers.find(g => g.id === id)
              const golferEspnId = golfer?.id ? golfer.id.split('_').slice(1).join('_') : null
              const espnScore = golfer ? findGolferScore(golfer.name, golferEspnId) : null
              const effectiveScore = mcEffectiveScore(espnScore)
              return {
                id, name: golfer?.name || id,
                headshot: golfer?.headshot || '',
                score: espnScore?.totalScore ?? 0,
                effectiveScore,
                thru: espnScore?.thru || '-',
                position: espnScore?.position || '-',
                isCut: espnScore?.isCut || false,
                isWD: espnScore?.isWD || false,
                rd1: espnScore?.rd1 ?? 0,
                rd2: espnScore?.rd2 ?? 0,
              }
            }).sort((a, b) => a.effectiveScore - b.effectiveScore)
            const countingScore = golferDetails.slice(0, countingCount).reduce((sum, g) => sum + g.effectiveScore, 0)
            const rankInfo = rankInfoById[entry.id]
            const rankNum = rankInfo?.rank ?? null
            const isTie = rankInfo?.isTie ?? false
            const rankLabel = rankNum ? (isTie ? `T${rankNum}` : ordinal(rankNum)) : null
            const payout = rankNum ? payoutByRank[rankNum] : null
            const isIncomplete = !isRosterComplete(entry.golferIds, groups)
            return (
              <div key={num} className={`scoreboard rounded-2xl shadow-sm px-3 pt-3 pb-2.5 border-2 ${isIncomplete && !isLocked ? 'border-red-400' : 'border-masters-light'}`}>
                {/* Incomplete roster warning */}
                {isIncomplete && !isLocked && (
                  <button onClick={() => setEditing(num)} className="w-full flex items-center gap-2 bg-red-700 rounded-xl px-3 py-2.5 mb-3 hover:bg-red-800 transition-colors">
                    <AlertCircle size={16} className="text-white flex-shrink-0" />
                    <div className="flex-1 min-w-0 text-left">
                      <p className="text-white font-bold text-sm leading-tight">Incomplete Roster — missing {totalRequired - (entry.golferIds || []).length} pick{totalRequired - (entry.golferIds || []).length !== 1 ? 's' : ''}</p>
                      <p className="text-white/60 text-xs leading-tight">click to Edit</p>
                    </div>
                  </button>
                )}
                {/* Header */}
                <div className="flex items-center justify-between mb-2">
                  {/* Left: name + lock */}
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <h3 className="font-display text-base text-masters-dark font-bold truncate min-w-0">{entry.entryName}</h3>
                    {isLocked && <Lock size={10} className="text-amber-500 flex-shrink-0" aria-label="Locked" />}
                    {!isIncomplete && !isLocked && (
                      <span className="flex items-center gap-0.5 text-masters-green text-xs font-semibold flex-shrink-0">
                        <CheckCircle size={11} aria-hidden="true" /> Entered
                      </span>
                    )}
                  </div>
                  {/* Right: edit/delete buttons OR rank/score when active */}
                  {!isLocked && !isActive && (
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <button onClick={() => setEditing(num)} aria-label={`Edit ${entry.entryName}`} className="flex items-center gap-1 px-3 py-2 rounded-lg border border-masters-green/40 text-masters-green text-xs font-semibold hover:bg-masters-green/5 transition-colors">
                        <Edit3 size={10} /> Edit
                      </button>
                      <button onClick={() => handleDelete(entry.id, entry.entryName, entry.hasPaid, entry.paymentType)} aria-label={`Delete ${entry.entryName}`} className="p-2 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 transition-colors">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                  {isActive && (
                    <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                      {rankLabel ? (
                        <div className="flex items-center gap-1">
                          <span className="bg-masters-green/10 text-masters-green text-xs font-bold px-2 py-0.5 rounded-full">{rankLabel}</span>
                          {payout && (
                            <span className="text-xs font-bold text-masters-gold">${payout.toLocaleString()}</span>
                          )}
                        </div>
                      ) : (
                        <span className="bg-gray-100 text-gray-500 text-xs font-bold px-2 py-0.5 rounded-full" title={isIncomplete ? 'Incomplete roster — not ranked' : undefined}>{isIncomplete ? 'INC' : '–'}</span>
                      )}
                      <p className={`text-2xl font-bold font-display ${scoreColor(countingScore)}`}>{fmtScore(countingScore)}</p>
                    </div>
                  )}
                </div>

                {/* Headshot grid — one slot per group, empty placeholder for missing picks */}
                <div className="grid grid-cols-4 gap-1 mb-2">
                  {groups.map((group, i) => {
                    const picksAllowed = group.picksPerGroup || 1
                    const pickedIds = (entry.golferIds || []).filter(id => group.golfers?.some(g => g.id === id))
                    const pickedGolfers = pickedIds.map(id => {
                      const golfer = allGolfers.find(g => g.id === id)
                      const golferEspnId = golfer?.id ? golfer.id.split('_').slice(1).join('_') : null
                      const espnScore = golfer ? findGolferScore(golfer.name, golferEspnId) : null
                      const effectiveScore = mcEffectiveScore(espnScore)
                      return {
                        id, name: golfer?.name || id,
                        headshot: golfer?.headshot || '',
                        score: espnScore?.totalScore ?? 0,
                        effectiveScore,
                        thru: espnScore?.thru || '-',
                        isCut: espnScore?.isCut || false,
                        isWD: espnScore?.isWD || false,
                      }
                    })

                    // Show picked golfers + empty slots for missing picks
                    const slots = [...pickedGolfers]
                    while (slots.length < picksAllowed) slots.push(null)

                    return slots.map((g, si) => {
                      if (!g) {
                        // Empty placeholder
                        return (
                          <div key={`${group.id}_empty_${si}`} className="flex flex-col items-center gap-0.5">
                            <div className="w-12 h-12 rounded-full border-2 border-dashed border-gray-300 bg-gray-100/50 flex items-center justify-center">
                              <span className="text-gray-400 text-lg">?</span>
                            </div>
                            <span className="text-xs text-red-500 font-semibold truncate w-full text-center leading-tight">
                              {group.name}
                            </span>
                          </div>
                        )
                      }
                      const scoreStr = g.isCut ? 'MC' : g.isWD ? 'WD' : fmtScore(g.score)
                      const scoreVal = g.isCut || g.isWD ? g.effectiveScore : g.score
                      const scoreClass = g.isCut || g.isWD ? 'text-gray-500' : scoreVal > 0 ? 'text-gray-800' : scoreColor(scoreVal)
                      const thruStr = g.isCut || g.isWD
                        ? (g.effectiveScore > 0 ? `+${g.effectiveScore}` : `${g.effectiveScore}`)
                        : g.thru === 'F' ? 'F'
                        : /^\d+$/.test(g.thru) ? `Thru ${g.thru}`
                        : g.thru && g.thru !== '-' ? g.thru : ''
                      return (
                        <div key={g.id} className={`flex flex-col items-center gap-0.5 ${isActive && i >= countingCount ? 'opacity-35' : ''}`}>
                          <Avatar name={g.name} src={g.headshot} ring={`border-2 ${i < countingCount ? 'border-masters-green/30' : 'border-gray-200'}`} />
                          <span className="text-xs text-gray-700 font-semibold truncate w-full text-center leading-tight">
                            {g.name.split(' ').length > 1 ? `${g.name[0]}. ${g.name.split(' ').pop()}` : g.name}
                          </span>
                          {isActive && <span className={`text-xs font-bold leading-none ${scoreClass}`}>{scoreStr}</span>}
                          {isActive && <span className="text-xs text-gray-500 leading-none">{thruStr}</span>}
                        </div>
                      )
                    })
                  })}
                </div>

              </div>
            )
          }
          return (
            <button key={num} onClick={() => groups.length > 0 && setEditing(num)} disabled={isLocked}
              className={`bg-white/5 rounded-2xl border-2 border-dashed border-white/20 p-6 text-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed group flex flex-col items-center justify-center ${groups.length > 0 ? 'hover:border-masters-gold hover:bg-white/10 cursor-pointer' : 'cursor-default'}`}>
              <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 transition-colors ${groups.length > 0 ? 'bg-masters-gold/20 group-hover:bg-masters-gold/30' : 'bg-white/10'}`}>
                <Plus size={20} className={groups.length > 0 ? 'text-masters-gold' : 'text-white/55'} />
              </div>
              <p className={`font-semibold ${groups.length > 0 ? 'text-white' : 'text-white/60'}`}>Create Team {num}</p>
              <p className="text-xs text-white/60 mt-1">
                {groups.length === 0 ? 'Groups not set up yet — check back soon' : `Pick from ${groups.length} groups`}
              </p>
            </button>
          )
        })}
      </div>

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setDeleteTarget(null)}>
          <div role="dialog" aria-modal="true" aria-label="Delete team" className="w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                  <Trash2 size={18} className="text-red-500" />
                </div>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Delete Team?</h3>
                  <p className="text-sm text-gray-500">{deleteTarget.entryName}</p>
                </div>
              </div>

              {deleteTarget.hasPaid && (
                <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 mb-3">
                  <AlertCircle size={16} className="text-amber-500 flex-shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-amber-700">This entry is marked as paid</p>
                    <p className="text-xs text-amber-600">Your payment of ${settings?.entryFee || '—'} is on record{deleteTarget.paymentType ? ` via ${deleteTarget.paymentType}` : ''}. Contact the admin for a refund if you delete this entry.</p>
                  </div>
                </div>
              )}

              <p className="text-sm text-gray-500 mb-4">This will permanently delete your roster and all picks. This cannot be undone.</p>
            </div>
            <div className="flex border-t border-gray-100">
              <button onClick={() => setDeleteTarget(null)}
                className="flex-1 py-3.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors border-r border-gray-100">
                Cancel
              </button>
              <button onClick={confirmDelete}
                className="flex-1 py-3.5 text-sm font-semibold text-red-600 hover:bg-red-50 transition-colors">
                Delete Team
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

