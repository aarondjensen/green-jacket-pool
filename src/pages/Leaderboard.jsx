import { useState, useEffect, useMemo } from 'react'
import { db, doc, collection, onSnapshot, setDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, Clock, Users } from 'lucide-react'

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtScore = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}
const scoreColor = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'text-gray-700'
  return n < 0 ? 'text-red-700' : 'text-gray-800'
}

const normalizeName = (name) =>
  (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/gi, '')
    .toLowerCase()
    .trim()

const findScore = (golferName, scoreMap) => {
  const norm = normalizeName(golferName)
  if (scoreMap[norm]) return scoreMap[norm]
  const lastName = norm.split(' ').slice(-1)[0]
  if (scoreMap[lastName]) return scoreMap[lastName]
  for (const [key, val] of Object.entries(scoreMap)) {
    if (key.includes(norm) || norm.includes(key)) return val
    if (key.includes(lastName) && lastName.length > 3) return val
  }
  return null
}

const computeTeamScore = (golferIds, groups, scoreMap, countingCount, worstRoundScores = {}) => {
  if (!golferIds || golferIds.length === 0) return { score: 0, players: [] }

  const allGroupGolfers = (groups || []).flatMap(g => g.golfers || [])

  const mcEffectiveScore = (s) => {
    if (!s) return 0
    const { isCut, isWD } = s
    if (!isCut && !isWD) return s.totalScore ?? 0
    let score = s.totalScore ?? 0
    if (worstRoundScores.rd3 !== null && worstRoundScores.rd3 !== undefined) score += worstRoundScores.rd3 + 1
    if (worstRoundScores.rd4 !== null && worstRoundScores.rd4 !== undefined) score += worstRoundScores.rd4 + 1
    return score
  }

  const players = golferIds.map(id => {
    const golfer = allGroupGolfers.find(g => g.id === id)
    if (!golfer) return null
    const espnScore = findScore(golfer.name, scoreMap)
    const isCut = espnScore?.isCut || false
    const isWD = espnScore?.isWD || false
    const totalScore = espnScore?.totalScore ?? 0
    const effectiveScore = mcEffectiveScore(espnScore ? { ...espnScore, isCut, isWD } : null)
    const thruVal = espnScore?.thru || '-'
    // hasStarted is written by AdminPanel sync once a player completes their first hole.
    // roundsPlayed is a count of completed ESPN linescores used as a fallback.
    const hasStarted = !!(espnScore?.hasStarted || (espnScore?.roundsPlayed ?? 0) > 0)
    return {
      id,
      name: golfer.name,
      lastName: golfer.name.split(' ').slice(-1)[0],
      totalScore,
      effectiveScore,
      position: espnScore?.position || '-',
      thru: thruVal,
      hasStarted,
      isCut,
      isWD,
    }
  }).filter(Boolean)
    .sort((a, b) => a.effectiveScore - b.effectiveScore)

  const counting = players.slice(0, countingCount)
  const score = counting.reduce((sum, p) => sum + p.effectiveScore, 0)

  const playersWithEffective = players.map((p, i) => ({
    ...p,
    penalized: i < countingCount && (p.isCut || p.isWD),
  }))

  return { score, players: playersWithEffective }
}

