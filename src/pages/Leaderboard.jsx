import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { db, doc, collection, onSnapshot, setDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, Clock, Users, ChevronDown, ArrowUp } from 'lucide-react'
import {
  normalizeName, buildScoreMap, buildEspnIdMap, findScore,
  computeWorstRoundScores, computeTeamScore,
  fmtScore, scoreColor, fmtGolferScore, ordinal
} from '../lib/golfUtils'

// Small green jacket icon for past winners
const GreenJacket = () => (
  <img src="/favicon-96x96.png" alt="Past Winner" className="w-4 h-4 flex-shrink-0" />
)

// "Updated X min ago" helper
const timeAgo = (timestamp) => {
  if (!timestamp?.toDate) return null
  const diff = Math.floor((Date.now() - timestamp.toDate().getTime()) / 1000)
  if (diff < 60) return 'Just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return timestamp.toDate().toLocaleDateString()
}

// Check if a profile matches any green jacket winner (by email or name)
const isGreenJacketWinner = (profile, greenJackets) => {
  if (!profile || !greenJackets.length) return false
  const email = (profile.email || '').toLowerCase().trim()
  const fullName = `${profile.firstName || ''} ${profile.lastName || ''}`.toLowerCase().trim()
  return greenJackets.some(gj => {
    if (gj.email && email && gj.email.toLowerCase().trim() === email) return true
    const gjName = (gj.name || '').toLowerCase().trim()
    if (gjName && fullName && fullName === gjName) return true
    // First + last match
    const gjParts = gjName.split(' ')
    const gjFirst = gjParts[0]
    const gjLast = gjParts[gjParts.length - 1]
    const pFirst = (profile.firstName || '').toLowerCase().trim()
    const pLast = (profile.lastName || '').toLowerCase().trim()
    if (pFirst && pLast && pFirst === gjFirst && pLast === gjLast) return true
    return false
  })
}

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
  const [greenJackets, setGreenJackets] = useState([])
  const [search, setSearch] = useState('')
  const [expandedEntryId, setExpandedEntryId] = useState(null)
  const [showSearch, setShowSearch] = useState(false)
  const [loading, setLoading] = useState(true)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const leaderboardRef = useRef(null)

  // Track scroll position of the scrollable content container
  useEffect(() => {
    const el = leaderboardRef.current?.closest('.overflow-y-auto')
    if (!el) return
    const onScroll = () => setShowBackToTop(el.scrollTop > 600)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [loading])

  const scrollToTop = useCallback(() => {
    const el = leaderboardRef.current?.closest('.overflow-y-auto')
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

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
    const unsubGJ = onSnapshot(doc(db, 'history', 'greenJackets'), snap => {
      if (snap.exists()) setGreenJackets(snap.data().winners || [])
    })
    return () => { unsubEntries(); unsubScores(); unsubGroups(); unsubSettings(); unsubSync(); unsubProfiles(); unsubGJ() }
  }, [])

  useEffect(() => {
    if (!user) return
    const unsub = onSnapshot(doc(db, 'profiles', user.uid), snap => {
      if (snap.exists()) setFavorites(new Set(snap.data().favorites || []))
    })
    return unsub
  }, [user])

  // Build normalized score lookup maps from ESPN data
  const scoreMap = useMemo(() => buildScoreMap(rawScores), [rawScores])
  const espnIdMap = useMemo(() => buildEspnIdMap(rawScores), [rawScores])

  const worstRoundScores = useMemo(() => computeWorstRoundScores(syncMeta, rawScores), [syncMeta, rawScores])

  // Has anyone in the field completed a hole? If so, the tournament is underway.
  const tourneyStarted = useMemo(() => rawScores.some(s =>
    s.rd1 !== 0 || /^\d+$/.test(s.thru) || s.thru === 'F' || s.isCut || s.isWD
  ), [rawScores])

  const countingCount = settings.countingPlayers || 6
  const mcPenaltyRule = settings.mcPenaltyRule || 'worstPlusOne'
  // Drive prizeCount from the actual number of payout splits configured in admin
  const prizeCount = settings.payoutSplits?.length || Math.max(1, Math.ceil(entries.length * ((settings.topPercentPaid || 10) / 100)))

  // Compute full ranked leaderboard
  const rankedEntries = useMemo(() => {
    const computed = entries.map(entry => {
      const { score, players } = computeTeamScore(entry.golferIds, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule)
      const anyStarted = players.some(p => p.hasStarted || /^\d+$/.test(p.thru) || p.thru === 'F' || p.rd1 !== 0 || p.rd2 !== 0)
      return { ...entry, score, players, anyStarted }
    }).sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      // Same score — teams with players who've teed off sort above those who haven't
      if (a.anyStarted !== b.anyStarted) return a.anyStarted ? -1 : 1
      return 0
    })

    // Assign ranks handling ties
    let rank = 1
    return computed.map((e, i) => {
      if (i > 0 && e.score !== computed[i - 1].score) rank = i + 1
      return { ...e, rank }
    })
  }, [entries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule])

  // Payout amounts per rank — handles ties by splitting equally
  const payoutByRank = useMemo(() => {
    const splits = settings.payoutSplits
    const entryFee = parseFloat(settings.entryFee) || 0
    const totalEntries = entries.length
    const prizePool = entryFee * totalEntries
    if (!splits || splits.length === 0 || prizePool === 0) return {}
    const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)
    if (splitSum === 0) return {}

    // Detect if splits are dollar amounts or percentages
    // Dollar amounts: sum roughly equals prizePool; percentages: sum ~100
    const looksLikeDollars = prizePool > 0 && Math.abs(splitSum - prizePool) < prizePool * 0.5 && splitSum > 200
    const baseAmounts = {}
    splits.forEach((val, i) => {
      const v = parseFloat(val) || 0
      baseAmounts[i + 1] = looksLikeDollars ? v : (v / splitSum) * prizePool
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
    if (!q) return true
    if (e.entryName?.toLowerCase().includes(q)) return true
    if (e.players?.some(p => p.name?.toLowerCase().includes(q) || p.lastName?.toLowerCase().includes(q))) return true
    const prof = profileMap[e.userId]
    if (prof) {
      const fullName = `${prof.firstName || ''} ${prof.lastName || ''}`.toLowerCase()
      if (fullName.includes(q)) return true
    }
    return false
  })

  const favEntries = filtered.filter(e => favorites.has(e.id))
  const sorted = [...favEntries, ...filtered]

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div ref={leaderboardRef} className="max-w-2xl mx-auto">


      {/* Empty state */}
      {rankedEntries.length === 0 ? (
        <div className="text-center py-16 text-white/30">
          <Users size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-display text-lg">No entries yet</p>
          <p className="text-xs mt-1">Leaderboard will appear once entrants pick their teams</p>
        </div>
      ) : (
        <>
        {/* Last updated */}
        {syncMeta?.lastSync && (
          <div className="flex items-center justify-end gap-1 mb-1.5 px-1">
            <Clock size={10} className="text-white/30" />
            <span className="text-white/30" style={{fontSize:'10px'}}>Updated {timeAgo(syncMeta.lastSync)}</span>
          </div>
        )}
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          {/* Column headers — Pos | $ | Team | Total */}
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
            <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-dark border-b border-masters-board-border">
              <div className="flex-1 h-px bg-masters-gold/30" />
              <Star size={11} className="text-masters-gold fill-masters-gold" />
              <span className="text-xs font-bold text-masters-gold tracking-[0.2em] uppercase">Favorites</span>
              <div className="flex-1 h-px bg-masters-gold/30" />
            </div>
          )}

          {sorted.map((entry, idx) => {
            const isFav = favorites.has(entry.id)
            const inFavSection = idx < favEntries.length
            const rankNum = parseInt(entry.rank)
            const inPrize = rankNum <= prizeCount
            const isFirstNonFav = idx === favEntries.length && favEntries.length > 0
            // Stripe based on position within each section, not global index
            const sectionIdx = inFavSection ? idx : idx - favEntries.length
            const isEven = sectionIdx % 2 === 0

            // Money line: first entry out of the money, only in main leaderboard section
            const prevEntry = sorted[idx - 1]
            const prevRankNum = prevEntry ? parseInt(prevEntry.rank) : null
            const isMoneyLine = !inFavSection && !isFirstNonFav && prevEntry && prevRankNum <= prizeCount && rankNum > prizeCount

            return (
              <div key={inFavSection ? `fav_${entry.id}` : entry.id}>
                {isFirstNonFav && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-dark border-y border-masters-board-border">
                    <div className="flex-1 h-px bg-masters-gold/30" />
                    <span className="text-xs font-bold text-masters-gold tracking-[0.2em] uppercase">Leaderboard</span>
                    <div className="flex-1 h-px bg-masters-gold/30" />
                  </div>
                )}

                {/* Money line separator */}
                {isMoneyLine && (
                  <div className="flex items-center gap-2 px-3 py-1 bg-masters-green/10 border-y-2 border-masters-dark/20">
                    <div className="flex-1 h-px bg-masters-dark/20" />
                    <span className="text-xs font-bold text-masters-dark/50 tracking-widest uppercase">Money Line</span>
                    <div className="flex-1 h-px bg-masters-dark/20" />
                  </div>
                )}

                {(() => {
                  const expandId = inFavSection ? `fav_${entry.id}` : entry.id
                  const isExpanded = expandedEntryId === expandId
                  const allPlayers = (entry.players || []).slice(0, countingCount)
                  // Sort: best score first, but when tied (e.g. all E in R1),
                  // players who have teed off sort before those who haven't
                  const counting = [...allPlayers].sort((a, b) => {
                    if (a.effectiveScore !== b.effectiveScore) return a.effectiveScore - b.effectiveScore
                    const aStarted = a.hasStarted || /^\d+$/.test(a.thru) || a.thru === 'F' || a.rd1 !== 0 || a.rd2 !== 0
                    const bStarted = b.hasStarted || /^\d+$/.test(b.thru) || b.thru === 'F' || b.rd1 !== 0 || b.rd2 !== 0
                    if (aStarted !== bStarted) return aStarted ? -1 : 1
                    return 0
                  })
                  const tieCount = rankedEntries.filter(e => parseInt(e.rank) === rankNum).length
                  const rankLabel = tieCount > 1 ? `T${rankNum}` : `${rankNum}`
                  const isFirst = rankNum === 1
                  return (
                  <>
                  <div
                    onClick={() => setExpandedEntryId(isExpanded ? null : expandId)}
                    className={`grid grid-cols-12 gap-0 px-3 py-3 cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border relative
                      ${isExpanded ? '' : 'last:border-0'}
                      ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}
                  >
                    {/* Pos cell — jacket watermark and rank number both anchored to same center point */}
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

                    {/* Payout cell */}
                    <div className="col-span-2 flex items-center justify-center flex-shrink-0">
                      {inPrize && payoutByRank[rankNum] ? (
                        <span className="font-bold text-masters-green text-sm">
                          ${payoutByRank[rankNum].toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-masters-dark/15 text-sm">—</span>
                      )}
                    </div>

                    {/* Team cell */}
                    <div className="col-span-6 pl-1 flex items-center gap-1.5 min-w-0">
                      <button onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                        className={`p-2 -m-1.5 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/20 hover:text-masters-green'}`}>
                        <Star size={14} className={isFav ? 'fill-masters-gold' : ''} />
                      </button>
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="font-bold text-masters-dark text-sm truncate leading-tight">{entry.entryName}</p>
                          {isGreenJacketWinner(profileMap[entry.userId], greenJackets) && (
                            <span className="flex-shrink-0"><GreenJacket /></span>
                          )}
                        </div>
                        {(() => {
                          const prof = profileMap[entry.userId]
                          const first = prof?.firstName?.[0]
                          const last = prof?.lastName
                          const label = first && last ? `${first}. ${last}` : last || prof?.firstName || null
                          return label ? (
                            <p className="text-xs text-masters-dark/40 font-medium truncate leading-tight">{label}</p>
                          ) : null
                        })()}
                      </div>
                    </div>

                    {/* Total cell + expand chevron */}
                    <div className="col-span-3 flex items-center justify-center flex-shrink-0 gap-0.5">
                      <span className={`text-base font-bold font-display ${scoreColor(entry.score)}`}>
                        {fmtScore(entry.score)}
                      </span>
                      <ChevronDown size={12} className={`text-masters-dark/20 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                    </div>
                  </div>

                  {/* Inline expanded picks row */}
                  {isExpanded && (
                    <div className={`px-3 py-2.5 border-b border-masters-board-border ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}>
                      {(!settingsLoaded || !settings?.isActive) ? (
                        <p className="text-xs text-masters-dark/30 italic text-center py-1">Picks hidden until tournament starts</p>
                      ) : counting.length === 0 ? (
                        <p className="text-xs text-gray-400 text-center py-1">No picks yet</p>
                      ) : (
                        <div className="flex w-full" style={{gap:'2px'}}>
                          {counting.map((p, i) => {
                            const isMC = p.isCut || p.isWD

                            // Score: always show unless the player hasn't teed off for R1.
                            // A player has NOT started R1 if: totalScore is 0, no round data, and thru is a tee time (not a hole number or 'F').
                            const notStartedR1 = !isMC
                              && p.totalScore === 0
                              && p.rd1 === 0 && p.rd2 === 0 && p.rd3 === 0 && p.rd4 === 0
                              && !p.hasStarted
                              && !/^\d+$/.test(p.thru)
                              && p.thru !== 'F'
                            const scoreDisplay = notStartedR1 ? null : fmtScore(p.totalScore)

                            // Sub-line: MC/WD label, Thru X (in progress), F (finished), tee time, nothing
                            // Strip AM/PM from tee times for compact display
                            const subLabel = isMC
                              ? (p.isCut ? 'MC' : 'WD')
                              : /^\d+$/.test(p.thru)
                                ? `Thru ${p.thru}`
                                : p.thru === 'F'
                                  ? 'F'
                                  : p.thru && p.thru !== '-'
                                    ? p.thru.replace(/\s*(AM|PM)/i, '').trim()
                                    : null

                            return (
                              <div key={p.id} className={`flex flex-col items-center text-center min-w-0 ${p.penalized ? 'opacity-70' : ''}`} style={{flex:'1 1 0', minWidth:0, maxWidth:`${Math.floor(100/counting.length)}%`}}>
                                <span className="text-xs text-masters-dark/70 font-semibold leading-tight w-full text-center overflow-hidden whitespace-nowrap text-ellipsis">
                                  {p.lastName}
                                </span>
                                {scoreDisplay !== null && (
                                  <span className={`text-xs font-bold leading-none w-full text-center overflow-hidden whitespace-nowrap text-ellipsis ${
                                    p.totalScore < 0 ? 'text-red-400/80'
                                    : p.totalScore > 0 ? 'text-gray-800/60'
                                    : 'text-masters-dark/50'
                                  }`}>
                                    {scoreDisplay}
                                  </span>
                                )}
                                {subLabel && (
                                  <span className="text-masters-dark/30 leading-none w-full text-center whitespace-nowrap" style={{fontSize:'10px'}}>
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
        </>
      )}

      {/* Back to top — positioned via sticky so it stays within the scroll container */}
      {showBackToTop && (
        <div className="sticky bottom-4 z-30 flex justify-end pr-2 pointer-events-none" style={{marginTop: '-2.5rem'}}>
          <button onClick={scrollToTop}
            className="pointer-events-auto px-3 py-2 rounded-full bg-masters-green shadow-lg flex items-center gap-1.5 text-white text-xs font-semibold">
            <ArrowUp size={14} />
            Top
          </button>
        </div>
      )}

    </div>
  )
}
