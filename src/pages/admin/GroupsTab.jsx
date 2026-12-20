import { useState, useEffect } from 'react'
import { db, collection, doc, onSnapshot, setDoc, serverTimestamp, getDocs, writeBatch } from '../../lib/firebase'
import { useFeedback } from '../../components/Feedback'
import { Save, CheckCircle, Search, X, RefreshCw, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react'
import { groupsPayload } from '../../lib/golfUtils'
import { InitialsAvatar } from './shared'
import { PGA_EVENTS_2026, GOLF_DATA_URL } from './config'

// ─── GROUPS TAB ───────────────────────────────────────────────────────────────
export function GroupsTab() {
  const { toast, confirm } = useFeedback()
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

  // Player database — loaded from Firestore cache on mount
  const [espnField, setEspnField] = useState([])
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
          setEspnField(players.sort((a, b) => a.name.localeCompare(b.name)))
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
        `${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`,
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
      setEspnField(players)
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
        .replace(/^\d+[.)]\s*/, '')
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
      const cached = espnField.find(p => p.name.toLowerCase() === name.toLowerCase())
      return cached || { name, espnId: `manual_${i}`, headshot: '' }
    })
    setEspnField(merged)
    setPasteText('')
    setShowPaste(false)
    setEspnError(merged.some(p => !p.headshot) ? 'Use "Fetch Headshots" below to load photos' : '')
  }

  const persist = async (updatedGroups) => {
    await setDoc(doc(db, 'settings', 'groups'), groupsPayload(updatedGroups, { updatedAt: serverTimestamp() }))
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

  const deleteGroup = async (groupId) => {
    if (!(await confirm({ title: 'Delete group?', message: 'This deletes the group and all its golfers. Entries that picked them will show a missing pick.', confirmText: 'Delete', danger: true }))) return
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

  const unassigned = espnField.filter(p => !assignedNames.has(p.name))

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
            <p className="text-gray-500 font-medium mb-1">No groups yet</p>
            <p className="text-xs text-gray-500">Add a group to get started</p>
          </div>
        )}

        {groups.map((group) => {
          const isExpanded = expandedGroup === group.id
          const search = fieldSearch[group.id] || ''
          const filteredField = espnField.filter(p =>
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
                      <p className="text-xs text-gray-500 text-center py-3">No golfers yet</p>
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
                                    if (!idMatch) { toast('Could not find an ESPN ID in that URL. It should look like espn.com/golf/player/_/id/12345/…', 'error'); return }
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
                                  className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-orange-400 text-white rounded-full px-1 py-0 text-center shadow-sm" style={{fontSize:'11px', lineHeight: '14px'}}>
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
                  {(showGroupSearch === group.id || editingGroupGolfers === group.id || (isExpanded && espnField.length > 0 && editingGroupGolfers !== group.id)) && espnField.length > 0 ? (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 mb-1.5">Add from field ({unassigned.length} available)</p>
                      <div className="relative mb-2">
                        <Search size={12} className="absolute left-2.5 top-2.5 text-gray-500" />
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
                          <p className="text-xs text-gray-500 text-center py-3">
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
                          <p className="text-xs text-gray-500 text-center py-2">Search to narrow results</p>
                        )}
                      </div>
                    </div>
                  ) : showGroupSearch === group.id && espnField.length === 0 ? (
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
          {fieldSaveStatus === 'saving' && <span className="text-xs text-gray-500">Saving to database…</span>}
          {fieldSaveStatus === 'saved' && <span className="text-xs text-masters-green">✓ {espnField.length} players cached</span>}
          {fieldSaveStatus === '' && espnField.length > 0 && (
            <span className="text-xs text-gray-500">{espnField.length} players · {unassigned.length} unassigned</span>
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
                    const resp = await fetch(`${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`, { headers: { Accept: 'application/json' } })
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
                    await setDoc(doc(db, 'settings', 'groups'), groupsPayload(updatedGroups, { updatedAt: serverTimestamp() }))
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

        <p className="text-xs text-gray-500 mb-3">
          Fetching from ESPN saves headshots permanently — groups can be built any time without re-fetching.
        </p>

        {/* Field fetch — tournament dropdown connected to Setup tab */}
        <div className="flex gap-2 mb-3">
          <select
            id="groups-event-id"
            defaultValue={tournamentEventId || '401811940'}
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
            <p className="text-xs text-gray-500 mb-1.5">One name per line, or comma/tab separated. Headshots will be pulled from cache where available.</p>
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
        {espnField.length > 0 && espnField.some(p => !p.headshot || p.espnId?.startsWith('manual_')) && (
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
                      `${GOLF_DATA_URL}/api/v1/leaderboard?event=${eventId}&_=${Date.now()}`,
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
                    const updated = espnField.map(p => {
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

                    setEspnField(updated)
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
            <p className="text-xs text-gray-500 mt-1.5">
              {espnField.filter(p => !p.headshot || p.espnId?.startsWith('manual_')).length} players missing headshots · fetch from multiple events to cover more players
            </p>
          </div>
        )}
      </div>

      {/* Golfers synced to groups */}
    </div>
  )
}
