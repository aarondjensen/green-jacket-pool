import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { db, collection, onSnapshot, doc, setDoc, deleteDoc, serverTimestamp, scoreDisplay, scoreColor } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Plus, Edit3, Save, Trash2, Lock, X, Check, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react'

// Module-level — safe from TDZ issues
const myteamsNorm = (n) => (n||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/gi,'').toLowerCase().trim()

// Initials avatar for golfers without headshots
const InitialsAvatar = ({ name }) => {
  const parts = (name || '').trim().split(' ')
  const initials = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : (parts[0]?.[0] || '?')
  const colors = ['#1a5c38', '#2d6a4f', '#1b4332', '#40916c', '#52b788']
  const color = colors[(name?.charCodeAt(0) || 0) % colors.length]
  return (
    <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 font-bold text-white text-xs uppercase"
      style={{ backgroundColor: color }}>
      {initials.toUpperCase()}
    </div>
  )
}

function GolferGroup({ group, selected, onSelect, golferScores, isLocked }) {
  const picksAllowed = group.picksPerGroup || 1
  const selectedArr = Array.isArray(selected) ? selected : (selected ? [selected] : [])
  const groupComplete = selectedArr.length >= picksAllowed
  const [collapsed, setCollapsed] = useState(false)

  // Auto-collapse when complete, auto-expand when incomplete
  useEffect(() => {
    setCollapsed(groupComplete)
  }, [groupComplete])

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
    <div id={`group-${group.id}`} className={`rounded-2xl shadow-sm overflow-hidden border-2 transition-all duration-300 ${groupComplete ? 'border-masters-green bg-green-100' : 'border-gray-200 bg-white'}`} style={{scrollMarginTop: '200px'}}>
      {/* Header — tappable to toggle collapse. 3-col grid keeps group name always centered */}
      <button onClick={() => setCollapsed(c => !c)} className={`w-full grid px-3 py-2.5 transition-colors ${groupComplete ? 'bg-masters-green/20' : 'bg-gray-50'}`} style={{gridTemplateColumns: '1fr auto 1fr'}}>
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
              const gs = golferScores[golfer.id] || {}
              const isSelected = selectedArr.includes(golfer.id)
              const nameParts = golfer.name.split(' ')
              const lastName = nameParts.length > 1 ? `${nameParts[0][0]}. ${nameParts[nameParts.length-1]}` : golfer.name
              return (
                <button key={golfer.id} disabled={isLocked} onClick={() => handleSelect(golfer.id)}
                  className={`flex flex-col items-center gap-1 transition-all ${isLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
                  <div className="relative p-1">
                    {golfer.headshot
                      ? <img src={golfer.headshot} alt={golfer.name}
                          className="w-16 h-16 rounded-full object-cover shadow-sm transition-all"
                          style={{
                            border: isSelected ? '3px solid #1a5c38' : '2px solid #e5e7eb',
                            outline: isSelected ? '2px solid #1a5c38' : 'none',
                            outlineOffset: '2px'
                          }}
                          onError={e => { e.target.style.display = 'none' }} />
                      : <div className="w-16 h-16 rounded-full flex items-center justify-center font-bold text-white text-lg transition-all"
                          style={{
                            backgroundColor: ['#1a5c38','#2d6a4f','#1b4332','#40916c','#52b788'][(golfer.name?.charCodeAt(0)||0)%5],
                            border: isSelected ? '3px solid #1a5c38' : '2px solid #e5e7eb',
                            outline: isSelected ? '2px solid #1a5c38' : 'none',
                            outlineOffset: '2px'
                          }}>
                          {golfer.name.split(' ').map(p=>p[0]).join('').slice(0,2).toUpperCase()}
                        </div>
                    }
                    {isSelected && (
                      <div className="absolute bottom-0 right-0 w-5 h-5 bg-masters-green rounded-full flex items-center justify-center shadow">
                        <Check size={11} className="text-white" strokeWidth={3} />
                      </div>
                    )}
                  </div>
                  <span className={`text-sm font-semibold text-center leading-tight max-w-20 truncate ${isSelected ? 'text-masters-green' : 'text-gray-600'}`}>
                    {lastName}
                  </span>
                  {gs.totalScore !== undefined && (
                    <span className={`text-xs font-bold leading-none ${gs.isCut ? 'text-gray-400' : scoreColor(gs.totalScore)}`}>
                      {gs.isCut ? 'CUT' : scoreDisplay(gs.totalScore)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function EntryEditor({ entry, entryNumber, userId, groups, onSaved, onCancel, golferScores, isLocked, countingCount, profile }) {
  const defaultName = () => {
    if (entry?.entryName) return entry.entryName
    const first = profile?.firstName?.[0] || ''
    const last = profile?.lastName || ''
    const base = first && last ? `${first}. ${last}` : `My Team`
    return entryNumber === 2 ? `${base} 2` : base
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
  const [toast, setToast] = useState('')
  // For new entries with no picks yet, show team name prompt first
  const isNewEntry = !entry?.golferIds?.length
  const [namingStep, setNamingStep] = useState(isNewEntry)

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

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
    } catch (e) { console.error('Auto-save failed', e) }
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
      setError(err.message)
    }
    setSaving(false)
  }

  // On mount, scroll to top so Group 1 header is always visible below sticky nav
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])

  // One golfer per group slot (first pick per group), indexed by group position
  const selectedByGroup = groups.map(g => {
    const sel = picks[g.id]
    const ids = Array.isArray(sel) ? sel : sel ? [sel] : []
    const firstId = ids[0]
    return firstId ? g.golfers?.find(gl => gl.id === firstId) || null : null
  })

  // ── Team name prompt screen (new entries only) ────────────────────────────
  if (namingStep) {
    return (
      <div className="max-w-sm mx-auto pt-12 px-4">
        <div className="text-center mb-8">
          <h2 className="font-display text-2xl text-white mb-1">Name Your Team</h2>
          <p className="text-white/40 text-sm">You can change this later</p>
        </div>
        <div className="bg-white rounded-2xl p-6 shadow-lg">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && name.trim()) setNamingStep(false) }}
            autoFocus
            maxLength={40}
            placeholder="e.g. A. Jensen"
            className="w-full text-xl font-bold text-masters-dark text-center border-b-2 border-gray-200 focus:border-masters-green focus:outline-none py-2 mb-6 transition-colors"
          />
          <button
            onClick={() => {
              if (name.trim()) {
                setNamingStep(false)
                autoSave(picks, name.trim())
              }
            }}
            disabled={!name.trim()}
            className="w-full py-3 rounded-xl bg-masters-green text-white font-bold text-sm disabled:opacity-40 transition-colors hover:bg-masters-dark">
            Continue to Picks →
          </button>
          <button onClick={onCancel} className="w-full mt-2 py-2 text-sm text-gray-400 hover:text-gray-600 transition-colors">
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative">
      {/* Sticky team header */}
      <div id="team-sticky-header" className="sticky top-16 z-30 bg-masters-dark/95 backdrop-blur-md border-b border-white/10 -mx-4 px-4 py-3 mb-4">
        {/* Row 1: name | CENTERED save | counter */}
        <div className="grid grid-cols-3 items-center gap-1 mb-2">
          <button
            onClick={() => !isLocked && setNamingStep(true)}
            className="text-left truncate min-w-0">
            <span className="text-white font-display text-base font-bold truncate block">
              {name || 'Team name…'}
            </span>
            {!isLocked && <span className="text-white/30 text-xs">tap to edit</span>}
          </button>
          {!isLocked ? (
            <button onClick={handleSave} disabled={!complete || saving}
              className={`py-1.5 rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-1 w-full
                ${complete ? 'bg-masters-gold text-masters-dark hover:bg-masters-gold/80' : 'bg-white/10 text-white/30 cursor-not-allowed'}`}>
              {saving ? 'Saving…' : <><Save size={13} /> Confirm & Save</>}
            </button>
          ) : <div />}
          <div className="flex justify-end">
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${complete ? 'bg-masters-green/20 text-masters-gold' : 'bg-orange-500/20 text-orange-300'}`}>
              {totalPicked}/{totalRequired}
            </span>
          </div>
        </div>
        {/* Row 2: one slot per group, click empty to scroll to that group */}
        <div className="grid pb-0.5" style={{gridTemplateColumns: `repeat(${groups.length}, 1fr)`}}>
          {groups.map((groupForSlot, i) => {
            const golfer = selectedByGroup[i]
            return golfer ? (
              <div key={golfer.id} className="flex flex-col items-center gap-0.5">
                {golfer.headshot
                  ? <img src={golfer.headshot} alt={golfer.name}
                      className="w-8 h-8 rounded-full object-cover border-2 border-masters-gold/60 mx-auto"
                      onError={e => e.target.style.display='none'} />
                  : <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold border-2 border-masters-gold/60 mx-auto"
                      style={{backgroundColor: ['#1a5c38','#2d6a4f','#1b4332','#40916c'][(golfer.name?.charCodeAt(0)||0)%4]}}>
                      {golfer.name.split(' ').map(p=>p[0]).join('').slice(0,2).toUpperCase()}
                    </div>
                }
                <span className="text-white/70 leading-none text-center truncate w-full" style={{fontSize:'9px'}}>{golfer.name.split(' ').length > 1 ? `${golfer.name[0]}. ${golfer.name.split(' ').slice(-1)[0]}` : golfer.name}</span>
              </div>
            ) : (
              <button key={i} onClick={() => {
                if (groupForSlot) {
                  const el = document.getElementById(`group-${groupForSlot.id}`)
                  const sticky = document.getElementById('team-sticky-header')
                  if (el) {
                    const offset = (sticky?.getBoundingClientRect().height || 160) + 12
                    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: 'smooth' })
                  }
                }
              }} className="flex flex-col items-center gap-0.5">
                <div className="w-8 h-8 rounded-full border-2 border-dashed border-white/20 mx-auto hover:border-masters-gold/50 transition-colors" />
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
        <div className="text-center py-12 bg-white rounded-2xl border border-masters-light">
          <p className="text-gray-400 font-medium">Groups not set up yet</p>
          <p className="text-xs text-gray-400 mt-1">The admin needs to create groups before you can pick</p>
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
                  const g = groups.find(x => x.id === gId)
                  const golferName = Array.isArray(val)
                    ? g?.golfers?.find(gl => gl.id === val[val.length-1])?.name
                    : g?.golfers?.find(gl => gl.id === val)?.name
                  autoSave(newPicks)
                }}
                golferScores={golferScores} isLocked={isLocked} />
            )
          })}
        </div>
      )}
      {error && <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-3"><AlertCircle size={16} className="text-red-500" /><p className="text-sm text-red-600">{error}</p></div>}

    </div>
  )
}

