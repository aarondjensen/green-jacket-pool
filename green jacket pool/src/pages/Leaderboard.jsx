import { useState, useEffect, useMemo } from 'react'
import { db, doc, collection, onSnapshot, setDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, X, Clock, Users } from 'lucide-react'

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtScore = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}
const scoreColor = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'text-gray-700'
  return n < 0 ? 'text-red-700' : 'text-blue-700'
}

// Normalize name for fuzzy matching — strips accents, punctuation, lowercase
const normalizeName = (name) =>
  (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/gi, '')
    .toLowerCase()
    .trim()

// Match a golfer name from groups to a score from ESPN
// Tries: exact normalized full name, exact normalized last name, partial match
const findScore = (golferName, scoreMap) => {
  const norm = normalizeName(golferName)
  // Try full name match first
  if (scoreMap[norm]) return scoreMap[norm]
  // Try last name only
  const lastName = norm.split(' ').slice(-1)[0]
  if (scoreMap[lastName]) return scoreMap[lastName]
  // Try partial — golfer name contained in ESPN name or vice versa
  for (const [key, val] of Object.entries(scoreMap)) {
    if (key.includes(norm) || norm.includes(key)) return val
    // Last name substring match
    if (key.includes(lastName) && lastName.length > 3) return val
  }
  return null
}

// Compute a team's score from golfer picks + raw ESPN scores
const computeTeamScore = (golferIds, groups, scoreMap, countingCount, worstMadeCutScore = 0) => {
  if (!golferIds || golferIds.length === 0) return { score: 0, players: [] }

  const allGroupGolfers = (groups || []).flatMap(g => g.golfers || [])

  const players = golferIds.map(id => {
    const golfer = allGroupGolfers.find(g => g.id === id)
    if (!golfer) return null
    const espnScore = findScore(golfer.name, scoreMap)
    return {
      id,
      name: golfer.name,
      lastName: golfer.name.split(' ').slice(-1)[0],
      totalScore: espnScore?.totalScore ?? 0,
      position: espnScore?.position || '-',
      thru: espnScore?.thru || '-',
      isCut: espnScore?.isCut || false,
      isWD: espnScore?.isWD || false,
    }
  }).filter(Boolean).sort((a, b) => a.totalScore - b.totalScore)

  const counting = players.slice(0, countingCount)

  // Missed cut penalty: if a counting golfer missed the cut, use worstMadeCutScore + 1
  const cutPenalty = worstMadeCutScore + 1
  const score = counting.reduce((sum, p) => {
    const effectiveScore = (p.isCut || p.isWD) ? cutPenalty : p.totalScore
    return sum + effectiveScore
  }, 0)

  // Attach effectiveScore so TeamCard can show the penalty
  const playersWithEffective = players.map((p, i) => ({
    ...p,
    effectiveScore: i < countingCount && (p.isCut || p.isWD) ? cutPenalty : p.totalScore,
    penalized: i < countingCount && (p.isCut || p.isWD),
  }))

  return { score, players: playersWithEffective }
}

