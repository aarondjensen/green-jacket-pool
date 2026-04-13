import { useState, useEffect, useMemo } from 'react'
import { db, doc, collection, onSnapshot, setDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, Clock, Users, ChevronDown } from 'lucide-react'
import {
  normalizeName, buildScoreMap, buildEspnIdMap, findScore,
  computeWorstRoundScores, computeTeamScore,
  fmtScore, scoreColor, fmtGolferScore, ordinal
} from '../lib/golfUtils'

// Small green jacket icon for past winners
const GreenJacket = () => (
  <img src="/favicon-96x96.png" alt="Past Winner" className="w-4 h-4 flex-shrink-0" />
)

// Compute total holes remaining for a team's counting players.
// Uses syncMeta.worstRd1-4 to know which tournament round is current.
const computeHolesLeft = (players, syncMeta) => {
  if (!players || players.length === 0) return 0

  // Tournament round context: how many rounds have started so far?
  // worstRdN is written by sync once that round has scores → it's started.
  const tournamentRound =
    (syncMeta?.worstRd4 != null ? 4 :
     syncMeta?.worstRd3 != null ? 3 :
     syncMeta?.worstRd2 != null ? 2 :
     syncMeta?.worstRd1 != null ? 1 : 0)

  return players.reduce((total, p) => {
    // MC/WD: done, no holes left
    if (p.isCut || p.isWD) return total

    const thruNum = /^\d+$/.test(p.thru) ? parseInt(p.thru) : null
    const isFinished = p.thru === 'F' || thruNum === 18

    // Determine which round this player is in.
    // Prefer roundsPlayed from Firestore; fall back to tournamentRound.
    const rp = p.roundsPlayed || tournamentRound

    if (isFinished) {
      // Player finished their current round
      if (rp > 0) return total + Math.max(0, (4 - rp) * 18)
      return total + 72 // no round info at all — shouldn't happen
    }

    // Mid-round: thru is a hole number (1-17)
    if (thruNum !== null) {
      const currentRound = rp || 1
      const holesPlayed = Math.max(0, currentRound - 1) * 18 + thruNum
      return total + Math.max(0, 72 - holesPlayed)
    }

    // Tee time or '-': waiting to start their next round.
    // They've completed (tournamentRound - 1) rounds if the current round
    // hasn't started for them yet.
    if (rp > 0) {
      return total + Math.max(0, (4 - (rp - 1)) * 18)
    }

    // Nothing indicates they've started — full 72 remain
    return total + 72
  }, 0)
}

