import { useState, useEffect } from 'react'
import { db, collection, doc, onSnapshot, updateDoc, setDoc, deleteDoc, serverTimestamp, getDocs, writeBatch } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Save, CheckCircle, Search, Edit2, X, AlertTriangle, RefreshCw, Clock, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react'

// Initials avatar for players without headshots
const InitialsAvatar = ({ name, size = 'sm' }) => {
  const parts = (name || '').trim().split(' ')
  const initials = parts.length >= 2
    ? `${parts[0][0]}${parts[parts.length-1][0]}`
    : (parts[0]?.[0] || '?')
  const colors = ['#1a5c38','#2d6a4f','#1b4332','#40916c','#52b788']
  const color = colors[(name?.charCodeAt(0) || 0) % colors.length]
  const sz = size === 'sm' ? 'w-10 h-10 text-xs' : 'w-7 h-7 text-xs'
  return (
    <div className={`${sz} rounded-full flex items-center justify-center flex-shrink-0 font-bold text-white uppercase border-2 border-white shadow-sm`}
      style={{ backgroundColor: color }}>
      {initials.toUpperCase()}
    </div>
  )
}

const tabs = ['Groups', 'Setup', 'Payments', 'Rosters']


// ─── GROUPS TAB ───────────────────────────────────────────────────────────────
function GroupsTab() {
  const [tournamentEventId, setTournamentEventId] = useState('')
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setTournamentEventId(snap.data().espnEventId || '')
    })
    return unsub
  }, [])
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [saved, setSaved] = useState(false)
  const [expandedGroup, setExpandedGroup] = useState(null)
  const [editingNames, setEditingNames] = useState({})
  const [editingGroupGolfers, setEditingGroupGolfers] = useState(null)
  const [showGroupSearch, setShowGroupSearch] = useState(null)

  // espnPlayers = full Firestore player cache (headshots/IDs from all past events)
  // field = players specifically in the current tournament field (fetched or pasted)
  const [espnPlayers, setEspnPlayers] = useState([])
  const [field, setField] = useState([])
  const [espnLoading, setEspnLoading] = useState(false)
  const [espnError, setEspnError] = useState('')
  const [fieldSearch, setFieldSearch] = useState({})
  const [fieldSaveStatus, setFieldSaveStatus] = useState('') // '', 'saving', 'saved'

  // Load groups
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'groups'), (snap) => {
      if (snap.exists()) setGroups(snap.data().groups || [])
      else setGroups([])
      setLoading(false)
    })
    return unsub
  }, [])

  // Players with known ESPN IDs that may not appear in recent tournament fields
  const MANUAL_PLAYERS = [
    { name: 'Tom McKibbin', espnId: '4348444', headshot: 'https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/4348444.png&w=96&h=70&cb=1' },
    { name: 'Casey Jarvis', espnId: '4610056', headshot: 'https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/4610056.png&w=96&h=70&cb=1' },
    { name: 'Naoyuki Kataoka', espnId: '4837226', headshot: '' },
    { name: 'Michael Brennan', espnId: '4921329', headshot: '' },
    { name: 'Carlos Ortiz', espnId: '5532', headshot: 'https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/5532.png&w=96&h=70&cb=1' },
  ]

  // Load cached player database from Firestore on mount
  useEffect(() => {
    const loadCachedPlayers = async () => {
      try {
        const snap = await getDocs(collection(db, 'players'))
        const players = snap.empty ? [] : snap.docs
          .map(d => ({ name: d.data().name, espnId: d.data().espnId, headshot: d.data().headshot || '' }))
          .filter(p => p.name)

        // Merge in manual players not already cached
        const existingIds = new Set(players.map(p => p.espnId))
        const toAdd = MANUAL_PLAYERS.filter(p => !existingIds.has(p.espnId))
        if (toAdd.length > 0) {
          players.push(...toAdd)
          // Persist manual players to Firestore
          const batch = writeBatch(db)
          toAdd.forEach(p => {
            batch.set(doc(db, 'players', p.espnId), { name: p.name, espnId: p.espnId, headshot: p.headshot, updatedAt: serverTimestamp() }, { merge: true })
          })
          await batch.commit()
        }

        if (players.length > 0) {
          setEspnPlayers(players.sort((a, b) => a.name.localeCompare(b.name)))
        }
      } catch (e) { /* no cache yet */ }
    }
    loadCachedPlayers()
  }, [])

  const [pasteText, setPasteText] = useState('')
  const [showPaste, setShowPaste] = useState(false)

  // Save players to Firestore players collection for persistent headshot cache
  const savePlayersToDb = async (players) => {
    setFieldSaveStatus('saving')
    try {
      const batch = writeBatch(db)
      players.forEach(p => {
        if (!p.espnId || p.espnId.startsWith('manual_')) return
        const ref = doc(db, 'players', p.espnId)
        batch.set(ref, {
          name: p.name,
          espnId: p.espnId,
          headshot: p.headshot || '',
          updatedAt: serverTimestamp(),
        }, { merge: true })
      })
      await batch.commit()
      setFieldSaveStatus('saved')
      setTimeout(() => setFieldSaveStatus(''), 3000)
    } catch (e) {
      setFieldSaveStatus('')
    }
  }

  const fetchField = async (eventId) => {
    setEspnLoading(true)
    setEspnError('')
    try {
      const resp = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`,
        { headers: { Accept: 'application/json' } }
      )
      if (!resp.ok) throw new Error(`ESPN ${resp.status}`)
      const data = await resp.json()
      const competitors = data?.events?.[0]?.competitions?.[0]?.competitors || []
      if (competitors.length === 0) {
        setEspnError('No players in this event yet — the field may not be posted. Try a different event ID or paste manually.')
        setEspnLoading(false)
        return
      }
      const players = competitors
        .map(p => ({
          name: p.athlete?.displayName || '',
          espnId: p.athlete?.id || '',
          headshot: p.athlete?.headshot?.href ||
            `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${p.athlete?.id}.png&w=96&h=70&cb=1`,
        }))
        .filter(p => p.name)
        .sort((a, b) => a.name.localeCompare(b.name))
      setField(players)
      // Also merge into espnPlayers cache for headshot lookups
      setEspnPlayers(prev => {
        const existing = new Map(prev.map(p => [p.name, p]))
        players.forEach(p => existing.set(p.name, p))
        return [...existing.values()].sort((a, b) => a.name.localeCompare(b.name))
      })
      // Persist to players collection — headshots cached forever
      await savePlayersToDb(players)
    } catch (err) {
      setEspnError('Could not load from ESPN. Check the event ID or paste manually.')
    }
    setEspnLoading(false)
  }

  const parseAndLoadPasted = async () => {
    if (!pasteText.trim()) return
    const lines = pasteText
      .split(/[\n,\t]/)
      .map(l => l
        .replace(/^\d+[\.\)]\s*/, '')
        .replace(/\(a\)/gi, '')
        .replace(/\*/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      )
      .filter(l => l.length > 3 && l.includes(' '))
      .filter(l => !/^(player|name|pos|rank|score|course|par|purse|field)/i.test(l))
    const unique = [...new Set(lines)]
    // Merge with existing cached players to pick up headshots
    const merged = unique.map((name, i) => {
      const cached = espnPlayers.find(p => p.name.toLowerCase() === name.toLowerCase())
      return cached || { name, espnId: `manual_${i}`, headshot: '' }
    })
    setField(merged)
    setPasteText('')
    setShowPaste(false)
    setEspnError(merged.some(p => !p.headshot) ? 'Use "Fetch Headshots" below to load photos' : '')
  }

  const persist = async (updatedGroups) => {
    await setDoc(doc(db, 'settings', 'groups'), { groups: updatedGroups, updatedAt: serverTimestamp() })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const addGroup = () => {
    const newGroup = { id: `g${Date.now()}`, name: `Group ${groups.length + 1}`, picksPerGroup: 1, golfers: [] }
    const updated = [...groups, newGroup]
    setGroups(updated)
    setExpandedGroup(newGroup.id)
    persist(updated)
  }

  const deleteGroup = (groupId) => {
    if (!confirm('Delete this group and all its golfers?')) return
    const updated = groups.filter(g => g.id !== groupId)
    setGroups(updated)
    persist(updated)
  }

  const saveGroupField = (groupId, field, value) => {
    const updated = groups.map(g => g.id === groupId ? { ...g, [field]: value } : g)
    setGroups(updated)
    persist(updated)
  }

  const addGolferFromField = (groupId, player) => {
    // Check not already in any group
    const alreadyAssigned = groups.some(g => g.golfers?.some(gl => gl.name === player.name))
    if (alreadyAssigned) return
    const updated = groups.map(g => {
      if (g.id !== groupId) return g
      return { ...g, golfers: [...(g.golfers || []), { id: `${groupId}_${player.espnId || Date.now()}`, name: player.name, headshot: player.headshot || '' }] }
    })
    setGroups(updated)
    persist(updated)
    // Clear search so it's ready for the next golfer
    setFieldSearch(prev => ({ ...prev, [groupId]: '' }))
  }

  const addGolferManual = (groupId, name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const updated = groups.map(g => {
      if (g.id !== groupId) return g
      return { ...g, golfers: [...(g.golfers || []), { id: `${groupId}_${Date.now()}`, name: trimmed }] }
    })
    setGroups(updated)
    persist(updated)
  }

  const removeGolfer = (groupId, golferId) => {
    const updated = groups.map(g => {
      if (g.id !== groupId) return g
      return { ...g, golfers: g.golfers.filter(gl => gl.id !== golferId) }
    })
    setGroups(updated)
    persist(updated)
  }

  // All assigned golfer names across all groups
  const assignedNames = new Set(groups.flatMap(g => (g.golfers || []).map(gl => gl.name)))

  const totalGolfers = groups.reduce((sum, g) => sum + (g.golfers?.length || 0), 0)
  const totalPicks = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)
  const unassigned = field.filter(p => !assignedNames.has(p.name))

  if (loading) return <div className="flex items-center justify-center h-32"><div className="w-8 h-8 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>

  return (
    <div>
      {saved && (
        <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-2.5 mb-4">
          <CheckCircle size={15} className="text-green-500" />
          <p className="text-sm text-green-700 font-medium">Saved</p>
        </div>
      )}

      {/* Groups — single column stack */}
      <div className="flex flex-col gap-3 mb-4">
        {groups.length === 0 && (
          <div className="text-center py-12 bg-white rounded-2xl border border-masters-light">
            <p className="text-gray-400 font-medium mb-1">No groups yet</p>
            <p className="text-xs text-gray-400">Add a group to get started</p>
          </div>
        )}

        {groups.map((group, idx) => {
          const isExpanded = expandedGroup === group.id
          const search = fieldSearch[group.id] || ''
          const filteredField = field.filter(p =>
            !assignedNames.has(p.name) &&
            p.name.toLowerCase().includes(search.toLowerCase())
          )

          return (
            <div key={group.id} className={"bg-white rounded-2xl border border-masters-light shadow-sm overflow-hidden"}>
              {/* Group header */}
              <div className="flex items-center gap-1.5 p-2.5 bg-masters-green/5 border-b border-masters-light">
                <input
                  type="text"
                  value={editingNames[group.id] ?? group.name}
                  onChange={e => setEditingNames(prev => ({ ...prev, [group.id]: e.target.value }))}
                  onBlur={() => {
                    if (editingNames[group.id] !== undefined) {
                      saveGroupField(group.id, 'name', editingNames[group.id])
                      setEditingNames(prev => { const n = {...prev}; delete n[group.id]; return n })
                    }
                  }}
                  onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                  className="flex-1 text-xs font-bold text-masters-dark bg-transparent focus:outline-none focus:bg-white focus:px-1.5 focus:rounded-lg transition-all min-w-0"
                  placeholder="Group name..."
                />
                {editingGroupGolfers === group.id && (
                  <select value={group.picksPerGroup || 1}
                    onChange={e => saveGroupField(group.id, 'picksPerGroup', parseInt(e.target.value))}
                    className="text-xs font-bold text-masters-green bg-masters-green/10 rounded-lg px-1.5 py-1 focus:outline-none cursor-pointer flex-shrink-0">
                    {[1,2,3].map(n => <option key={n} value={n}>P{n}</option>)}
                  </select>
                )}
                <button onClick={() => {
                    const entering = editingGroupGolfers !== group.id
                    setEditingGroupGolfers(entering ? group.id : null)
                    if (entering) setExpandedGroup(group.id)
                    else { setExpandedGroup(null); setShowGroupSearch(null) }
                  }}
                  className={`text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors flex-shrink-0 ${editingGroupGolfers === group.id ? 'bg-masters-green text-white' : 'bg-gray-100 text-gray-500 hover:bg-masters-green/10 hover:text-masters-green'}`}>
                  {editingGroupGolfers === group.id ? 'Done' : 'Edit'}
                </button>
                <button onClick={() => setExpandedGroup(isExpanded ? null : group.id)}
                  className="p-1 rounded-lg hover:bg-masters-green/10 text-masters-green transition-colors flex-shrink-0">
                  {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                <button onClick={() => deleteGroup(group.id)}
                  className="p-1 rounded-lg hover:bg-red-50 text-red-300 hover:text-red-500 transition-colors flex-shrink-0">
                  <Trash2 size={13} />
                </button>
              </div>

              {isExpanded && (
                <div className="p-3 pt-2">
                  {/* Current golfers — horizontal scroll */}
                  <div className="mb-3">
                    {(group.golfers || []).length === 0 && (
                      <p className="text-xs text-gray-400 text-center py-3">No golfers yet</p>
                    )}
                    {(group.golfers || []).length > 0 && (
                      <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide pt-2 px-1">
                        {(group.golfers || []).map((golfer) => {
                          const lastName = golfer.name.split(' ').slice(-1)[0]
                          const isEditMode = editingGroupGolfers === group.id
                          const isUnmatched = golfer.id.includes('manual_') || golfer.id.includes('_undefined')
                          return (
                            <div key={golfer.id} className="flex flex-col items-center gap-1 flex-shrink-0 relative w-14" style={{overflow: 'visible'}}>
                              {golfer.headshot
                                ? <img src={golfer.headshot} alt={golfer.name}
                                    className={`w-10 h-10 rounded-full object-cover bg-gray-100 border-2 shadow-sm ${isUnmatched ? 'border-orange-300' : isEditMode ? 'border-red-200 opacity-80' : 'border-white'}`}
                                    onError={e => { e.target.style.display='none'; e.target.nextSibling && (e.target.nextSibling.style.display='flex') }} />
                                : null
                              }
                              {!golfer.headshot && <InitialsAvatar name={golfer.name} size="sm" />}
                              <span className="text-xs text-gray-600 text-center leading-tight w-full truncate">{lastName}</span>
                              {isUnmatched && isEditMode && (
                                <button
                                  onClick={() => {
                                    const espnUrl = prompt(`Paste ESPN player URL for ${golfer.name}:\n\ne.g. https://www.espn.com/golf/player/_/id/12345/name`)
                                    if (!espnUrl) return
                                    const idMatch = espnUrl.match(/\/id\/(\d+)/)
                                    if (!idMatch) { alert('Could not find ESPN ID in that URL. Make sure it looks like: espn.com/golf/player/_/id/12345/...'); return }
                                    const newEspnId = idMatch[1]
                                    const newGolferId = `${group.id}_${newEspnId}`
                                    const headshot = `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${newEspnId}.png&w=96&h=70&cb=1`
                                    // Update group
                                    const updatedGroups = groups.map(g => ({
                                      ...g,
                                      golfers: (g.golfers || []).map(gl => gl.id === golfer.id ? { ...gl, id: newGolferId, headshot } : gl)
                                    }))
                                    setGroups(updatedGroups)
                                    persist(updatedGroups)
                                    // Update entries
                                    getDocs(collection(db, 'entries')).then(snap => {
                                      const batch = writeBatch(db)
                                      snap.forEach(d => {
                                        const ids = d.data().golferIds || []
                                        if (ids.includes(golfer.id)) {
                                          batch.update(d.ref, { golferIds: ids.map(id => id === golfer.id ? newGolferId : id) })
                                        }
                                      })
                                      batch.commit()
                                    })
                                    // Update player cache
                                    setDoc(doc(db, 'players', newEspnId), { name: golfer.name, espnId: newEspnId, headshot, updatedAt: serverTimestamp() }, { merge: true })
                                  }}
                                  className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-orange-400 text-white rounded-full px-1 py-0 text-center shadow-sm" style={{fontSize: '7px', lineHeight: '14px'}}>
                                  fix
                                </button>
                              )}
                              {isUnmatched && !isEditMode && (
                                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-orange-400 rounded-full border border-white" />
                              )}
                              {isEditMode && !isUnmatched && (
                                <button onClick={() => removeGolfer(group.id, golfer.id)}
                                  className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-400 hover:bg-red-500 rounded-full text-white flex items-center justify-center shadow-sm">
                                  <X size={9} />
                                </button>
                              )}
                              {isEditMode && isUnmatched && (
                                <button onClick={() => removeGolfer(group.id, golfer.id)}
                                  className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-400 hover:bg-red-500 rounded-full text-white flex items-center justify-center shadow-sm">
                                  <X size={9} />
                                </button>
                              )}
                            </div>
                          )
                        })}
                        {/* Green + add button in edit mode */}
                        {editingGroupGolfers === group.id && (
                          <div className="flex flex-col items-center gap-1 flex-shrink-0">
                            <button onClick={() => setShowGroupSearch(s => s === group.id ? null : group.id)}
                              className={`w-10 h-10 rounded-full border-2 border-dashed flex items-center justify-center transition-colors ${showGroupSearch === group.id ? 'bg-masters-green border-masters-green' : 'bg-masters-green/10 border-masters-green/40 hover:bg-masters-green/20'}`}>
                              <Plus size={16} className={showGroupSearch === group.id ? 'text-white' : 'text-masters-green'} />
                            </button>
                            <span className="text-xs text-masters-green font-medium">Add</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Add from ESPN field — shows in edit mode (always), when + is tapped, or when expanded */}
                  {(showGroupSearch === group.id || editingGroupGolfers === group.id || (isExpanded && field.length > 0 && editingGroupGolfers !== group.id)) && field.length > 0 ? (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 mb-1.5">Add from field ({unassigned.length} available)</p>
                      <div className="relative mb-2">
                        <Search size={12} className="absolute left-2.5 top-2.5 text-gray-400" />
                        <input
                          type="text"
                          value={search}
                          onChange={e => setFieldSearch(prev => ({ ...prev, [group.id]: e.target.value }))}
                          placeholder="Search players..."
                          className="w-full pl-7 pr-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50"
                        />
                      </div>
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 divide-y divide-gray-50">
                        {filteredField.length === 0 && (
                          <p className="text-xs text-gray-400 text-center py-3">
                            {search ? 'No matches' : 'All players assigned'}
                          </p>
                        )}
                        {filteredField.slice(0, 30).map(player => (
                          <button key={player.espnId} onClick={() => addGolferFromField(group.id, player)}
                            className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-masters-green/10 hover:text-masters-green transition-colors flex items-center gap-2.5 group/player">
                            {player.headshot
                              ? <img src={player.headshot} alt={player.name}
                                  className="w-8 h-8 rounded-full object-cover bg-gray-100 flex-shrink-0"
                                  onError={e => { e.target.parentNode.replaceChild(Object.assign(document.createElement('div'), {className: 'w-8 h-8 rounded-full bg-masters-green flex items-center justify-center text-white text-xs font-bold flex-shrink-0', textContent: player.name.split(' ').map(p=>p[0]).join('').toUpperCase().slice(0,2)}), e.target) }} />
                              : <InitialsAvatar name={player.name} size="sm" />
                            }
                            <span className="flex-1 text-left">{player.name}</span>
                            <Plus size={13} className="opacity-0 group-hover/player:opacity-100 text-masters-green flex-shrink-0" />
                          </button>
                        ))}
                        {filteredField.length > 30 && (
                          <p className="text-xs text-gray-400 text-center py-2">Search to narrow results</p>
                        )}
                      </div>
                    </div>
                  ) : showGroupSearch === group.id && field.length === 0 ? (
                    <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                      <p className="text-xs text-amber-600 font-medium">Load the field using the Player Database section at the bottom of this tab, then tap + to add players.</p>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Add Group button — prominent */}
      <button onClick={addGroup}
        className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-masters-green text-white font-bold text-sm hover:bg-masters-dark transition-colors shadow-lg mb-4">
        <Plus size={18} /> Add New Group
      </button>

      {/* Field Loader */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <div className="flex items-center justify-between mb-1">
          <p className="text-sm font-semibold text-masters-dark">Player Database</p>
          {fieldSaveStatus === 'saving' && <span className="text-xs text-gray-400">Saving to database…</span>}
          {fieldSaveStatus === 'saved' && <span className="text-xs text-masters-green">✓ {espnPlayers.length} players cached</span>}
          {fieldSaveStatus === '' && field.length > 0 && (
            <span className="text-xs text-gray-400">{field.length} in field · {unassigned.length} unassigned</span>
          )}
        </div>

        {/* Sync ESPN IDs — updates groups and entries with real ESPN IDs */}
        {groups.length > 0 && (
          <div className="mt-3 mb-3 border border-blue-200 rounded-xl p-3 bg-blue-50">
            <p className="text-xs font-semibold text-blue-800 mb-1">Sync ESPN IDs to Groups & Entries</p>
            <p className="text-xs text-blue-600 mb-2">Once ESPN posts the field, fetch it and sync IDs so live scoring works. This updates group golfer IDs and all entry picks to use real ESPN IDs.</p>
            <div className="flex gap-2">
              <select id="sync-ids-event"
                defaultValue={tournamentEventId || '401811941'}
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-blue-200 focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white">
                {PGA_EVENTS_2026.map(e => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
              <button
                onClick={async () => {
                  const eventId = document.getElementById('sync-ids-event').value
                  setEspnLoading(true)
                  setEspnError('')
                  try {
                    const normalize = (n) => (n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss').replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()

                    // Fetch ESPN field
                    const resp = await fetch(`https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`, { headers: { Accept: 'application/json' } })
                    if (!resp.ok) throw new Error(`ESPN ${resp.status}`)
                    const data = await resp.json()
                    const competitors = data?.events?.[0]?.competitions?.[0]?.competitors || []
                    if (competitors.length === 0) { setEspnError('No players in this event yet'); setEspnLoading(false); return }

                    // Build name → espnId map
                    const espnMap = {}
                    competitors.forEach(p => {
                      const name = p.athlete?.displayName || ''
                      const id = String(p.athlete?.id || '')
                      const headshot = p.athlete?.headshot?.href || `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${id}.png&w=96&h=70&cb=1`
                      if (name && id) {
                        espnMap[normalize(name)] = { espnId: id, headshot, name }
                      }
                    })

                    // Update groups — match golfers by name, replace IDs
                    let groupUpdates = 0
                    const updatedGroups = groups.map(g => ({
                      ...g,
                      golfers: (g.golfers || []).map(gl => {
                        const key = normalize(gl.name)
                        const match = espnMap[key]
                        if (!match) {
                          // Try last name fallback
                          const lastName = key.split(' ').pop()
                          for (const [eName, eData] of Object.entries(espnMap)) {
                            if (eName.split(' ').pop() === lastName && lastName.length > 3) {
                              const newId = `${g.id}_${eData.espnId}`
                              if (gl.id !== newId) groupUpdates++
                              return { ...gl, id: newId, headshot: eData.headshot || gl.headshot }
                            }
                          }
                          return gl
                        }
                        const newId = `${g.id}_${match.espnId}`
                        if (gl.id !== newId) groupUpdates++
                        return { ...gl, id: newId, headshot: match.headshot || gl.headshot }
                      })
                    }))

                    // Save updated groups
                    await setDoc(doc(db, 'settings', 'groups'), { groups: updatedGroups, updatedAt: serverTimestamp() })
                    setGroups(updatedGroups)

                    // Build old ID → new ID mapping for entries
                    const idMapping = {}
                    groups.forEach((g, gi) => {
                      (g.golfers || []).forEach((gl, gli) => {
                        const newGl = updatedGroups[gi]?.golfers?.[gli]
                        if (newGl && gl.id !== newGl.id) {
                          idMapping[gl.id] = newGl.id
                        }
                      })
                    })

                    // Update all entries that reference old IDs
                    let entryUpdates = 0
                    if (Object.keys(idMapping).length > 0) {
                      const entriesSnap = await getDocs(collection(db, 'entries'))
                      const batch = writeBatch(db)
                      entriesSnap.forEach(d => {
                        const entry = d.data()
                        const oldIds = entry.golferIds || []
                        const newIds = oldIds.map(id => idMapping[id] || id)
                        if (JSON.stringify(oldIds) !== JSON.stringify(newIds)) {
                          batch.update(d.ref, { golferIds: newIds, updatedAt: serverTimestamp() })
                          entryUpdates++
                        }
                      })
                      await batch.commit()
                    }

                    // Also update player cache
                    const playerBatch = writeBatch(db)
                    competitors.forEach(p => {
                      const id = String(p.athlete?.id || '')
                      const name = p.athlete?.displayName || ''
                      const headshot = p.athlete?.headshot?.href || ''
                      if (id && name) {
                        playerBatch.set(doc(db, 'players', id), { name, espnId: id, headshot, updatedAt: serverTimestamp() }, { merge: true })
                      }
                    })
                    await playerBatch.commit()

                    // Find unmatched golfers (still have manual_ or non-ESPN IDs)
                    const unmatched = updatedGroups.flatMap(g =>
                      (g.golfers || []).filter(gl => gl.id.includes('manual_') || gl.id.includes('_undefined'))
                        .map(gl => ({ name: gl.name, group: g.name }))
                    )

                    if (unmatched.length > 0) {
                      setEspnError(`⚠ ${groupUpdates} synced, ${unmatched.length} unmatched: ${unmatched.map(u => u.name).join(', ')}`)
                    } else {
                      setEspnError(`✓ Synced ${competitors.length} players — ${groupUpdates} group IDs updated, ${entryUpdates} entries updated`)
                    }
                  } catch (err) {
                    setEspnError(`Sync failed: ${err.message}`)
                  }
                  setEspnLoading(false)
                }}
                disabled={espnLoading}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold text-sm hover:bg-blue-700 transition-colors disabled:opacity-60 flex items-center gap-1.5 flex-shrink-0">
                <RefreshCw size={14} className={espnLoading ? 'animate-spin' : ''} />
                {espnLoading ? 'Syncing…' : 'Sync IDs'}
              </button>
            </div>
          </div>
        )}

        <p className="text-xs text-gray-400 mb-3">
          Fetching from ESPN saves headshots permanently — groups can be built any time without re-fetching.
        </p>

        {/* Field fetch — tournament dropdown connected to Setup tab */}
        <div className="flex gap-2 mb-3">
          <select
            id="groups-event-id"
            defaultValue={tournamentEventId || '401811941'}
            className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50">
            {PGA_EVENTS_2026.map(e => (
              <option key={e.id} value={e.id}>
                {e.name} {tournamentEventId === e.id ? '(Active)' : ''}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const id = document.getElementById('groups-event-id').value.trim()
              if (id) fetchField(id)
            }}
            disabled={espnLoading}
            className="px-4 py-2 bg-masters-green text-white rounded-xl font-semibold text-sm hover:bg-masters-dark transition-colors disabled:opacity-60 flex items-center gap-1.5 flex-shrink-0">
            <RefreshCw size={14} className={espnLoading ? 'animate-spin' : ''} />
            {espnLoading ? 'Loading…' : 'Fetch Field'}
          </button>
        </div>

        {/* Paste fallback */}
        <button onClick={() => setShowPaste(!showPaste)}
          className="w-full text-sm text-masters-green font-semibold hover:underline text-left flex items-center gap-1.5 mb-1">
          <Plus size={14} /> Paste field manually
        </button>
        {showPaste && (
          <div className="mt-2">
            <p className="text-xs text-gray-400 mb-1.5">One name per line, or comma/tab separated. Headshots will be pulled from cache where available.</p>
            <textarea value={pasteText} onChange={e => setPasteText(e.target.value)} rows={5}
              className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50 font-mono resize-none"
              placeholder="One player per line, or comma separated..." />
            <button onClick={parseAndLoadPasted} disabled={!pasteText.trim()}
              className="w-full mt-2 py-2.5 bg-masters-green text-white rounded-xl font-semibold text-sm hover:bg-masters-dark transition-colors disabled:opacity-50">
              Load Field
            </button>
          </div>
        )}
        {espnError && <p className="text-xs text-red-500 mt-2">{espnError}</p>}

        {/* Fetch headshots from a completed ESPN event */}
        {field.length > 0 && field.some(p => !p.headshot || p.espnId?.startsWith('manual_')) && (
          <div className="mt-3 border border-masters-green/30 rounded-xl p-3 bg-masters-green/5">
            <p className="text-xs font-semibold text-masters-dark mb-2">Fetch headshots from a completed event</p>
            <div className="flex gap-2">
              <select id="headshot-source-event"
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-white">
                <option value="401811939">Houston Open (Mar 26–30)</option>
                <option value="401811938">Valspar Championship (Mar 19–23)</option>
                <option value="401811937">Players Championship (Mar 13–16)</option>
                <option value="401811940">Valero Texas Open (Apr 2–5)</option>
                <option value="401703504">2025 Masters</option>
              </select>
              <button
                onClick={async () => {
                  const eventId = document.getElementById('headshot-source-event').value
                  setEspnLoading(true)
                  setEspnError('')
                  try {
                    const normalize = (n) => (n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss').replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()
                    const resp = await fetch(
                      `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${eventId}&_=${Date.now()}`,
                      { headers: { Accept: 'application/json' } }
                    )
                    if (!resp.ok) throw new Error(`ESPN returned ${resp.status}`)
                    const data = await resp.json()
                    const competitors = data?.events?.[0]?.competitions?.[0]?.competitors || []
                    if (competitors.length === 0) { setEspnError('No players found in this event'); setEspnLoading(false); return }

                    // Build name → headshot map from this event
                    const headshotMap = {}
                    competitors.forEach(p => {
                      const name = p.athlete?.displayName || ''
                      if (!name || !p.athlete?.id) return
                      headshotMap[normalize(name)] = {
                        espnId: String(p.athlete.id),
                        headshot: p.athlete.headshot?.href ||
                          `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${p.athlete.id}.png&w=96&h=70&cb=1`,
                      }
                    })

                    // Match against current field — exact name first, then last-name match
                    let newMatches = 0
                    const updated = field.map(p => {
                      if (p.headshot && !p.espnId?.startsWith('manual_')) return p
                      const key = normalize(p.name)
                      // Exact match
                      if (headshotMap[key]) { newMatches++; return { ...p, ...headshotMap[key] } }
                      // Last name match — handles nickname differences (John/Johnny, Sam/Samuel, etc.)
                      const lastName = key.split(' ').pop()
                      if (lastName.length > 3) {
                        for (const [aName, aData] of Object.entries(headshotMap)) {
                          if (aName.split(' ').pop() === lastName) {
                            newMatches++; return { ...p, ...aData }
                          }
                        }
                      }
                      return p
                    })

                    setField(updated)
                    setEspnPlayers(prev => {
                      const existing = new Map(prev.map(p => [p.name, p]))
                      updated.forEach(p => existing.set(p.name, p))
                      return [...existing.values()].sort((a, b) => a.name.localeCompare(b.name))
                    })
                    await savePlayersToDb(updated.filter(p => p.espnId && !p.espnId.startsWith('manual_')))

                    // Update golfers already in groups
                    const updatedGroups = groups.map(g => ({
                      ...g,
                      golfers: (g.golfers || []).map(gl => {
                        const key = normalize(gl.name)
                        const match = headshotMap[key]
                        if (match && !gl.headshot) return { ...gl, headshot: match.headshot }
                        return gl
                      })
                    }))
                    setGroups(updatedGroups)
                    persist(updatedGroups)

                    const remaining = updated.filter(p => !p.headshot || p.espnId?.startsWith('manual_')).length
                    setEspnError(`${newMatches} new headshots from ${competitors.length} players${remaining > 0 ? ` · ${remaining} still missing` : ' · ✓ All matched!'}`)
                  } catch (err) {
                    setEspnError(`Failed: ${err.message}`)
                  }
                  setEspnLoading(false)
                }}
                disabled={espnLoading}
                className="px-4 py-2 bg-masters-dark text-masters-gold rounded-xl font-semibold text-sm hover:bg-masters-green transition-colors disabled:opacity-60 flex items-center gap-1.5 flex-shrink-0">
                <RefreshCw size={14} className={espnLoading ? 'animate-spin' : ''} />
                {espnLoading ? 'Loading…' : 'Fetch'}
              </button>
            </div>
            <p className="text-xs text-gray-400 mt-1.5">
              {field.filter(p => !p.headshot || p.espnId?.startsWith('manual_')).length} players missing headshots · fetch from multiple events to cover more players
            </p>
          </div>
        )}
      </div>

      {/* Golfers synced to groups */}
      {field.length > 0 && (
        <div className="bg-white rounded-2xl border border-masters-light overflow-hidden mt-4">
          <div className="px-4 py-3 border-b border-masters-light flex items-center justify-between gap-2">
            <p className="font-semibold text-sm text-masters-dark flex-shrink-0">{field.length} golfers in field</p>
            <div className="flex items-center gap-2">
              <button onClick={() => setFieldSearch(prev => ({ ...prev, _unassigned: !prev._unassigned }))}
                className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors flex-shrink-0 ${fieldSearch._unassigned ? 'bg-orange-500 text-white border-orange-500' : 'bg-gray-50 border-gray-200 text-gray-500 hover:border-orange-300 hover:text-orange-500'}`}>
                Unassigned ({unassigned.length})
              </button>
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-2 text-gray-400" />
                <input placeholder="Search..." onChange={e => setFieldSearch(prev => ({ ...prev, _all: e.target.value }))}
                  className="pl-7 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-masters-green w-32" />
              </div>
            </div>
          </div>
          <div className="divide-y divide-gray-50 max-h-64 overflow-y-auto">
            {field
              .filter(p => {
                if (fieldSearch._unassigned && assignedNames.has(p.name)) return false
                if (fieldSearch._all && !p.name.toLowerCase().includes((fieldSearch._all||'').toLowerCase())) return false
                return true
              })
              .slice(0, 60)
              .map(p => (
                <div key={p.name} className="flex items-center px-4 py-2 gap-2">
                  {p.headshot
                    ? <img src={p.headshot} alt={p.name} className="w-6 h-6 rounded-full object-cover flex-shrink-0" />
                    : <div className="w-6 h-6 rounded-full bg-gray-100 flex-shrink-0" />
                  }
                  <p className="text-sm text-gray-700 flex-1 truncate">{p.name}</p>
                  <span className={`text-xs px-1.5 py-0.5 rounded-full ${assignedNames.has(p.name) ? 'bg-masters-green/10 text-masters-green' : 'bg-gray-100 text-gray-400'}`}>
                    {assignedNames.has(p.name) ? 'Assigned' : 'Unassigned'}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}


// ─── LEADERBOARD TAB (read-only view of ESPN data) ────────────────────────────
function LeaderboardTab() {
  const [teams, setTeams] = useState([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'leaderboard', '2026'), (snap) => {
      if (snap.exists()) {
        setTeams(snap.data().teams || [])
        setLastUpdated(new Date())
      }
      setLoading(false)
    })
    return unsub
  }, [])

  if (loading) return <div className="flex items-center justify-center h-32"><div className="w-8 h-8 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>

  return (
    <div>
      <div className="bg-masters-cream rounded-2xl p-4 border border-masters-light mb-4">
        <p className="text-sm font-semibold text-masters-dark mb-1">Live Score Feed</p>
        <p className="text-xs text-gray-500">Scores are pulled automatically from ESPN via the Google Sheets script. No manual entry needed.</p>
        {lastUpdated && (
          <p className="text-xs text-masters-green mt-2 flex items-center gap-1">
            <Clock size={11} /> Last updated: {lastUpdated.toLocaleTimeString()}
          </p>
        )}
      </div>

      {teams.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <p className="font-medium">No data yet</p>
          <p className="text-xs mt-1">Scores will appear once the Google Sheets script runs</p>
        </div>
      ) : (
        <div className="space-y-2">
          {teams.slice(0, 10).map((team, i) => (
            <div key={team.teamName} className="bg-white rounded-xl border border-masters-light p-3 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-masters-green/10 flex items-center justify-center text-xs font-bold text-masters-green flex-shrink-0">
                {team.rank}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm text-gray-800 truncate">{team.teamName}</p>
                <p className="text-xs text-gray-400">{(team.players || []).slice(0,3).map(p => p.lastName).join(', ')}{team.players?.length > 3 ? '...' : ''}</p>
              </div>
              <div className="text-right">
                <p className={`font-bold text-sm ${Number(team.score) < 0 ? 'text-red-600' : Number(team.score) > 0 ? 'text-blue-700' : 'text-gray-700'}`}>
                  {Number(team.score) === 0 ? 'E' : Number(team.score) > 0 ? `+${team.score}` : team.score}
                </p>
                {team.payout > 0 && <p className="text-xs text-masters-gold font-semibold">${team.payout}</p>}
              </div>
            </div>
          ))}
          {teams.length > 10 && <p className="text-xs text-center text-gray-400 pt-1">+ {teams.length - 10} more teams on leaderboard</p>}
        </div>
      )}

      <div className="mt-4 bg-amber-50 border border-amber-200 rounded-2xl p-4">
        <p className="text-xs font-semibold text-amber-700 mb-2">Ask your brother to make 2 changes to the Google Sheets script</p>
        <p className="text-xs text-amber-600 mb-1">1. Point to this project:</p>
        <div className="bg-white rounded-lg p-2 border border-amber-100 mb-2">
          <p className="text-xs font-mono text-red-500 line-through">var projectId = 'apoolunlikeanyother'</p>
          <p className="text-xs font-mono text-green-600">var projectId = 'green-jacket-pool'</p>
        </div>
        <p className="text-xs text-amber-600 mb-1">2. Update the year:</p>
        <div className="bg-white rounded-lg p-2 border border-amber-100">
          <p className="text-xs font-mono text-red-500 line-through">/documents/leaderboard/2025</p>
          <p className="text-xs font-mono text-green-600">/documents/leaderboard/2026</p>
        </div>
      </div>
    </div>
  )
}

// Known PGA Tour events — only up to The Masters (our tournament)
const PGA_EVENTS_2026 = [
  { id: '401811941', name: 'The Masters',                    dates: 'Apr 9–12' },
]

// ─── SCORES TAB ───────────────────────────────────────────────────────────────
function ScoresTab() {
  const [syncing, setSyncing] = useState(false)
  const [syncMeta, setSyncMeta] = useState(null)
  const [rawScores, setRawScores] = useState([])
  const [search, setSearch] = useState('')

  // Settings persisted to Firestore
  const [espnEventId, setEspnEventId] = useState('401811941')
  const [settingsSaving, setSettingsSaving] = useState(false)


  useEffect(() => {
    const unsubMeta = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    const unsubScores = onSnapshot(collection(db, 'golferScores'), snap => {
      setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.totalScore - b.totalScore))
    })
    const unsubTournament = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) {
        const d = snap.data()
        if (d.espnEventId) setEspnEventId(d.espnEventId)
      }
    })
    return () => { unsubMeta(); unsubScores(); unsubTournament() }
  }, [])

  const handleEventChange = async (id) => {
    setEspnEventId(id)
    setSettingsSaving(true)
    await setDoc(doc(db, 'settings', 'tournament'), { espnEventId: id }, { merge: true })
    setSettingsSaving(false)
  }


  const handleSync = async () => {
    setSyncing(true)
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/golf/leaderboard?event=${espnEventId}&_=${Date.now()}`
      const resp = await fetch(url, { headers: { 'Accept': 'application/json' } })
      if (!resp.ok) throw new Error(`ESPN returned ${resp.status}`)
      const json = await resp.json()
      const competitors = json?.events?.[0]?.competitions?.[0]?.competitors || []
      if (competitors.length === 0) {
        setSyncing(false)
        return
      }

      const normalizeName = (name) =>
        (name || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
          .replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/[ß]/g, 'ss')
          .replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()

      const formatTeeTime = (isoStr) => {
        try {
          const d = new Date(isoStr)
          if (isNaN(d)) return isoStr
          return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York' })
        } catch { return isoStr }
      }

      const getThru = (player, isCut) => {
        const type = player.status?.type?.name || ''
        const displayValue = player.status?.displayValue || ''
        const thru = player.status?.thru
        if (isCut) return 'CUT'
        if (type === 'STATUS_SCHEDULED') {
          // displayValue is an ISO timestamp e.g. "2026-03-19T16:47:00Z"
          return displayValue ? formatTeeTime(displayValue) : '-'
        }
        if (type === 'STATUS_ACTIVE' || (thru && thru > 0)) return String(thru)
        if (type === 'STATUS_FINISHED' || type === 'STATUS_PLAY_COMPLETE' ||
            type === 'STATUS_FINAL' || displayValue === 'F') return 'F'
        // Fallback: if displayValue looks like ISO, format it as tee time
        if ((!thru || thru === 0) && displayValue && /T\d{2}:\d{2}/.test(displayValue)) return formatTeeTime(displayValue)
        if ((!thru || thru === 0) && displayValue && /\d:\d{2}/.test(displayValue)) return displayValue
        return displayValue || '-'
      }

      // Determine which rounds have actually started by checking active (non-MC/WD) players.
      // ESPN pre-fills penalty scores for MC/WD players into rd3/rd4 before those rounds begin,
      // so we can't trust MC player linescores to know if a round has started.
      const rd3Started = competitors.some(p => {
        const st = p.status?.displayValue || ''
        const cut = p.status?.type?.name === 'STATUS_CUT' || st === 'CUT'
        const wd = ['WD', 'DQ'].includes(st)
        if (cut || wd) return false
        const ls = p.linescores || []
        const dv = ls[2]?.displayValue
        return dv && dv !== '-'
      })
      const rd4Started = competitors.some(p => {
        const st = p.status?.displayValue || ''
        const cut = p.status?.type?.name === 'STATUS_CUT' || st === 'CUT'
        const wd = ['WD', 'DQ'].includes(st)
        if (cut || wd) return false
        const ls = p.linescores || []
        const dv = ls[3]?.displayValue
        return dv && dv !== '-'
      })

      // Write in batches of 500 (Firestore limit)
      let updated = 0
      const batchSize = 400
      let batch = writeBatch(db)
      let batchCount = 0

      for (const player of competitors) {
        const fullName = player.athlete?.displayName || ''
        if (!fullName) continue
        const lastName = fullName.split(' ').slice(1).join(' ') || fullName
        const statusDisplay = player.status?.displayValue || ''
        const isCut = player.status?.type?.name === 'STATUS_CUT' || statusDisplay === 'CUT'
        const isWD = ['WD', 'DQ'].includes(statusDisplay)

        // Sum linescores
        const linescores = player.linescores || []
        const parseScore = (val) => {
          if (!val || val === '-') return 0
          if (val === 'E') return 0
          const n = parseInt(val)
          return isNaN(n) ? 0 : n
        }
        const rd1 = parseScore(linescores[0]?.displayValue)
        const rd2 = parseScore(linescores[1]?.displayValue)
        // For MC/WD players, ESPN pre-fills penalty scores into rd3/rd4 even before those
        // rounds start. Only write rd3/rd4 if active players are actually playing that round.
        const rd3Raw = parseScore(linescores[2]?.displayValue)
        const rd4Raw = parseScore(linescores[3]?.displayValue)
        const rd3 = (isCut || isWD) ? (rd3Started ? rd3Raw : 0) : rd3Raw
        const rd4 = (isCut || isWD) ? (rd4Started ? rd4Raw : 0) : rd4Raw
        const totalScore = rd1 + rd2 + rd3 + rd4

        const position = isCut ? 'CUT' : (player.status?.position?.displayValue || '-')
        const thru = getThru(player, isCut)
        const headshot = player.athlete?.headshot?.href ||
          `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${player.athlete?.id}.png&w=96&h=70`
        const docId = normalizeName(fullName).replace(/\s+/g, '_')

        // roundsPlayed: count of rounds ESPN has sent a linescore for (even if score is 0/E).
        // This is reliable even for even-par rounds unlike rd1/rd2 which can't distinguish 0 from not-played.
        const roundsPlayed = linescores.filter(ls => ls?.displayValue && ls.displayValue !== '-').length

        // completedRounds: for MC/WD/DQ, how many rounds did they FULLY complete?
        // MC = always 2 (cut is after R2).
        // WD/DQ mid-round = roundsPlayed - 1 (partial round doesn't count per pool rules).
        // WD/DQ between rounds = roundsPlayed (they finished their last round before withdrawing).
        // For active players this isn't used, but we store it anyway for consistency.
        let completedRounds = roundsPlayed
        if (isWD && roundsPlayed > 0) {
          // Check if player finished their last round or WD'd mid-round.
          // ESPN status.thru = hole number if mid-round, or 0/null if between rounds.
          // STATUS_FINISHED / 'F' displayValue = they completed a round.
          const statusType = player.status?.type?.name || ''
          const rawThru = player.status?.thru
          const wasFinished = statusType === 'STATUS_FINISHED' ||
            statusType === 'STATUS_PLAY_COMPLETE' ||
            statusType === 'STATUS_FINAL' ||
            rawThru === 18 || rawThru === 0 || rawThru === null
          // If they're showing as active with a thru < 18, they WD'd mid-round
          if (!wasFinished && rawThru && rawThru > 0 && rawThru < 18) {
            completedRounds = roundsPlayed - 1
          }
        }

        // hasStarted: true once any linescore exists — never written as false so it can't regress between rounds
        const hasStarted = isCut || isWD || roundsPlayed > 0

        // Capture tee time for the player's upcoming round.
        // When status is STATUS_SCHEDULED, displayValue is the tee time (ISO or formatted).
        // The round they're scheduled for = roundsPlayed + 1 (next round after completed).
        const playerStatusType = player.status?.type?.name || ''
        let teeTimeField = null
        if (playerStatusType === 'STATUS_SCHEDULED' && statusDisplay) {
          const nextRound = roundsPlayed + 1
          const teeTime = /T\d{2}:\d{2}/.test(statusDisplay) ? formatTeeTime(statusDisplay) : statusDisplay
          if (nextRound >= 1 && nextRound <= 4 && teeTime) {
            teeTimeField = { key: `teeTime${nextRound}`, value: teeTime }
          }
        }

        const ref = doc(db, 'golferScores', docId)
        const docData = {
          fullName, lastName,
          normalizedLastName: normalizeName(lastName),
          normalizedFullName: normalizeName(fullName),
          totalScore, rd1, rd2, rd3, rd4,
          position, thru, isCut, isWD, headshot,
          espnId: player.athlete?.id || '',
          updatedAt: serverTimestamp(),
        }
        // Only ever write hasStarted/roundsPlayed as increasing values — never overwrite back to false/lower
        if (hasStarted) docData.hasStarted = true
        if (roundsPlayed > 0) docData.roundsPlayed = roundsPlayed
        // completedRounds can decrease if ESPN corrects data, so always write it for MC/WD/DQ
        if (isCut || isWD) docData.completedRounds = completedRounds
        // Persist tee time for the upcoming round
        if (teeTimeField) docData[teeTimeField.key] = teeTimeField.value
        batch.set(ref, docData, { merge: true })

        updated++
        batchCount++
        if (batchCount >= batchSize) {
          await batch.commit()
          batch = writeBatch(db)
          batchCount = 0
        }
      }
      if (batchCount > 0) await batch.commit()

      // Compute worst per-round score from the values we just parsed and stored
      // These rd1/rd2/rd3/rd4 values come from linescores[N].displayValue — already correct
      // Only use non-cut, non-WD players. A value of 0 = even par (valid), so we track
      // whether a round was actually played by checking if the player has that linescore
      const roundScores = { rd1: [], rd2: [], rd3: [], rd4: [] }
      for (const player of competitors) {
        const statusDisplay = player.status?.displayValue || ''
        const isCut = player.status?.type?.name === 'STATUS_CUT' || statusDisplay === 'CUT'
        const isWD = ['WD', 'DQ'].includes(statusDisplay)
        if (isCut || isWD) continue
        const ls = player.linescores || []
        const parseLS = (linescore) => {
          if (!linescore) return null
          const dv = linescore.displayValue
          if (!dv || dv === '-') return null
          if (dv === 'E') return 0
          const n = parseInt(dv)
          return isNaN(n) ? null : n
        }
        const r1 = parseLS(ls[0]); if (r1 !== null) roundScores.rd1.push(r1)
        const r2 = parseLS(ls[1]); if (r2 !== null) roundScores.rd2.push(r2)
        const r3 = parseLS(ls[2]); if (r3 !== null) roundScores.rd3.push(r3)
        const r4 = parseLS(ls[3]); if (r4 !== null) roundScores.rd4.push(r4)
      }
      const worstRd1 = roundScores.rd1.length ? Math.max(...roundScores.rd1) : null
      const worstRd2 = roundScores.rd2.length ? Math.max(...roundScores.rd2) : null
      const worstRd3 = roundScores.rd3.length ? Math.max(...roundScores.rd3) : null
      const worstRd4 = roundScores.rd4.length ? Math.max(...roundScores.rd4) : null

      // Update sync metadata including worst round scores
      await setDoc(doc(db, 'settings', 'syncMeta'), {
        lastSync: serverTimestamp(),
        playerCount: updated,
        eventId: espnEventId,
        worstRd1, worstRd2, worstRd3, worstRd4,
      }, { merge: true })
    } catch (err) {
      alert('Sync failed: ' + err.message)
    }
    setSyncing(false)
  }

  const fmtScore = (s) => { const n = Number(s); if (!n) return 'E'; return n > 0 ? `+${n}` : `${n}` }
  const filtered = rawScores.filter(s => {
    const q = search.toLowerCase()
    return !q || s.fullName?.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-4">

      {/* ── 1. Tournament selector ── */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 tracking-wider mb-3">Active Tournament</p>
        <div className="space-y-2">
          {PGA_EVENTS_2026.map(event => (
            <button key={event.id} onClick={() => handleEventChange(event.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-all
                ${espnEventId === event.id
                  ? 'border-masters-green bg-masters-green/5 ring-1 ring-masters-green/30'
                  : 'border-gray-100 hover:border-masters-green/30 hover:bg-gray-50'}`}>
              <div className="flex items-center gap-2.5">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${espnEventId === event.id ? 'bg-masters-green' : 'bg-gray-200'}`} />
                <div>
                  <p className={`text-sm font-semibold ${espnEventId === event.id ? 'text-masters-dark' : 'text-gray-600'}`}>
                    {event.name}
                  </p>
                  <p className="text-xs text-gray-400">{event.dates} · <span className="font-mono">{event.id}</span></p>
                </div>
              </div>
              {espnEventId === event.id && (
                <span className="text-xs font-bold text-masters-green flex-shrink-0">Active</span>
              )}
            </button>
          ))}
        </div>
        {settingsSaving && <p className="text-xs text-masters-green mt-2">saving…</p>}
      </div>

      {/* ── 2. Manual sync + last sync info ── */}
      <div className="bg-white rounded-2xl border border-masters-light px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-gray-400">
          <Clock size={12} />
          <span>{syncMeta?.lastSync ? `Last synced: ${syncMeta.lastSync.toDate?.()?.toLocaleTimeString() || '—'}` : 'Never synced'}</span>
        </div>
        <button onClick={handleSync} disabled={syncing}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-masters-green text-white disabled:opacity-50">
          <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
          {syncing ? 'Syncing…' : 'Sync Now'}
        </button>
      </div>

    </div>
  )
}

// ─── EDIT PROFILE MODAL ───────────────────────────────────────────────────────
function EditProfileModal({ profile, onSave, onClose }) {
  const [firstName, setFirstName] = useState(profile.firstName || '')
  const [lastName, setLastName] = useState(profile.lastName || '')
  const [email, setEmail] = useState(profile.email || '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (!firstName.trim() && !lastName.trim()) return
    setSaving(true)
    try {
      const data = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      }
      if (email.trim()) data.email = email.trim()
      await setDoc(doc(db, 'profiles', profile.id), data, { merge: true })
      onClose()
    } catch (err) {
      console.error('Profile save failed:', err)
      alert('Save failed: ' + err.message)
    }
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-6">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs p-6">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-bold text-masters-dark text-base">Edit Profile</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-400 mb-4 truncate">{profile.id?.slice(0, 12)}…</p>
        <div className="space-y-3 mb-5">
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">First Name</label>
            <input
              value={firstName}
              onChange={e => setFirstName(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green"
              placeholder="First name"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Last Name</label>
            <input
              value={lastName}
              onChange={e => setLastName(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green"
              placeholder="Last name"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green"
              placeholder="user@email.com"
              onKeyDown={e => e.key === 'Enter' && save()}
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 font-medium hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2.5 rounded-xl bg-masters-green text-white text-sm font-semibold disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── PAYMENTS TAB ─────────────────────────────────────────────────────────────
const PAYMENT_METHODS = [
  { value: 'Venmo',  label: 'Venmo',  icon: <img src="https://cdn.simpleicons.org/venmo/white" alt="Venmo" className="w-5 h-5 object-contain flex-shrink-0" /> ,  iconDark: <img src="https://cdn.simpleicons.org/venmo/008CFF" alt="Venmo" className="w-5 h-5 object-contain flex-shrink-0" /> },
  { value: 'PayPal', label: 'PayPal', icon: <img src="https://cdn.simpleicons.org/paypal/white" alt="PayPal" className="w-5 h-5 object-contain flex-shrink-0" />, iconDark: <img src="https://cdn.simpleicons.org/paypal/003087" alt="PayPal" className="w-5 h-5 object-contain flex-shrink-0" /> },
  { value: 'Cash',   label: 'Cash',   icon: <span className="text-base leading-none">💵</span>, iconDark: <span className="text-base leading-none">💵</span> },
  { value: 'Other',  label: 'Other',  icon: <span className="text-base leading-none">✓</span>,  iconDark: <span className="text-base leading-none">✓</span>  },
]

// Compact payment chip — tapping cycles through states, long-press menu via state
function PaymentChip({ entryId, paymentType, hasPaid, paidAt, onSet, onDateChange }) {
  const [open, setOpen] = useState(false)
  const [editingDate, setEditingDate] = useState(false)

  const current = PAYMENT_METHODS.find(m => m.value === paymentType)

  // Format paidAt ISO string to YYYY-MM-DD for input[type=date]
  const dateValue = paidAt ? new Date(paidAt).toISOString().split('T')[0] : ''

  return (
    <div className="relative flex items-center gap-1.5 flex-shrink-0">
      {hasPaid && paidAt && !editingDate && (
        <button onClick={() => setEditingDate(true)}
          className="text-xs text-gray-400 font-medium hover:text-masters-green transition-colors">
          {new Date(paidAt).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' })}
        </button>
      )}
      {editingDate && (
        <input
          type="date"
          defaultValue={dateValue}
          autoFocus
          onChange={e => {
            if (e.target.value) {
              const newDate = new Date(e.target.value + 'T12:00:00').toISOString()
              onDateChange(newDate)
            }
          }}
          onBlur={() => setEditingDate(false)}
          className="text-xs border border-gray-200 rounded-lg px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-masters-green w-28"
        />
      )}
      <button
        onClick={() => setOpen(o => !o)}
        className={`text-xs rounded-lg px-2.5 py-1.5 font-semibold border transition-colors flex items-center gap-1
          ${hasPaid ? 'bg-masters-green text-white border-masters-green' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
        {hasPaid && current
          ? <span className="flex items-center">{current.icon}</span>
          : <span>Unpaid</span>}
        <span className="opacity-60 text-xs">▾</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 bottom-full mb-1 z-50 bg-white rounded-xl shadow-xl border border-gray-200 overflow-hidden">
            <button
              onClick={() => { onSet(''); setOpen(false) }}
              className="w-full flex items-center justify-center px-4 py-2.5 text-xs font-semibold text-gray-500 hover:bg-gray-50 border-b border-gray-100">
              Unpaid
            </button>
            {PAYMENT_METHODS.map(m => (
              <button key={m.value}
                onClick={() => { onSet(m.value); setOpen(false) }}
                className={`w-full flex items-center justify-center px-4 py-2.5 hover:bg-masters-green/5 ${paymentType === m.value ? 'bg-masters-green/5' : ''}`}>
                <span className="flex items-center text-base">{m.iconDark}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function PaymentsTab({ profiles, entries }) {
  const [search, setSearch] = useState('')
  const [unpaidFilter, setUnpaidFilter] = useState(true)
  const [editingProfile, setEditingProfile] = useState(null)
  const [sortBy, setSortBy] = useState('newest') // 'newest', 'oldest', 'lastName'
  const [editingNote, setEditingNote] = useState(null) // entry.id being edited
  const [noteText, setNoteText] = useState('')

  const profileMap = {}
  profiles.forEach(p => { profileMap[p.id] = p })

  const paid = entries.filter(e => e.hasPaid).length
  const unpaidCount = entries.length - paid

  const filtered = entries.filter(e => {
    if (unpaidFilter && e.hasPaid) return false
    const prof = profileMap[e.userId] || {}
    const q = search.toLowerCase()
    return !q || prof.firstName?.toLowerCase().includes(q) || prof.lastName?.toLowerCase().includes(q) || prof.email?.toLowerCase().includes(q) || e.entryName?.toLowerCase().includes(q)
  }).sort((a, b) => {
    if (sortBy === 'lastName') {
      const aLast = (profileMap[a.userId]?.lastName || '').toLowerCase()
      const bLast = (profileMap[b.userId]?.lastName || '').toLowerCase()
      return aLast.localeCompare(bLast) || (a.entryNumber || 0) - (b.entryNumber || 0)
    }
    // Sort by entry timestamp
    const aTime = a.createdAt?.toDate?.() || a.createdAt?.seconds ? new Date(a.createdAt.seconds * 1000) : new Date(a.createdAt || 0)
    const bTime = b.createdAt?.toDate?.() || b.createdAt?.seconds ? new Date(b.createdAt.seconds * 1000) : new Date(b.createdAt || 0)
    return sortBy === 'oldest' ? aTime - bTime : bTime - aTime
  })

  const setPaymentMethod = async (entryId, method) => {
    const hasPaid = method !== ''
    try {
      await setDoc(doc(db, 'entries', entryId), {
        paymentType: method,
        hasPaid,
        paidAt: hasPaid ? (new Date().toISOString()) : null
      }, { merge: true })
    } catch (err) {
      alert('Payment update failed: ' + err.message)
    }
  }

  const updatePaymentDate = async (entryId, newDate) => {
    try {
      await setDoc(doc(db, 'entries', entryId), { paidAt: newDate }, { merge: true })
    } catch (err) {
      alert('Date update failed: ' + err.message)
    }
  }

  const savePaymentNote = async (entryId, note) => {
    try {
      await setDoc(doc(db, 'entries', entryId), { paymentNote: note }, { merge: true })
    } catch (err) {
      alert('Note save failed: ' + err.message)
    }
  }

  return (
    <div>
      {editingProfile && (
        <EditProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}
      {/* Compact payment summary bar */}
      <div className="bg-white rounded-xl border border-masters-light p-3 mb-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-masters-dark">{paid}/{entries.length} paid</span>
            <span className="text-xs text-gray-400">{entries.length > 0 ? Math.round((paid/entries.length)*100) : 0}%</span>
          </div>
          {/* Toggle slider */}
          <button onClick={() => setUnpaidFilter(f => !f)}
            className="flex items-center gap-2 flex-shrink-0">
            <span className={`text-xs font-semibold ${unpaidFilter ? 'text-red-500' : 'text-gray-400'}`}>
              Unpaid {unpaidFilter && `(${unpaidCount})`}
            </span>
            <div className={`relative w-10 h-5 rounded-full transition-colors ${unpaidFilter ? 'bg-red-500' : 'bg-gray-200'}`}>
              <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${unpaidFilter ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </div>
          </button>
        </div>
        <div className="w-full bg-gray-100 rounded-full h-2">
          <div className="bg-masters-green h-2 rounded-full transition-all"
            style={{width: `${entries.length > 0 ? (paid/entries.length)*100 : 0}%`}} />
        </div>
      </div>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-3 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, team..."
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
      </div>
      <div className="flex gap-1.5 mb-3">
        {[
          { key: 'newest', label: 'Newest' },
          { key: 'oldest', label: 'Oldest' },
          { key: 'lastName', label: 'Last Name' },
        ].map(opt => (
          <button key={opt.key} onClick={() => setSortBy(opt.key)}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${sortBy === opt.key ? 'bg-masters-green text-white border-masters-green' : 'bg-white border-gray-200 text-gray-500 hover:border-masters-green/40'}`}>
            {opt.label}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {filtered.map(entry => {
          const prof = profileMap[entry.userId] || {}
          const hasProfile = prof.firstName || prof.lastName
          const isEditingNote = editingNote === entry.id
          return (
          <div key={entry.id} className={`rounded-xl border ${entry.hasPaid ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
            <div className="flex items-center gap-2.5 px-3 py-2.5">
              {/* Name + team */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {hasProfile
                    ? <div className="flex items-center gap-1.5 min-w-0">
                        <p className="font-semibold text-sm text-gray-800 truncate">{prof.firstName} {prof.lastName}</p>
                        <button onClick={() => setEditingProfile({ id: entry.userId, firstName: prof.firstName || '', lastName: prof.lastName || '', email: prof.email })}
                          className="text-gray-300 hover:text-masters-green flex-shrink-0"><Edit2 size={12} /></button>
                      </div>
                    : <button onClick={() => setEditingProfile({ id: entry.userId, firstName: '', lastName: '', email: prof.email || '' })}
                        className="flex items-center gap-1 text-sm text-orange-400 font-medium truncate hover:text-orange-600">
                        <AlertTriangle size={13} className="flex-shrink-0" />
                        <span className="truncate">{prof.email || 'No name/email'}</span>
                      </button>
                  }
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {entry.entryName && (
                    <p className="text-xs text-gray-400 truncate">{entry.entryName}</p>
                  )}
                  {/* Note indicator / toggle */}
                  <button onClick={() => {
                      if (isEditingNote) { setEditingNote(null) }
                      else { setEditingNote(entry.id); setNoteText(entry.paymentNote || '') }
                    }}
                    className={`flex-shrink-0 transition-colors ${entry.paymentNote ? 'text-masters-green' : 'text-gray-300 hover:text-gray-500'}`}
                    title={entry.paymentNote || 'Add note'}>
                    <Edit2 size={10} />
                  </button>
                  {entry.paymentNote && !isEditingNote && (
                    <p className="text-xs text-masters-green/70 italic truncate">{entry.paymentNote}</p>
                  )}
                </div>
              </div>
              {/* Date + payment chip */}
              <PaymentChip
                entryId={entry.id}
                paymentType={entry.paymentType}
                hasPaid={entry.hasPaid}
                paidAt={entry.paidAt}
                onSet={val => setPaymentMethod(entry.id, val)}
                onDateChange={date => updatePaymentDate(entry.id, date)}
              />
            </div>
            {/* Editable note row */}
            {isEditingNote && (
              <div className="flex gap-2 px-3 pb-2.5">
                <input
                  value={noteText}
                  onChange={e => setNoteText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { savePaymentNote(entry.id, noteText); setEditingNote(null) } }}
                  autoFocus
                  placeholder="e.g. Paid by Kurt Jensen, owes $10..."
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-masters-green min-w-0"
                />
                <button onClick={() => { savePaymentNote(entry.id, noteText); setEditingNote(null) }}
                  className="px-2.5 py-1.5 bg-masters-green text-white rounded-lg text-xs font-semibold flex-shrink-0">Save</button>
                {entry.paymentNote && (
                  <button onClick={() => { savePaymentNote(entry.id, ''); setEditingNote(null) }}
                    className="px-2 py-1.5 text-xs text-red-400 hover:text-red-600 flex-shrink-0">Clear</button>
                )}
              </div>
            )}
          </div>
          )
        })}
        {filtered.length === 0 && (
          <p className="text-center text-gray-400 py-8 text-sm">
            {unpaidFilter ? 'Everyone has paid! 🎉' : 'No entries yet'}
          </p>
        )}
      </div>
    </div>
  )
}

// ─── EDIT ROSTER MODAL ────────────────────────────────────────────────────────
function EditRosterModal({ entry, groups, onClose }) {
  const allGolfers = groups.flatMap(g => g.golfers || [])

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
            <p className="text-xs text-gray-400 mt-0.5">Edit roster picks</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1"><X size={18} /></button>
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
function RostersTab({ entries, profiles }) {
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
          <Search size={14} className="absolute left-3 top-3 text-gray-400" />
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
            if (emails.length === 0) { alert('No email addresses found for incomplete rosters'); return }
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
                <span className="text-gray-300 flex-shrink-0 text-sm">·</span>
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
                  onClick={() => {
                    if (confirm(`Edit roster for "${entry.entryName || 'this entry'}"? This will change the user's picks.`)) {
                      setEditingRoster(entry)
                    }
                  }}
                  className="flex-shrink-0 p-1 text-gray-300 hover:text-masters-green transition-colors ml-auto"
                  title="Edit picks">
                  <Edit2 size={13} />
                </button>
                {/* Delete roster button */}
                <button
                  onClick={async () => {
                    const prof = profileMap[entry.userId] || {}
                    const owner = [prof.firstName, prof.lastName].filter(Boolean).join(' ') || entry.userId?.slice(0,8)
                    if (!confirm(`Delete "${entry.entryName || 'Unnamed'}" by ${owner}?\n\nThis permanently removes the entry and all picks.`)) return
                    try {
                      await deleteDoc(doc(db, 'entries', entry.id))
                    } catch (err) {
                      alert('Delete failed: ' + err.message)
                    }
                  }}
                  className="flex-shrink-0 p-1 text-gray-300 hover:text-red-500 transition-colors"
                  title="Delete entry">
                  <Trash2 size={13} />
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
                      return <span key={id} className="text-gray-400">{name}{' · '}</span>
                    })}
                  </p>
                : <p className="text-xs text-orange-400 font-medium">No picks made yet</p>
              }
            </div>
          )
        })}
        {filtered.length === 0 && <p className="text-center text-gray-400 py-8 text-sm">No entries yet</p>}
      </div>
    </div>
  )
}


// ─── PAYOUT BREAKDOWN ─────────────────────────────────────────────────────────
function PayoutBreakdown({ form, setForm, entries }) {
  const totalEntries = entries.length
  const entryFee = parseFloat(form.entryFee) || 0
  const topPercent = parseInt(form.topPercentPaid) || 10
  const prizePool = entryFee * totalEntries

  // numPaidBase = 10% default, but user can add extra spots on top
  const numPaidBase = Math.max(1, Math.ceil(totalEntries * (topPercent / 100)))

  // splits array drives how many rows show — starts at numPaidBase entries
  const initSplits = () => {
    const saved = form.payoutSplits
    if (saved && saved.length > 0) return saved
    // Auto-generate sensible defaults based on numPaidBase
    if (numPaidBase === 1) return [100]
    if (numPaidBase === 2) return [60, 40]
    if (numPaidBase === 3) return [50, 30, 20]
    // For larger fields, spread evenly with top-heavy weighting
    const total = numPaidBase
    const base = Array.from({ length: total }, (_, i) => Math.max(1, Math.round((total - i) / ((total * (total + 1)) / 2) * 100)))
    const sum = base.reduce((s, v) => s + v, 0)
    base[0] += 100 - sum // fix rounding
    return base
  }

  const [splits, setSplits] = useState(initSplits)
  const numPaid = splits.length // actual number of paid spots (can exceed numPaidBase)

  const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)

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
          <p className="text-xs text-gray-400">Entries</p>
        </div>
        <div className="bg-masters-gold/10 rounded-xl p-2.5 text-center border border-masters-gold/20">
          <p className="text-lg font-bold text-masters-dark">${prizePool.toLocaleString()}</p>
          <p className="text-xs text-gray-400">Prize Pool</p>
        </div>
        <div className="bg-blue-50 rounded-xl p-2.5 text-center border border-blue-100">
          <p className="text-lg font-bold text-blue-600">{splits.length}</p>
          <p className="text-xs text-gray-400">Paid spots</p>
        </div>
      </div>

      {/* Payout breakdown */}
      {prizePool > 0 && numPaid > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-gray-500 tracking-wider">Payout Breakdown</p>
            <p className="text-xs text-gray-400">Edit % or $ — both update together</p>
          </div>
          <div className="space-y-2 mb-3">
            {splits.map((pct, i) => {
              const amount = splitSum > 0 ? Math.round(((parseFloat(pct)||0) / splitSum) * prizePool) : 0
              return (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-masters-dark w-7 flex-shrink-0">{ordinal(i + 1)}</span>
                  <div className="flex-1 bg-gray-100 rounded-full h-2 relative overflow-hidden">
                    <div className="h-2 rounded-full bg-masters-green transition-all"
                      style={{ width: `${splitSum > 0 ? (pct / splitSum) * 100 : 0}%` }} />
                  </div>
                  <input type="number" value={pct === 0 ? '' : pct} min="0" max="100"
                    placeholder="0"
                    onChange={e => updateSplit(i, e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                    className="w-12 text-xs text-center border border-gray-200 rounded-lg py-1 focus:outline-none focus:ring-1 focus:ring-masters-green" />
                  <span className="text-xs text-gray-400 flex-shrink-0">%</span>
                  <span className="text-xs text-gray-300 flex-shrink-0">/</span>
                  <span className="text-xs text-gray-400 flex-shrink-0">$</span>
                  <input type="number" value={amount === 0 ? '' : amount} min="0"
                    placeholder="0"
                    onChange={e => {
                      // Convert $ amount back to % and update
                      const dollarVal = parseFloat(e.target.value) || 0
                      if (prizePool > 0) {
                        const newPct = (dollarVal / prizePool) * splitSum
                        updateSplit(i, Math.round(newPct * 10) / 10)
                      }
                    }}
                    className="w-14 text-xs text-center border border-gray-200 rounded-lg py-1 focus:outline-none focus:ring-1 focus:ring-masters-green" />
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
            <span className={`text-xs font-semibold ${Math.abs(splitSum - 100) < 0.5 ? 'text-masters-green' : 'text-orange-500'}`}>
              Total: {splitSum.toFixed(1)}%
              {Math.abs(splitSum - 100) > 0.5 ? ' — adjust to reach 100%' : ' ✓'}
            </span>
            <button onClick={addSplit}
              className="flex items-center gap-1 text-xs font-semibold text-masters-green hover:text-masters-dark border border-masters-green/30 hover:border-masters-green px-2.5 py-1.5 rounded-lg transition-colors">
              <Plus size={12} /> Add Paid Spot
            </button>
          </div>
        </div>
      )}

      {prizePool === 0 && (
        <p className="text-xs text-gray-400 text-center py-2">Enter entry fee to see payout breakdown</p>
      )}
    </div>
  )
}

// ─── GREEN JACKETS EDITOR ────────────────────────────────────────────────────
function GreenJacketsEditor() {
  const [winners, setWinners] = useState([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')
  const [newYear, setNewYear] = useState(new Date().getFullYear())
  const [newEmail, setNewEmail] = useState('')
  const [saving, setSaving] = useState(false)
  const [editingIdx, setEditingIdx] = useState(null)
  const [editForm, setEditForm] = useState({ name: '', year: '', email: '' })

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'history', 'greenJackets'), snap => {
      if (snap.exists()) {
        setWinners((snap.data().winners || []).sort((a, b) => b.year - a.year))
      }
      setLoading(false)
    })
    return unsub
  }, [])

  const persist = async (updated) => {
    setSaving(true)
    try {
      await setDoc(doc(db, 'history', 'greenJackets'), { winners: updated })
    } catch (err) {
      alert('Save failed: ' + err.message)
    }
    setSaving(false)
  }

  const addWinner = async () => {
    if (!newName.trim() || !newYear) return
    const entry = { name: newName.trim(), year: parseInt(newYear) }
    if (newEmail.trim()) entry.email = newEmail.trim().toLowerCase()
    const updated = [...winners, entry].sort((a, b) => b.year - a.year)
    await persist(updated)
    setNewName('')
    setNewEmail('')
  }

  const removeWinner = async (idx) => {
    const w = winners[idx]
    if (!confirm(`Remove ${w.name} (${w.year})?`)) return
    const updated = winners.filter((_, i) => i !== idx)
    await persist(updated)
  }

  const startEdit = (idx) => {
    const w = winners[idx]
    setEditForm({ name: w.name, year: String(w.year), email: w.email || '' })
    setEditingIdx(idx)
  }

  const saveEdit = async () => {
    if (!editForm.name.trim() || !editForm.year) return
    const updated = winners.map((w, i) => {
      if (i !== editingIdx) return w
      const entry = { name: editForm.name.trim(), year: parseInt(editForm.year) }
      if (editForm.email.trim()) entry.email = editForm.email.trim().toLowerCase()
      return entry
    }).sort((a, b) => b.year - a.year)
    await persist(updated)
    setEditingIdx(null)
  }

  return (
    <div className="bg-white rounded-2xl border border-masters-light p-4">
      <div className="flex items-center gap-2 mb-3">
        <img src="/favicon-96x96.png" alt="jacket" className="w-5 h-5" />
        <p className="text-xs font-bold text-gray-500 tracking-wider">Past Champions</p>
      </div>
      {loading ? (
        <div className="flex justify-center py-4"><div className="w-6 h-6 border-2 border-masters-green border-t-transparent rounded-full animate-spin" /></div>
      ) : (
        <>
          {winners.length > 0 && (
            <div className="space-y-1.5 mb-3">
              {winners.map((w, i) => (
                editingIdx === i ? (
                  <div key={`${w.year}-${w.name}-edit`} className="rounded-lg border border-masters-green/30 bg-masters-green/5 p-2.5 space-y-2">
                    <div className="flex gap-2">
                      <input value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                        placeholder="Name" className="flex-1 px-2.5 py-1.5 text-sm rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-masters-green min-w-0" />
                      <input type="number" value={editForm.year} onChange={e => setEditForm(f => ({ ...f, year: e.target.value }))}
                        className="w-16 px-2 py-1.5 text-sm text-center rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-masters-green" />
                    </div>
                    <div className="flex gap-2">
                      <input type="email" value={editForm.email} onChange={e => setEditForm(f => ({ ...f, email: e.target.value }))}
                        onKeyDown={e => e.key === 'Enter' && saveEdit()}
                        placeholder="Email (optional)" className="flex-1 px-2.5 py-1.5 text-sm rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-masters-green min-w-0" />
                      <button onClick={saveEdit} disabled={saving}
                        className="px-3 py-1.5 bg-masters-green text-white rounded-lg text-xs font-semibold disabled:opacity-50">Save</button>
                      <button onClick={() => setEditingIdx(null)}
                        className="px-2 py-1.5 text-xs text-gray-500 hover:text-gray-700">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div key={`${w.year}-${w.name}`} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-masters-green/5">
                    <span className="text-xs font-bold text-masters-dark/40 w-10">{w.year}</span>
                    <button onClick={() => startEdit(i)} className="flex-1 min-w-0 text-left hover:bg-masters-green/10 rounded-lg px-1 -mx-1 transition-colors">
                      <span className="text-sm font-semibold text-masters-dark truncate block">{w.name}</span>
                      {w.email
                        ? <span className="text-xs text-gray-400 truncate block">{w.email}</span>
                        : <span className="text-xs text-gray-300 italic block">tap to add email</span>
                      }
                    </button>
                    <button onClick={() => removeWinner(i)}
                      className="text-gray-300 hover:text-red-500 flex-shrink-0 transition-colors">
                      <X size={13} />
                    </button>
                  </div>
                )
              ))}
            </div>
          )}
          {winners.length === 0 && <p className="text-xs text-gray-400 mb-3">No past champions added yet</p>}
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="Winner name"
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50 min-w-0"
              />
              <input
                type="number"
                value={newYear}
                onChange={e => setNewYear(e.target.value)}
                className="w-16 px-2 py-2 text-sm text-center rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                value={newEmail}
                onChange={e => setNewEmail(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addWinner()}
                placeholder="Email (optional)"
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50 min-w-0"
              />
              <button onClick={addWinner} disabled={saving || !newName.trim()}
                className="px-3 py-2 bg-masters-green text-white rounded-xl font-semibold text-sm hover:bg-masters-dark transition-colors disabled:opacity-50 flex-shrink-0">
                {saving ? '…' : '+ Add'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ─── SETTINGS TAB ─────────────────────────────────────────────────────────────
function SetupTab({ settings, entries }) {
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

  const saveNow = async (updatedForm) => {
    setSaving(true)
    await setDoc(doc(db, 'settings', 'tournament'), { ...updatedForm, updatedAt: serverTimestamp() }, { merge: true })
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const save = () => saveNow(form)

  const handleToggle = (field, activeColor) => {
    const currentVal = form[field]
    // Turning off a live toggle — confirm first
    if (currentVal) {
      const labels = { isActive: 'Tournament Active', isLocked: 'Lock Rosters' }
      const warnings = {
        isActive: 'Turn off "Tournament Active"? This will hide picks and stats from all users.',
        isLocked: 'Unlock rosters? This will allow entrants to change their picks again.',
      }
      if (!confirm(warnings[field] || `Turn off "${labels[field] || field}"?`)) return
    }
    const next = { ...form, [field]: !currentVal }
    setForm(next)
    saveNow(next)
  }

  const Toggle = ({ field, label, desc, activeColor = '#1a5c38' }) => (
    <div style={{display:'flex', alignItems:'flex-start', justifyContent:'space-between', padding:'12px 0', borderBottom:'1px solid #f9fafb', gap:'12px', width:'100%', boxSizing:'border-box'}}>
      <div style={{minWidth:0, flex:1}}>
        <p className="text-sm font-medium text-gray-700">{label}</p>
        {desc && <p className="text-xs text-gray-400 mt-0.5">{desc}</p>}
      </div>
      <button onClick={() => handleToggle(field, activeColor)}
        style={{width:'48px', height:'24px', borderRadius:'9999px', backgroundColor: form[field] ? activeColor : '#e5e7eb', position:'relative', flexShrink:0, marginTop:'2px', border:'none', cursor:'pointer', transition:'background-color 0.2s'}}>
        <span style={{position:'absolute', top:'2px', width:'20px', height:'20px', backgroundColor:'white', borderRadius:'9999px', boxShadow:'0 1px 3px rgba(0,0,0,0.2)', transition:'transform 0.2s', transform: form[field] ? 'translateX(26px)' : 'translateX(2px)', display:'block'}} />
      </button>
    </div>
  )

  return (
    <div className="space-y-4">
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
            <p className="text-xs text-gray-400 mt-1">e.g. 6 = best 6 of 7, or 7 = best 7 of 8</p>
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
            <p className="text-xs text-gray-400">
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

      {/* Past champions */}
      <GreenJacketsEditor />

      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
        <p className="text-sm font-semibold text-amber-700 mb-1">To grant admin access</p>
        <p className="text-xs text-amber-600">Firebase Console → Firestore → profiles → find your user doc → add field <span className="font-mono bg-amber-100 px-1 rounded">isAdmin: true</span></p>
      </div>

      <button onClick={save} disabled={saving}
        className="w-full bg-masters-green text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
        {saved ? <><CheckCircle size={16} /> Saved!</> : saving ? 'Saving...' : <><Save size={16} /> Save Settings</>}
      </button>

      {/* Reset for new tournament */}
      <ResetTournamentCard />
    </div>
  )
}

function ResetTournamentCard() {
  const [resetting, setResetting] = useState(false)
  const [done, setDone] = useState(false)

  const handleReset = async () => {
    if (!confirm('Reset for new tournament?\n\nThis will:\n• Clear all golfer scores\n• Clear all entries & picks\n• Clear group data\n• Reset sync metadata\n• Reset tournament settings\n\nProfiles, player database (headshots), history, and payout settings are preserved.')) return
    if (!confirm('Are you sure? This cannot be undone.')) return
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
      await setDoc(doc(db, 'settings', 'groups'), { groups: [] })

      // Clear legacy hasPaid on profiles (payment tracking now lives on entries, which are deleted above)
      const profilesSnap = await getDocs(collection(db, 'profiles'))
      batch = writeBatch(db)
      count = 0
      profilesSnap.forEach(d => {
        if (d.data().hasPaid || d.data().paymentType) {
          batch.update(d.ref, { hasPaid: false, paymentType: '', paymentMethod: '', paymentDate: null, paidAt: null })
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
      alert('Reset failed: ' + err.message)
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

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function AdminPanel() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState('Payments')
  const [entries, setEntries] = useState([])
  const [profiles, setProfiles] = useState([])
  const [settings, setSettings] = useState({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const unsubEntries = onSnapshot(collection(db, 'entries'), async snap => {
      const raw = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      // Enrich with profile names
      const profSnap = await getDocs(collection(db, 'profiles'))
      const profMap = {}
      profSnap.forEach(d => { profMap[d.id] = d.data() })
      setEntries(raw.map(e => ({
        ...e,
        firstName: profMap[e.userId]?.firstName,
        lastName: profMap[e.userId]?.lastName
      })))
      setLoading(false)
    })
    const unsubProfiles = onSnapshot(collection(db, 'profiles'), snap => {
      setProfiles(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
    })
    return () => { unsubEntries(); unsubProfiles(); unsubSettings() }
  }, [])

  if (!profile?.isAdmin) return (
    <div className="text-center py-20">
      <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
        <X size={24} className="text-red-400" />
      </div>
      <p className="text-gray-500 font-medium">Admin access required</p>
    </div>
  )

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const handleGoLive = async () => {
    const isLive = settings.isActive && settings.isLocked
    const msg = isLive
      ? 'Turn off Go Live? This will hide picks/stats and unlock rosters.'
      : 'Go Live? This will lock rosters, reveal picks/stats to all users, and enable score syncing.'
    if (!confirm(msg)) return
    await setDoc(doc(db, 'settings', 'tournament'), {
      isActive: !isLive,
      isLocked: !isLive,
      liveScoring: !isLive,
    }, { merge: true })
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl text-white">Admin Panel</h2>
          <div className="flex items-center gap-2.5">
            {/* Go Live toggle — locks rosters + reveals scores + enables sync */}
            <button onClick={handleGoLive}
              className="flex items-center gap-2 group">
              <span className={`text-xs font-bold tracking-wider transition-colors ${settings.isActive ? 'text-masters-gold' : 'text-white/50 group-hover:text-white/80'}`}>
                {settings.isActive ? '● LIVE' : 'Go Live'}
              </span>
              <div className={`relative w-10 h-5 rounded-full transition-colors ${settings.isActive ? 'bg-masters-green' : 'bg-white/15'}`}>
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.isActive ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </div>
            </button>
          </div>
        </div>
      </div>

      <div className="flex gap-1 bg-masters-dark/40 rounded-xl p-1 mb-5 overflow-x-auto scrollbar-hide border border-white/10">
        {tabs.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap px-1
              ${activeTab === tab
                ? 'bg-masters-green text-white shadow-md'
                : 'text-white/40 hover:text-white/70'}`}>
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Groups' && <GroupsTab />}
      {activeTab === 'Setup' && <SetupTab settings={settings} entries={entries} />}
      {activeTab === 'Payments' && <PaymentsTab profiles={profiles.filter(p => entries.some(e => e.userId === p.id))} entries={entries} />}
      {activeTab === 'Rosters' && <RostersTab entries={entries} profiles={profiles} />}
    </div>
  )
}