export default function MyTeams() {
  const { user, profile } = useAuth()
  const [entries, setEntries] = useState([])
  const [allEntries, setAllEntries] = useState([])
  const [groups, setGroups] = useState([])
  const [golferScores, setGolferScores] = useState({})
  const [settings, setSettings] = useState({})
  const [syncMeta, setSyncMeta] = useState(null)
  const [editing, setEditing] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [touchStart, setTouchStart] = useState(null)

  useEffect(() => {
    if (!user) return
    const unsubEntries = onSnapshot(collection(db, 'entries'), snap => {
      const all = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      setAllEntries(all)
      setEntries(all.filter(d => d.userId === user.uid))
      setLoading(false)
    })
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
  const totalRequired = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)

  // Build a flat golfer map from groups for display
  const allGolfers = groups.flatMap(g => g.golfers || [])

  const worstRoundScores = useMemo(() => {
    const fromMeta = {
      rd1: syncMeta?.worstRd1 ?? null,
      rd2: syncMeta?.worstRd2 ?? null,
      rd3: syncMeta?.worstRd3 ?? null,
      rd4: syncMeta?.worstRd4 ?? null,
    }
    const active = Object.values(golferScores).filter(s => !s.isWD && !s.isCut)
    const liveWorst = (rdKey, laterRdKey) => {
      const played = active.filter(s =>
        s[rdKey] !== 0 || (laterRdKey && s[laterRdKey] !== undefined && s[laterRdKey] !== 0)
      )
      if (played.length === 0) return null
      return Math.max(...played.map(s => s[rdKey]))
    }
    return {
      rd1: fromMeta.rd1 !== null ? fromMeta.rd1 : liveWorst('rd1', 'rd2'),
      rd2: fromMeta.rd2 !== null ? fromMeta.rd2 : liveWorst('rd2', 'rd3'),
      rd3: fromMeta.rd3 !== null ? fromMeta.rd3 : liveWorst('rd3', 'rd4'),
      rd4: fromMeta.rd4 !== null ? fromMeta.rd4 : liveWorst('rd4', null),
    }
  }, [syncMeta, golferScores])

  const mcEffectiveScore = useCallback((s) => {
    if (!s) return 0
    if (!s.isCut && !s.isWD) return s.totalScore ?? 0
    let score = s.totalScore ?? 0
    if (worstRoundScores.rd3 !== null) score += worstRoundScores.rd3 + 1
    if (worstRoundScores.rd4 !== null) score += worstRoundScores.rd4 + 1
    return score
  }, [worstRoundScores])

  const ordinal = (n) => {
    const s = ['th','st','nd','rd']
    const v = n % 100
    return n + (s[(v-20)%10] || s[v] || s[0])
  }

  const { scoreByName, scoreByEspnId } = useMemo(() => {
    const byName = {}
    const byEspnId = {}
    Object.values(golferScores).forEach(s => {
      if (s.normalizedFullName) byName[s.normalizedFullName] = s
      if (s.normalizedLastName) byName[s.normalizedLastName] = s
      if (s.espnId) byEspnId[String(s.espnId)] = s
    })
    return { scoreByName: byName, scoreByEspnId: byEspnId }
  }, [golferScores])

  // Look up by espnId first (authoritative), fall back to name matching
  const findGolferScore = (name, espnId) => {
    // espnId is the suffix of the golfer.id field (groupId_espnId)
    if (espnId) {
      const byId = scoreByEspnId[String(espnId)]
      if (byId) return byId
    }
    const n = myteamsNorm(name)
    if (scoreByName[n]) return scoreByName[n]
    const last = n.split(' ').pop()
    if (scoreByName[last]) return scoreByName[last]
    // Only do partial matching on full name, not just last name (too ambiguous)
    for (const [key, val] of Object.entries(scoreByName)) {
      if (key === n || key.includes(n)) return val
    }
    return null
  }

  // Compute rank for a given entry across all entries
  const getEntryRank = (entryId) => {
    try {
    if (!entryId || !allEntries.length || !groups.length) return null
    const sm = scoreByName

    const findScore = (name, espnId) => {
      if (espnId) {
        const byId = scoreByEspnId[String(espnId)]
        if (byId) return byId
      }
      const n = myteamsNorm(name)
      if (sm[n]) return sm[n]
      const last = n.split(' ').pop()
      if (sm[last]) return sm[last]
      for (const [key, val] of Object.entries(sm)) {
        if (key === n || key.includes(n)) return val
      }
      return null
    }

    const computeScore = (golferIds) => {
      const allG = groups.flatMap(g => g.golfers || [])
      const players = (golferIds || []).map(id => {
        const g = allG.find(x => x.id === id)
        if (!g) return { effectiveScore: 0 }
        const gEspnId = g.id ? g.id.split('_').slice(1).join('_') : null
        const s = findScore(g.name, gEspnId)
        return { effectiveScore: mcEffectiveScore(s), isCut: s?.isCut || false, isWD: s?.isWD || false }
      }).sort((a, b) => a.effectiveScore - b.effectiveScore)
      return players.slice(0, countingCount).reduce((sum, p) => sum + p.effectiveScore, 0)
    }

    const scored = allEntries.map(e => ({ id: e.id, score: computeScore(e.golferIds) }))
      .sort((a, b) => a.score - b.score)

    let rank = 1
    const ranked = scored.map((e, i) => {
      if (i > 0 && e.score !== scored[i-1].score) rank = i + 1
      return { ...e, rank }
    })

    const found = ranked.find(e => e.id === entryId)
    if (!found) return null
    const tieCount = ranked.filter(e => e.rank === found.rank).length
    return { rank: found.rank, isTie: tieCount > 1 }
    } catch (e) { return null }
  }

  // Payout computation — after getEntryRank so it can call it safely
  const payoutByRank = useMemo(() => {
    const splits = settings.payoutSplits
    const entryFee = parseFloat(settings.entryFee) || 0
    const totalEntries = allEntries.length
    const prizePool = entryFee * totalEntries
    if (!splits?.length || prizePool === 0) return {}
    const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)
    if (splitSum === 0) return {}
    const baseAmounts = {}
    splits.forEach((pct, i) => { baseAmounts[i + 1] = ((parseFloat(pct) || 0) / splitSum) * prizePool })
    const rankGroups = {}
    allEntries.forEach(e => {
      const r = getEntryRank(e.id)
      if (!r) return
      const rn = r.rank
      if (!rankGroups[rn]) rankGroups[rn] = 0
      rankGroups[rn]++
    })
    const map = {}
    Object.entries(rankGroups).forEach(([rank, tieCount]) => {
      const r = parseInt(rank)
      if (tieCount === 1) { if (baseAmounts[r]) map[r] = Math.round(baseAmounts[r]) }
      else {
        let combined = 0
        for (let i = 0; i < tieCount; i++) combined += baseAmounts[r + i] || 0
        if (combined > 0) map[r] = Math.round(combined / tieCount)
      }
    })
    return map
  }, [settings, allEntries])

  const handleDelete = async (entryId) => {
    if (isLocked) return
    if (!confirm('Delete this team?')) return
    await deleteDoc(doc(db, 'entries', entryId))
  }

  const handleTouchStart = (e) => setTouchStart(e.touches[0].clientY)
  const handleTouchEnd = async (e) => {
    if (!touchStart) return
    const diff = e.changedTouches[0].clientY - touchStart
    if (diff > 80) {
      setRefreshing(true)
      await new Promise(r => setTimeout(r, 800))
      setRefreshing(false)
    }
    setTouchStart(null)
  }

  // Auto-open team 1 editor for new users
  useEffect(() => {
    if (!loading && entries.length === 0 && groups.length > 0 && editing === null) {
      setEditing(1)
    }
  }, [loading, entries.length, groups.length])

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>

  if (editing !== null) {
    const entry = entries.find(e => e.entryNumber === editing)
    return (
      <div className="max-w-2xl mx-auto">
        <EntryEditor entry={entry} entryNumber={editing} userId={user.uid} groups={groups}
          onSaved={() => setEditing(null)} onCancel={() => setEditing(null)}
          golferScores={golferScores} isLocked={isLocked} countingCount={countingCount} profile={profile} />
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      {refreshing && (
        <div className="flex justify-center py-3">
          <div className="w-5 h-5 border-2 border-masters-gold border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      <div className="mb-3 flex items-center gap-2 flex-wrap">
        <h2 className="font-display text-2xl text-white">My Teams</h2>
        {allEntries.length > 0 && (profile?.hasPaid
          ? <span className="bg-masters-green text-white text-xs font-bold px-2.5 py-1 rounded-full">✓ Paid</span>
          : <span className="bg-masters-gold/20 text-masters-gold text-xs font-bold px-2.5 py-1 rounded-full border border-masters-gold/40">Unpaid</span>)}
        {isLocked && (
          <span className="flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold px-2.5 py-1 rounded-full">
            <Lock size={11} className="text-amber-500 flex-shrink-0" />
            Tournament in progress
          </span>
        )}
      </div>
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
            const rankInfo = getEntryRank(entry.id)
            const rankNum = rankInfo?.rank ?? null
            const isTie = rankInfo?.isTie ?? false
            const rankLabel = rankNum ? (isTie ? `T${rankNum}` : ordinal(rankNum)) : null
            const payout = rankNum ? payoutByRank[rankNum] : null
            const isIncomplete = (entry.golferIds || []).length < totalRequired
            return (
              <div key={num} className={`bg-white rounded-2xl shadow-sm px-3 pt-3 pb-2.5 border-2 ${isIncomplete && !isLocked ? 'border-red-400' : 'border-masters-light'}`}>
                {/* Incomplete roster warning */}
                {isIncomplete && !isLocked && (
                  <div className="flex items-center gap-2 bg-red-500 rounded-xl px-3 py-2.5 mb-3">
                    <AlertCircle size={16} className="text-white flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-sm leading-tight">Incomplete Roster</p>
                      <p className="text-white/80 text-xs leading-tight">{(entry.golferIds || []).length} of {totalRequired} picks made — tap Edit to finish</p>
                    </div>
                    <button onClick={() => setEditing(num)}
                      className="bg-white text-red-500 font-bold text-xs px-3 py-1.5 rounded-lg flex-shrink-0">
                      Edit
                    </button>
                  </div>
                )}
                {/* Header */}
                <div className="flex items-center justify-between mb-2">
                  {/* Left: name + lock */}
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <h3 className="font-display text-sm text-masters-dark font-bold truncate min-w-0">{entry.entryName}</h3>
                    {isLocked && <Lock size={10} className="text-amber-500 flex-shrink-0" />}
                  </div>
                  {/* Right: rank (+ payout) + score — only shown once tournament is active */}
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
                        <span className="bg-gray-100 text-gray-400 text-xs font-bold px-2 py-0.5 rounded-full">–</span>
                      )}
                      <p className={`text-2xl font-bold font-display ${scoreColor(countingScore)}`}>{scoreDisplay(countingScore)}</p>
                    </div>
                  )}
                </div>

                {/* Headshot grid — compact */}
                <div className="grid grid-cols-4 gap-1 mb-2">
                  {golferDetails.map((g, i) => {
                    const scoreStr = g.isCut
                      ? `MC`
                      : g.isWD
                      ? `WD`
                      : scoreDisplay(g.score)
                    const scoreVal = g.isCut || g.isWD ? g.effectiveScore : g.score
                    const scoreClass = g.isCut || g.isWD
                      ? 'text-gray-400'
                      : scoreVal > 0
                      ? 'text-gray-800'
                      : scoreColor(scoreVal)
                    const thruStr = g.isCut || g.isWD
                      ? (g.effectiveScore > 0 ? `+${g.effectiveScore}` : `${g.effectiveScore}`)
                      : g.thru === 'F' ? 'F'
                      : /^\d+$/.test(g.thru) ? `Thru ${g.thru}`
                      : g.thru && g.thru !== '-' ? g.thru
                      : ''
                    return (
                    <div key={g.id} className={`flex flex-col items-center gap-0.5 ${isActive && i >= countingCount ? 'opacity-35' : ''}`}>
                      {g.headshot
                        ? <img src={g.headshot} alt={g.name}
                            className={`w-12 h-12 rounded-full object-cover border-2 ${i < countingCount ? 'border-masters-green/30' : 'border-gray-200'}`}
                            onError={e => e.target.style.display='none'} />
                        : <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold text-white text-xs border-2 ${i < countingCount ? 'border-masters-green/30' : 'border-gray-200'}`}
                            style={{backgroundColor: ['#1a5c38','#2d6a4f','#1b4332','#40916c'][(g.name?.charCodeAt(0)||0)%4]}}>
                            {g.name.split(' ').map(p=>p[0]).join('').slice(0,2).toUpperCase()}
                          </div>
                      }
                      <span className="text-xs text-gray-700 font-semibold truncate w-full text-center leading-tight">
                        {g.name.split(' ').length > 1 ? `${g.name[0]}. ${g.name.split(' ').pop()}` : g.name}
                      </span>
                      {isActive && <span className={`text-xs font-bold leading-none ${scoreClass}`}>{scoreStr}</span>}
                      {isActive && <span className="text-xs text-gray-400 leading-none">{thruStr}</span>}
                    </div>
                    )
                  })}
                </div>

                {/* Actions */}
                {!isLocked && (
                  <div className="flex gap-1.5">
                    <button onClick={() => setEditing(num)} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border border-masters-green text-masters-green font-semibold text-xs hover:bg-masters-green/5 transition-colors">
                      <Edit3 size={12} /> Edit
                    </button>
                    <button onClick={() => handleDelete(entry.id)} className="p-2 rounded-xl border border-red-200 text-red-400 hover:bg-red-50 transition-colors">
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            )
          }
          return (
            <button key={num} onClick={() => groups.length > 0 && setEditing(num)} disabled={isLocked}
              className={`bg-white/5 rounded-2xl border-2 border-dashed border-white/20 p-6 text-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed group flex flex-col items-center justify-center ${groups.length > 0 ? 'hover:border-masters-gold hover:bg-white/10 cursor-pointer' : 'cursor-default'}`}>
              <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 transition-colors ${groups.length > 0 ? 'bg-masters-gold/20 group-hover:bg-masters-gold/30' : 'bg-white/10'}`}>
                <Plus size={20} className={groups.length > 0 ? 'text-masters-gold' : 'text-white/30'} />
              </div>
              <p className={`font-semibold ${groups.length > 0 ? 'text-white' : 'text-white/40'}`}>Create Team {num}</p>
              <p className="text-xs text-white/40 mt-1">
                {groups.length === 0 ? 'Groups not set up yet — check back soon' : `Pick from ${groups.length} groups`}
              </p>
            </button>
          )
        })}
      </div>

    </div>
  )
}