// "Updated X min ago" helper
const timeAgo = (timestamp) => {
  if (!timestamp?.toDate) return null
  const diff = Math.floor((Date.now() - timestamp.toDate().getTime()) / 1000)
  if (diff < 60) return 'Just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return timestamp.toDate().toLocaleDateString()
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
  const [search, setSearch] = useState('')
  const [expandedEntryId, setExpandedEntryId] = useState(null)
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

  // Build normalized score lookup maps from ESPN data
  const scoreMap = useMemo(() => buildScoreMap(rawScores), [rawScores])
  const espnIdMap = useMemo(() => buildEspnIdMap(rawScores), [rawScores])

  const worstRoundScores = useMemo(() => computeWorstRoundScores(syncMeta, rawScores), [syncMeta, rawScores])

  const countingCount = settings.countingPlayers || 6
  const mcPenaltyRule = settings.mcPenaltyRule || 'worstPlusOne'
  // Drive prizeCount from the actual number of payout splits configured in admin
  const prizeCount = settings.payoutSplits?.length || Math.max(1, Math.ceil(entries.length * ((settings.topPercentPaid || 10) / 100)))

  // Compute full ranked leaderboard
  const rankedEntries = useMemo(() => {
    const computed = entries.map(entry => {
      const { score, players } = computeTeamScore(entry.golferIds, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule)
      return { ...entry, score, players }
    }).sort((a, b) => a.score - b.score)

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

  // Tournament is final when every entry has 0 holes left and there are entries
  const isTournamentFinal = useMemo(() => {
    if (rankedEntries.length === 0) return false
    return rankedEntries.every(e => {
      const players = (e.players || []).slice(0, countingCount)
      return computeHolesLeft(players, syncMeta) === 0
    })
  }, [rankedEntries, countingCount, syncMeta])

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
    <div className="max-w-2xl mx-auto">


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
          {/* Column headers — chevron gutter | Pos | $ | Team | Total | Holes Left */}
          <div className="flex items-center bg-masters-dark px-0 py-2.5 text-xs font-bold text-white/60 tracking-widest">
            <div className="w-4 flex-shrink-0" />
            <div className="grid grid-cols-12 gap-0 pr-3 flex-1 min-w-0">
              <div className="col-span-1 text-center flex-shrink-0">Pos</div>
              <div className="col-span-2 text-center flex-shrink-0">$</div>
              <div className="col-span-5 flex items-center gap-1.5 pl-1 min-w-0">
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
              <div className="col-span-2 flex items-center justify-center flex-shrink-0">Total</div>
              <div className="col-span-2 flex flex-col items-center justify-center flex-shrink-0 leading-none">
                <span>Holes</span>
                <span>Left</span>
              </div>
            </div>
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
                  // Sort: best score (lowest) to worst score (highest)
                  const counting = [...allPlayers].sort((a, b) => a.effectiveScore - b.effectiveScore)
                  const tieCount = rankedEntries.filter(e => parseInt(e.rank) === rankNum).length
                  const rankLabel = tieCount > 1 ? `T${rankNum}` : `${rankNum}`
                  const isFirst = rankNum === 1
                  return (
                  <>
                  <div
                    onClick={() => setExpandedEntryId(isExpanded ? null : expandId)}
                    className={`flex items-center cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border relative
                      ${isExpanded ? '' : 'last:border-0'}
                      ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}
                  >
                    {/* Expand chevron — far left minimal gutter */}
                    <div className="w-4 flex-shrink-0 flex items-center justify-center pl-1">
                      <ChevronDown size={10} className={`text-masters-dark/20 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                    </div>

                    <div className="grid grid-cols-12 gap-0 pr-3 py-3 flex-1 min-w-0">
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
                    <div className="col-span-5 pl-1 flex items-center gap-1.5 min-w-0">
                      <button onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                        className={`p-2 -m-1.5 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/20 hover:text-masters-green'}`}>
                        <Star size={14} className={isFav ? 'fill-masters-gold' : ''} />
                      </button>
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="font-bold text-masters-dark text-sm truncate leading-tight">{entry.entryName}</p>
                          {(profileMap[entry.userId]?.isPastWinner || (isTournamentFinal && rankNum === 1)) && (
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

                    {/* Total cell */}
                    <div className="col-span-2 flex items-center justify-center flex-shrink-0">
                      <span className={`text-sm font-bold font-display ${scoreColor(entry.score)}`}>
                        {fmtScore(entry.score)}
                      </span>
                    </div>

                    {/* Holes Left cell */}
                    <div className="col-span-2 flex items-center justify-center flex-shrink-0">
                      <span className="text-xs font-semibold text-masters-dark/40">
                        {computeHolesLeft(allPlayers, syncMeta)}
                      </span>
                    </div>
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

                            // Score line: show for anyone who has started the tournament
                            // hasStarted from Firestore is preferred; fall back to round data signals
                            const started = p.hasStarted
                              || /^\d+$/.test(p.thru)
                              || p.rd1 !== 0 || p.rd2 !== 0 || p.rd3 !== 0 || p.rd4 !== 0
                            const scoreDisplay = isMC
                              ? fmtScore(p.totalScore)
                              : started ? fmtScore(p.totalScore) : null

                            // Sub-line: MC/WD label, Thru X (in progress), F (round score), tee time, nothing
                            // Strip AM/PM from tee times for compact display
                            let subLabel = null
                            if (isMC) {
                              subLabel = p.isCut ? 'MC' : 'WD'
                            } else if (p.thru === 'F' || (/^\d+$/.test(p.thru) && parseInt(p.thru) === 18)) {
                              // Round complete — show "F (round score)"
                              const rds = [p.rd1, p.rd2, p.rd3, p.rd4]
                              const rp = p.roundsPlayed ||
                                (syncMeta?.worstRd4 != null ? 4 :
                                 syncMeta?.worstRd3 != null ? 3 :
                                 syncMeta?.worstRd2 != null ? 2 :
                                 syncMeta?.worstRd1 != null ? 1 : 1)
                              const roundScore = rds[Math.min(rp, 4) - 1] ?? 0
                              const fmtRound = roundScore === 0 ? 'E' : roundScore > 0 ? `+${roundScore}` : `${roundScore}`
                              subLabel = `F (${fmtRound})`
                            } else if (/^\d+$/.test(p.thru)) {
                              subLabel = `Thru ${p.thru}`
                            } else if (p.thru && p.thru !== '-') {
                              subLabel = p.thru.replace(/\s*(AM|PM)/i, '').trim()
                            }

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


    </div>
  )
}