// ─── Team Card Modal ──────────────────────────────────────────────────────────
function TeamCard({ entry, onClose, countingCount, settings }) {
  const players = entry.players || []
  const counting = players.slice(0, countingCount)
  const dropped = players.slice(countingCount)

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4" onClick={onClose}>
      <div className="bg-masters-board w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] overflow-y-auto border border-masters-board-border" onClick={e => e.stopPropagation()}>
        <div className="bg-masters-dark px-6 py-4 flex items-center justify-between sticky top-0">
          <div>
            <h3 className="font-display text-white text-lg leading-tight">{entry.entryName}</h3>
            <div className="flex items-center gap-3 mt-0.5">
              <span className={`text-xl font-bold font-display ${scoreColor(entry.score)}`}>
                {fmtScore(entry.score)}
              </span>
              <span className="text-white/40 text-sm">Rank {entry.rank}</span>
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white p-1"><X size={20} /></button>
        </div>

        <div className="p-4">
          {(!settingsLoaded || !settings?.isActive) ? (
            <div className="text-center py-8">
              <p className="text-masters-dark/50 font-medium text-sm">Picks are hidden</p>
              <p className="text-xs text-masters-dark/30 mt-1">Player selections will be revealed when the tournament begins</p>
            </div>
          ) : (
          <>
          <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-widest mb-2">
            Counting (best {countingCount})
          </p>
          <div className="space-y-1.5 mb-4">
            {counting.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-4">No picks yet</p>
            )}
            {counting.map((p, i) => (
              <div key={p.id} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border ${p.penalized ? 'bg-orange-50 border-orange-200' : 'bg-white border-masters-board-border'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 ${p.penalized ? 'bg-orange-300' : 'bg-masters-green'}`}>
                  <span className="text-white text-xs font-bold">{i + 1}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-masters-dark text-sm">{p.name}</p>
                  {p.penalized
                    ? <p className="text-xs text-orange-500 font-medium">Missed cut · penalty applied</p>
                    : p.position && p.position !== '-'
                      ? <p className="text-xs text-gray-400">{p.position} • Thru {p.thru}</p>
                      : null
                  }
                </div>
                <div className="text-right flex-shrink-0">
                  {p.penalized ? (
                    <>
                      <span className="text-xs text-gray-400 line-through block leading-none">{fmtScore(p.totalScore)}</span>
                      <span className="font-bold text-sm text-orange-500">{fmtScore(p.effectiveScore)}</span>
                    </>
                  ) : (
                    <span className={`font-bold text-sm ${scoreColor(p.totalScore)}`}>{fmtScore(p.totalScore)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {dropped.length > 0 && (
            <>
              <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-widest mb-2">Dropped</p>
              <div className="space-y-1.5">
                {dropped.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-3 py-2 bg-gray-50 rounded-xl opacity-55">
                    <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                      <X size={10} className="text-gray-400" />
                    </div>
                    <p className="flex-1 text-gray-500 text-sm">{p.name}</p>
                    <span className={`font-bold text-sm ${p.isCut ? 'text-gray-400' : scoreColor(p.totalScore)}`}>
                      {p.isCut ? 'CUT' : fmtScore(p.totalScore)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  )
}

// Small green jacket icon for past winners
const GreenJacket = () => (
  <img src="/favicon-96x96.png" alt="Past Winner" className="w-4 h-4 flex-shrink-0" />
)

// ─── Main Leaderboard ─────────────────────────────────────────────────────────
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
  const [selectedEntry, setSelectedEntry] = useState(null)
  const [showSearch, setShowSearch] = useState(false)
  const [loading, setLoading] = useState(true)
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  // Realtime listeners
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

  // Build normalized score lookup map from ESPN data
  const scoreMap = useMemo(() => {
    const map = {}
    rawScores.forEach(s => {
      if (s.normalizedFullName) map[s.normalizedFullName] = s
      if (s.normalizedLastName) map[s.normalizedLastName] = s
      // Also index by first+last initial combos for edge cases
      if (s.fullName) {
        const parts = normalizeName(s.fullName).split(' ')
        if (parts.length >= 2) {
          // "si woo kim" → also index as "sw kim"
          const initials = parts.slice(0, -1).map(p => p[0]).join('')
          const lastName = parts[parts.length - 1]
          map[`${initials} ${lastName}`] = s
          map[`${initials}${lastName}`] = s
        }
      }
    })
    return map
  }, [rawScores])

  // Worst score among golfers who made the cut — used for missed cut penalty
  const worstMadeCutScore = useMemo(() => {
    const madeCut = rawScores.filter(s => !s.isCut && !s.isWD && s.totalScore !== undefined)
    if (madeCut.length === 0) return 0
    return Math.max(...madeCut.map(s => s.totalScore))
  }, [rawScores])

  const countingCount = settings.countingPlayers || 6
  // Drive prizeCount from the actual number of payout splits configured in admin
  const prizeCount = settings.payoutSplits?.length || Math.max(1, Math.ceil(entries.length * ((settings.topPercentPaid || 10) / 100)))

  // Compute full ranked leaderboard
  const rankedEntries = useMemo(() => {
    const computed = entries.map(entry => {
      const { score, players } = computeTeamScore(entry.golferIds, groups, scoreMap, countingCount, worstMadeCutScore)
      return { ...entry, score, players }
    }).sort((a, b) => a.score - b.score)

    // Assign ranks handling ties
    let rank = 1
    return computed.map((e, i) => {
      if (i > 0 && e.score !== computed[i - 1].score) rank = i + 1
      return { ...e, rank }
    })
  }, [entries, groups, scoreMap, countingCount])

  // Payout amounts per rank — handles ties by splitting equally
  const payoutByRank = useMemo(() => {
    const splits = settings.payoutSplits
    const entryFee = parseFloat(settings.entryFee) || 0
    const totalEntries = entries.length
    const prizePool = entryFee * totalEntries
    if (!splits || splits.length === 0 || prizePool === 0) return {}
    const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)
    if (splitSum === 0) return {}

    // Base amounts per position
    const baseAmounts = {}
    splits.forEach((pct, i) => {
      baseAmounts[i + 1] = ((parseFloat(pct) || 0) / splitSum) * prizePool
    })

    // Find ties and split combined prize equally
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


      {/* Empty state */}
      {rankedEntries.length === 0 ? (
        <div className="text-center py-16 text-white/30">
          <Users size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-display text-lg">No entries yet</p>
          <p className="text-xs mt-1">Leaderboard will appear once entrants pick their teams</p>
        </div>
      ) : (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          {/* Column headers — Pos | Total | Team (with inline search) */}
          <div className="grid grid-cols-12 gap-0 bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 tracking-widest">
            <div className="col-span-1 text-center flex-shrink-0">Pos</div>
            <div className="col-span-8 flex items-center gap-1.5 pl-1 min-w-0">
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

            return (
              <div key={entry.id}>
                {isFirstNonFav && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-dark/10 border-y border-masters-board-border">
                    <div className="flex-1 h-px bg-masters-board-border" />
                    <span className="text-xs font-bold text-masters-dark/40 tracking-widest">All Teams</span>
                    <div className="flex-1 h-px bg-masters-board-border" />
                  </div>
                )}

                <div
                  onClick={() => setSelectedEntry(entry)}
                  className={`grid grid-cols-12 gap-0 px-3 py-3 cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border last:border-0
                    ${isEven ? 'bg-white/60' : 'bg-masters-board'}
                    ${isFav ? 'bg-masters-gold/15 border-l-2 border-l-masters-green' : ''}`}
                >
                  <div className="col-span-1 flex flex-col items-center justify-center gap-0.5 flex-shrink-0">
                    <span className={`text-sm font-bold leading-none ${rankNum <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                      {(() => {
                        const tieCount = rankedEntries.filter(e => parseInt(e.rank) === rankNum).length
                        return tieCount > 1 ? `T${rankNum}` : `${rankNum}`
                      })()}
                    </span>
                    {inPrize && payoutByRank[rankNum] ? (
                      <span className="font-bold text-masters-green leading-none" style={{fontSize:'9px'}}>
                        ${payoutByRank[rankNum].toLocaleString()}
                      </span>
                    ) : null}
                  </div>

                  <div className="col-span-8 pl-1 flex items-center gap-1.5 min-w-0">
                    <button onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                      className={`p-0.5 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/20 hover:text-masters-green'}`}>
                      <Star size={13} className={isFav ? 'fill-masters-green' : ''} />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 leading-tight">
                        <p className="font-bold text-masters-dark text-sm truncate">{entry.entryName}</p>
                        {profileMap[entry.userId]?.isPastWinner && <GreenJacket />}
                      </div>
                      {(settingsLoaded && settings?.isActive) ? (
                        <p className="text-xs text-masters-dark/50 mt-0.5 truncate">
                          {(entry.players || []).slice(0, countingCount).map(p => {
                            const notStarted = !p.isCut && !p.isWD && p.thru && p.thru !== '-' && p.thru !== 'F' && !/^\d+$/.test(p.thru)
                            const display = notStarted ? p.thru : fmtScore(p.totalScore)
                            return `${p.lastName} (${display})`
                          }).join(', ')}
                        </p>
                      ) : (
                        <p className="text-xs text-masters-dark/30 mt-0.5 italic">Picks hidden until tournament starts</p>
                      )}
                    </div>
                  </div>

                  <div className="col-span-3 flex items-center justify-center flex-shrink-0">
                    <span className={`text-lg font-bold font-display ${scoreColor(entry.score)}`}>
                      {fmtScore(entry.score)}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {selectedEntry && (
        <TeamCard entry={selectedEntry} onClose={() => setSelectedEntry(null)} countingCount={countingCount} settings={settings} />
      )}
    </div>
  )
}