// Format MC/WD score label
const fmtGolferScore = (isCut, isWD, totalScore, effectiveScore) => {
  if (isCut) return effectiveScore !== undefined && effectiveScore !== totalScore
    ? `MC (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
    : 'MC'
  if (isWD) return effectiveScore !== undefined && effectiveScore !== totalScore
    ? `WD (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
    : 'WD'
  return fmtScore(totalScore)
}

const GreenJacket = () => (
  <img src="/favicon-96x96.png" alt="Past Winner" className="w-4 h-4 flex-shrink-0" />
)

export default function Leaderboard() {
  const { user } = useAuth()
  const [entries, setEntries] = useState([])
  const [rawScores, setRawScores] = useState([])
  const [groups, setGroups] = useState([])
  const [settings, setSettings] = useState({})
  const [syncMeta, setSyncMeta] = useState(null)
  const [favorites, setFavorites] = useState(new Set())
  const [profileMap, setProfileMap] = useState({})
  const [search, setSearch] = useState('')
  const [expandedEntryId, setExpandedEntryId] = useState(null)
  const [showSearch, setShowSearch] = useState(false)
  const [loading, setLoading] = useState(true)
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  useEffect(() => {
    const unsubEntries = onSnapshot(collection(db, 'entries'), snap => {
      setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      setLoading(false)
    })
    const unsubProfiles = onSnapshot(collection(db, 'profiles'), snap => {
      const map = {}
      snap.forEach(d => { map[d.id] = d.data() })
      setProfileMap(map)
    })
    const unsubScores = onSnapshot(collection(db, 'golferScores'), snap => {
      setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const unsubGroups = onSnapshot(doc(db, 'settings', 'groups'), snap => {
      if (snap.exists()) setGroups(snap.data().groups || [])
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
      setSettingsLoaded(true)
    })
    const unsubSync = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    return () => { unsubEntries(); unsubScores(); unsubGroups(); unsubSettings(); unsubSync(); unsubProfiles() }
  }, [])

  useEffect(() => {
    if (!user) return
    const unsub = onSnapshot(doc(db, 'profiles', user.uid), snap => {
      if (snap.exists()) setFavorites(new Set(snap.data().favorites || []))
    })
    return unsub
  }, [user])

  const scoreMap = useMemo(() => {
    const map = {}
    rawScores.forEach(s => {
      if (s.normalizedFullName) map[s.normalizedFullName] = s
      if (s.normalizedLastName) map[s.normalizedLastName] = s
      if (s.fullName) {
        const parts = normalizeName(s.fullName).split(' ')
        if (parts.length >= 2) {
          const initials = parts.slice(0, -1).map(p => p[0]).join('')
          const lastName = parts[parts.length - 1]
          map[`${initials} ${lastName}`] = s
          map[`${initials}${lastName}`] = s
        }
      }
    })
    return map
  }, [rawScores])

  const worstRoundScores = useMemo(() => {
    const fromMeta = {
      rd1: syncMeta?.worstRd1 ?? null,
      rd2: syncMeta?.worstRd2 ?? null,
      rd3: syncMeta?.worstRd3 ?? null,
      rd4: syncMeta?.worstRd4 ?? null,
    }
    const active = rawScores.filter(s => !s.isWD && !s.isCut)
    const liveWorst = (rdKey, laterRdKey) => {
      const played = active.filter(s =>
        s[rdKey] !== 0 ||
        (laterRdKey && s[laterRdKey] !== undefined && s[laterRdKey] !== 0)
      )
      if (played.length === 0) return null
      return Math.max(...played.map(s => s[rdKey]))
    }
    const rd3 = fromMeta.rd3 !== null ? fromMeta.rd3 : liveWorst('rd3', 'rd4')
    const rd4 = fromMeta.rd4 !== null ? fromMeta.rd4 : liveWorst('rd4', null)
    return { rd1: fromMeta.rd1, rd2: fromMeta.rd2, rd3, rd4 }
  }, [syncMeta, rawScores])

  const countingCount = settings.countingPlayers || 6
  const prizeCount = settings.payoutSplits?.length || Math.max(1, Math.ceil(entries.length * ((settings.topPercentPaid || 10) / 100)))

  const rankedEntries = useMemo(() => {
    const computed = entries.map(entry => {
      const { score, players } = computeTeamScore(entry.golferIds, groups, scoreMap, countingCount, worstRoundScores)
      return { ...entry, score, players }
    }).sort((a, b) => a.score - b.score)
    let rank = 1
    return computed.map((e, i) => {
      if (i > 0 && e.score !== computed[i - 1].score) rank = i + 1
      return { ...e, rank }
    })
  }, [entries, groups, scoreMap, countingCount])

  const payoutByRank = useMemo(() => {
    const splits = settings.payoutSplits
    const entryFee = parseFloat(settings.entryFee) || 0
    const totalEntries = entries.length
    const prizePool = entryFee * totalEntries
    if (!splits || splits.length === 0 || prizePool === 0) return {}
    const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)
    if (splitSum === 0) return {}
    const looksLikeDollars = prizePool > 0 && Math.abs(splitSum - prizePool) < prizePool * 0.5 && splitSum > 200
    const baseAmounts = {}
    splits.forEach((val, i) => {
      const v = parseFloat(val) || 0
      baseAmounts[i + 1] = looksLikeDollars ? v : (v / splitSum) * prizePool
    })
    const rankGroups = {}
    rankedEntries.forEach(e => {
      const r = parseInt(e.rank)
      if (!rankGroups[r]) rankGroups[r] = 0
      rankGroups[r]++
    })
    const map = {}
    Object.entries(rankGroups).forEach(([rank, tieCount]) => {
      const r = parseInt(rank)
      if (tieCount === 1) {
        if (baseAmounts[r]) map[r] = Math.round(baseAmounts[r])
      } else {
        let combined = 0
        for (let i = 0; i < tieCount; i++) combined += baseAmounts[r + i] || 0
        map[r] = Math.round(combined / tieCount)
      }
    })
    return map
  }, [settings, entries.length, rankedEntries])

  const toggleFavorite = async (entryId) => {
    if (!user) return
    const newFavs = new Set(favorites)
    if (newFavs.has(entryId)) newFavs.delete(entryId)
    else newFavs.add(entryId)
    setFavorites(newFavs)
    await setDoc(doc(db, 'profiles', user.uid), { favorites: [...newFavs] }, { merge: true })
  }

  const filtered = rankedEntries.filter(e => {
    const q = search.toLowerCase()
    return !q || e.entryName?.toLowerCase().includes(q) ||
      e.players?.some(p => p.name?.toLowerCase().includes(q) || p.lastName?.toLowerCase().includes(q))
  })

  const favEntries = filtered.filter(e => favorites.has(e.id))
  const otherEntries = filtered.filter(e => !favorites.has(e.id))
  const sorted = [...favEntries, ...otherEntries]

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">

      {rankedEntries.length === 0 ? (
        <div className="text-center py-16 text-white/30">
          <Users size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-display text-lg">No entries yet</p>
          <p className="text-xs mt-1">Leaderboard will appear once entrants pick their teams</p>
        </div>
      ) : (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          <div className="grid grid-cols-12 gap-0 bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 tracking-widest">
            <div className="col-span-1 text-center flex-shrink-0">Pos</div>
            <div className="col-span-2 text-center flex-shrink-0">$</div>
            <div className="col-span-6 flex items-center gap-1.5 pl-1 min-w-0">
              {!showSearch && <span>Team</span>}
              <button onClick={() => setShowSearch(s => !s)}
                className={`flex items-center gap-1 transition-colors flex-shrink-0 ${showSearch ? 'text-masters-gold' : 'text-white/40 hover:text-white/80'}`}>
                <Search size={12} />
              </button>
              {showSearch && (
                <input value={search} onChange={e => setSearch(e.target.value)} autoFocus
                  placeholder="Search..."
                  className="flex-1 min-w-0 bg-transparent border-b border-white/30 text-white placeholder-white/30 focus:outline-none focus:border-masters-gold/70 text-xs py-0.5" />
              )}
            </div>
            <div className="col-span-3 flex items-center justify-center flex-shrink-0">Total</div>
          </div>

          {favEntries.length > 0 && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-gold/10 border-b border-masters-board-border">
              <Star size={11} className="text-masters-green fill-masters-green" />
              <span className="text-xs font-bold text-masters-green tracking-widest">Favorites</span>
            </div>
          )}

          {sorted.map((entry, idx) => {
            const isFav = favorites.has(entry.id)
            const rankNum = parseInt(entry.rank)
            const inPrize = rankNum <= prizeCount
            const isFirstNonFav = idx === favEntries.length && favEntries.length > 0
            const isEven = idx % 2 === 0
            const prevEntry = sorted[idx - 1]
            const prevRankNum = prevEntry ? parseInt(prevEntry.rank) : null
            const isMoneyLine = prevEntry && prevRankNum <= prizeCount && rankNum > prizeCount

            return (
              <div key={entry.id}>
                {isFirstNonFav && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-dark/10 border-y border-masters-board-border">
                    <div className="flex-1 h-px bg-masters-board-border" />
                    <span className="text-xs font-bold text-masters-dark/40 tracking-widest">All Teams</span>
                    <div className="flex-1 h-px bg-masters-board-border" />
                  </div>
                )}

                {isMoneyLine && (
                  <div className="flex items-center gap-2 px-3 py-1 bg-masters-dark/5 border-y-2 border-masters-green/30">
                    <div className="flex-1 h-px bg-masters-green/20" />
                    <span className="text-xs font-bold text-masters-green/50 tracking-widest uppercase">Money Line</span>
                    <div className="flex-1 h-px bg-masters-green/20" />
                  </div>
                )}

                {(() => {
                  const isExpanded = expandedEntryId === entry.id
                  const allPlayers = (entry.players || []).slice(0, countingCount)
                  const counting = [...allPlayers].sort((a, b) => {
                    const aActive = a.isCut || a.isWD || a.thru === 'F' || /^\d+$/.test(a.thru)
                    const bActive = b.isCut || b.isWD || b.thru === 'F' || /^\d+$/.test(b.thru)
                    if (aActive && !bActive) return -1
                    if (!aActive && bActive) return 1
                    return a.effectiveScore - b.effectiveScore
                  })
                  const tieCount = rankedEntries.filter(e => parseInt(e.rank) === rankNum).length
                  const rankLabel = tieCount > 1 ? `T${rankNum}` : `${rankNum}`
                  const isFirst = rankNum === 1
                  return (
                  <>
                  <div
                    onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                    className={`grid grid-cols-12 gap-0 px-3 py-3 cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border relative
                      ${isExpanded ? '' : 'last:border-0'}
                      ${isEven ? 'bg-white/60' : 'bg-masters-board'}
                      ${isFav ? 'bg-masters-gold/15 border-l-2 border-l-masters-green' : ''}`}
                  >
                    <div className="col-span-1 flex-shrink-0 relative">
                      {isFirst && (
                        <img src="/favicon-96x96.png" alt=""
                          className="absolute pointer-events-none select-none"
                          style={{
                            left: '50%', top: '50%',
                            transform: 'translate(-50%, -50%)',
                            width: '2.5rem', height: '2.5rem',
                            objectFit: 'contain', opacity: 0.15,
                            filter: 'grayscale(20%)', zIndex: 0,
                          }} />
                      )}
                      <div className="flex items-center justify-center h-full" style={{zIndex:1, position:'relative'}}>
                        <span className={`text-sm font-bold leading-none ${rankNum <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                          {rankLabel}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-2 flex items-center justify-center flex-shrink-0">
                      {inPrize && payoutByRank[rankNum] ? (
                        <span className="font-bold text-masters-green text-xs">
                          ${payoutByRank[rankNum].toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-masters-dark/15 text-xs">—</span>
                      )}
                    </div>

                    <div className="col-span-6 pl-1 flex items-center gap-1.5 min-w-0">
                      <button onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                        className={`p-0.5 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/20 hover:text-masters-green'}`}>
                        <Star size={13} className={isFav ? 'fill-masters-green' : ''} />
                      </button>
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="font-bold text-masters-dark text-sm truncate leading-tight">{entry.entryName}</p>
                          {profileMap[entry.userId]?.isPastWinner && (
                            <span className="flex-shrink-0"><GreenJacket /></span>
                          )}
                        </div>
                        {(() => {
                          const prof = profileMap[entry.userId]
                          const first = prof?.firstName?.[0]
                          const last = prof?.lastName
                          const label = first && last ? `${first}. ${last}` : last || prof?.firstName || null
                          return label ? (
                            <p className="text-masters-dark/40 font-medium truncate leading-tight" style={{fontSize:'10px'}}>{label}</p>
                          ) : null
                        })()}
                      </div>
                    </div>

                    <div className="col-span-3 flex items-center justify-center flex-shrink-0">
                      <span className={`text-lg font-bold font-display ${scoreColor(entry.score)}`}>
                        {fmtScore(entry.score)}
                      </span>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className={`px-3 py-2.5 border-b border-masters-board-border ${isEven ? 'bg-white/60' : 'bg-masters-board'} ${isFav ? 'bg-masters-gold/15' : ''}`}>
                      {(!settingsLoaded || !settings?.isActive) ? (
                        <p className="text-xs text-masters-dark/30 italic text-center py-1">Picks hidden until tournament starts</p>
                      ) : counting.length === 0 ? (
                        <p className="text-xs text-gray-400 text-center py-1">No picks yet</p>
                      ) : (
                        <div className="flex w-full" style={{gap:'2px'}}>
                          {counting.map((p, i) => {
                            const isMC = p.isCut || p.isWD
                            const isInProgress = !isMC && /^\d+$/.test(p.thru)

                            // Show score for anyone who has started; nothing pre-tournament
                            const scoreDisplay = isMC
                              ? fmtGolferScore(p.isCut, p.isWD, p.totalScore, p.effectiveScore)
                              : p.hasStarted ? fmtScore(p.totalScore) : null

                            // Thru X (playing), F (done), tee time (between rounds), nothing (pre-tournament)
                            const subLabel = isMC ? null
                              : isInProgress ? `Thru ${p.thru}`
                              : p.thru === 'F' ? 'F'
                              : p.thru && p.thru !== '-' ? p.thru
                              : null

                            return (
                              <div key={p.id} className={`flex flex-col items-center text-center min-w-0 ${p.penalized ? 'opacity-70' : ''}`} style={{flex:'1 1 0', minWidth:0, maxWidth:`${Math.floor(100/counting.length)}%`}}>
                                <span className="text-masters-dark/70 font-semibold leading-tight w-full text-center overflow-hidden" style={{fontSize:'10px', display:'block', whiteSpace:'nowrap', textOverflow:'ellipsis'}}>
                                  {p.lastName}
                                </span>
                                {scoreDisplay !== null && (
                                  <span className={`font-bold leading-none w-full text-center overflow-hidden ${
                                    isMC ? 'text-gray-400'
                                    : p.totalScore < 0 ? 'text-red-400/80'
                                    : p.totalScore > 0 ? 'text-gray-800'
                                    : 'text-masters-dark/50'
                                  }`} style={{fontSize:'10px', display:'block', whiteSpace:'nowrap', textOverflow:'ellipsis'}}>
                                    {scoreDisplay}
                                  </span>
                                )}
                                {subLabel && (
                                  <span className="text-masters-dark/30 leading-none w-full text-center" style={{fontSize:'9px', display:'block', whiteSpace:'nowrap'}}>
                                    {subLabel}
                                  </span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  </>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}

    </div>
  )
}