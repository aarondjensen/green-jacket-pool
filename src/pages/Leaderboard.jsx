import { useState, useEffect, useMemo } from 'react'
import { db, doc, collection, onSnapshot, setDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { useFeedback } from '../components/Feedback'
import { Search, Star, Clock, Users, ChevronDown, Crosshair, HelpCircle } from 'lucide-react'
import {
  buildScoreMap, buildEspnIdMap,
  computeWorstRoundScores, rankEntries, computePrizePool, payoutBaseAmounts, payoutsByRank,
  fmtScore, scoreColor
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

// "Updated X min ago" helper. `now` is passed in so the label ticks on its own.
const timeAgo = (timestamp, now) => {
  if (!timestamp?.toDate) return null
  const diff = Math.max(0, Math.floor((now - timestamp.toDate().getTime()) / 1000))
  if (diff < 60) return 'Just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return timestamp.toDate().toLocaleDateString()
}

const MC_RULE_TEXT = {
  worstPlusOne: 'worst round of the day + 1 stroke',
  worstScore: "the worst round of the day",
  fixed5: '+5 per missed round',
  fixed10: '+10 per missed round',
  zero: 'even par',
}



// ─── Main Leaderboard ─────────────────────────────────────────────────────────
export default function Leaderboard() {
  const { user } = useAuth()
  const { toast } = useFeedback()
  const [now, setNow] = useState(() => Date.now())
  const [showHelp, setShowHelp] = useState(false)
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

  // Keep "Updated Xm ago" fresh without waiting for a data change
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  // Realtime listeners
  useEffect(() => {
    const unsubEntries = onSnapshot(collection(db, 'entries'), snap => {
      setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      setLoading(false)
    }, () => setLoading(false))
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
  const myEntryIds = useMemo(() => new Set(entries.filter(e => e.userId === user?.uid).map(e => e.id)), [entries, user])

  // Full ranked leaderboard — incomplete rosters are listed last and unranked
  const rankedEntries = useMemo(() =>
    rankEntries(entries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule),
  [entries, groups, scoreMap, espnIdMap, countingCount, worstRoundScores, mcPenaltyRule])

  // Payout amounts per rank — ties split the combined places equally
  const payoutByRank = useMemo(() =>
    payoutsByRank(rankedEntries, payoutBaseAmounts(settings.payoutSplits, computePrizePool(settings, entries), settings.payoutSplitType)),
  [settings, entries, rankedEntries])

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
    const previous = favorites
    const newFavs = new Set(favorites)
    if (newFavs.has(entryId)) newFavs.delete(entryId)
    else newFavs.add(entryId)
    setFavorites(newFavs)
    try {
      await setDoc(doc(db, 'profiles', user.uid), { favorites: [...newFavs] }, { merge: true })
    } catch {
      setFavorites(previous)
      toast("Couldn't save your favorites. Try again.", 'error')
    }
  }

  // Scroll to (and flash) the signed-in user's best-ranked team
  const findMyTeam = () => {
    const mine = rankedEntries.find(e => myEntryIds.has(e.id))
    if (!mine) { toast("You don't have a team on the leaderboard yet.", 'info'); return }
    setSearch(''); setShowSearch(false)
    setTimeout(() => {
      const el = document.getElementById(`entry-${mine.id}`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('ring-2', 'ring-masters-gold')
      setTimeout(() => el.classList.remove('ring-2', 'ring-masters-gold'), 1800)
    }, 50)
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
    <div className="max-w-2xl mx-auto pt-2" role="status" aria-label="Loading leaderboard">
      <div className="scoreboard rounded-2xl overflow-hidden">
        <div className="bg-masters-dark h-10" />
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={`flex items-center gap-3 px-4 py-4 border-b border-masters-board-border animate-pulse motion-reduce:animate-none ${i % 2 ? 'bg-masters-board' : 'bg-white/60'}`}>
            <div className="w-5 h-4 rounded bg-masters-dark/10" />
            <div className="flex-1 h-4 rounded bg-masters-dark/10" />
            <div className="w-10 h-4 rounded bg-masters-dark/10" />
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">


      {/* Empty state */}
      {rankedEntries.length === 0 ? (
        <div className="text-center py-16 text-white/60">
          <Users size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-display text-lg">No entries yet</p>
          <p className="text-xs mt-1">Leaderboard will appear once entrants pick their teams</p>
        </div>
      ) : (
        <>
        {/* Toolbar: find my team · how scoring works · last updated */}
        <div className="flex items-center gap-2 mb-1.5 px-1 text-xs">
          {myEntryIds.size > 0 && (
            <button onClick={findMyTeam}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-masters-gold/20 text-masters-gold font-semibold hover:bg-masters-gold/30 transition-colors">
              <Crosshair size={12} aria-hidden="true" /> Find my team
            </button>
          )}
          <button onClick={() => setShowHelp(h => !h)} aria-expanded={showHelp}
            className="flex items-center gap-1 px-2 py-1.5 rounded-full text-white/70 hover:text-white transition-colors">
            <HelpCircle size={13} aria-hidden="true" /> How scoring works
          </button>
          {syncMeta?.lastSync && (() => {
            const ageMin = syncMeta.lastSync.toDate ? (now - syncMeta.lastSync.toDate().getTime()) / 60000 : 0
            const stale = settings.liveScoring && ageMin > 5
            return (
              <span className={`ml-auto flex items-center gap-1 ${stale ? 'text-amber-300 font-semibold' : 'text-white/60'}`}>
                <Clock size={12} aria-hidden="true" />
                {stale ? 'Scores delayed · ' : ''}Updated {timeAgo(syncMeta.lastSync, now)}
              </span>
            )
          })()}
        </div>
        {showHelp && (
          <div className="mb-2 rounded-xl bg-white/10 border border-white/15 text-white/85 text-xs leading-relaxed px-3 py-2.5 space-y-1">
            <p>Each team's score is the total of its <strong className="text-white">best {countingCount} golfers</strong> (lowest to-par). Lower is better.</p>
            <p><strong className="text-white">MC / WD:</strong> a golfer who misses the cut or withdraws gets {MC_RULE_TEXT[mcPenaltyRule] || MC_RULE_TEXT.worstPlusOne} for each round missed.</p>
            <p><strong className="text-white">$</strong> is the projected payout at the current standings; ties split the combined prizes. <strong className="text-white">Holes Left</strong> is the total remaining for your counting golfers.</p>
            <p>Teams with an incomplete roster are shown last and don't rank.</p>
          </div>
        )}
        <div className="scoreboard rounded-2xl overflow-clip shadow-2xl border border-masters-board-border">
          {/* Column headers — chevron gutter | Pos | $ | Team | Total | Holes Left */}
          <div className="flex items-center bg-masters-dark px-0 py-2.5 text-xs font-bold text-white/70 tracking-widest sticky top-0 z-10">
            <div className="w-4 flex-shrink-0" />
            <div className="grid grid-cols-12 gap-0 pr-3 flex-1 min-w-0">
              <div className="col-span-1 text-center flex-shrink-0">Pos</div>
              <div className="col-span-2 text-center flex-shrink-0">$</div>
              <div className="col-span-5 flex items-center gap-1.5 pl-1 min-w-0">
                {!showSearch && <span>Team</span>}
                <button onClick={() => setShowSearch(s => !s)} aria-label="Search teams" aria-expanded={showSearch}
                  className={`flex items-center gap-1 p-1.5 -m-1.5 transition-colors flex-shrink-0 ${showSearch ? 'text-masters-gold' : 'text-white/60 hover:text-white/90'}`}>
                  <Search size={12} />
                </button>
                {showSearch && (
                  <input value={search} onChange={e => setSearch(e.target.value)} autoFocus
                    placeholder="Search..." aria-label="Search teams, players or golfers"
                    className="flex-1 min-w-0 bg-transparent border-b border-white/30 text-white placeholder-white/50 focus:outline-none focus:border-masters-gold/70 text-xs py-0.5" />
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
            const hasRank = entry.rank != null
            const rankNum = hasRank ? entry.rank : null
            const inPrize = hasRank && rankNum <= prizeCount
            const isFirstNonFav = idx === favEntries.length && favEntries.length > 0
            // Stripe based on position within each section, not global index
            const sectionIdx = inFavSection ? idx : idx - favEntries.length
            const isEven = sectionIdx % 2 === 0

            // Money line: first entry out of the money, only in main leaderboard section
            const prevEntry = sorted[idx - 1]
            const prevRankNum = prevEntry ? prevEntry.rank : null
            const isMoneyLine = !inFavSection && !isFirstNonFav && prevEntry && prevRankNum != null && prevRankNum <= prizeCount && hasRank && rankNum > prizeCount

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
                  const tieCount = hasRank ? rankedEntries.filter(e => e.rank === rankNum).length : 0
                  const rankLabel = !hasRank ? 'INC' : tieCount > 1 ? `T${rankNum}` : `${rankNum}`
                  const isFirst = rankNum === 1
                  const isMine = myEntryIds.has(entry.id)
                  return (
                  <>
                  <div
                    id={inFavSection ? undefined : `entry-${entry.id}`}
                    role="button" tabIndex={0} aria-expanded={isExpanded}
                    aria-label={`${entry.entryName}, ${hasRank ? `rank ${rankLabel}` : 'incomplete roster'}, score ${fmtScore(entry.score)}`}
                    onClick={() => setExpandedEntryId(isExpanded ? null : expandId)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedEntryId(isExpanded ? null : expandId) } }}
                    className={`flex items-center cursor-pointer hover:bg-masters-gold/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-masters-green transition-colors border-b border-masters-board-border relative
                      ${isExpanded ? '' : 'last:border-0'}
                      ${isMine ? 'border-l-4 border-l-masters-gold' : ''}
                      ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}
                  >
                    {/* Expand chevron — far left minimal gutter */}
                    <div className="w-4 flex-shrink-0 flex items-center justify-center pl-1">
                      <ChevronDown size={12} aria-hidden="true" className={`text-masters-dark/50 transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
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
                        <span className="text-masters-dark/55 text-sm">—</span>
                      )}
                    </div>

                    {/* Team cell */}
                    <div className="col-span-5 pl-1 flex items-center gap-1.5 min-w-0">
                      <button onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                        onKeyDown={e => e.stopPropagation()}
                        aria-pressed={isFav} aria-label={isFav ? `Remove ${entry.entryName} from favorites` : `Add ${entry.entryName} to favorites`}
                        className={`p-2.5 -m-2 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/60 hover:text-masters-green'}`}>
                        <Star size={16} className={isFav ? 'fill-masters-gold' : ''} />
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
                            <p className="text-xs text-masters-dark/60 font-medium truncate leading-tight">{label}</p>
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
                      <span className="text-xs font-semibold text-masters-dark/60">
                        {computeHolesLeft(allPlayers, syncMeta)}
                      </span>
                    </div>
                    </div>
                  </div>

                  {/* Inline expanded picks row */}
                  {isExpanded && (
                    <div className={`px-3 py-2.5 border-b border-masters-board-border ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}>
                      {(!settingsLoaded || !settings?.isActive) ? (
                        <p className="text-xs text-masters-dark/60 italic text-center py-1">Picks hidden until tournament starts</p>
                      ) : counting.length === 0 ? (
                        <p className="text-xs text-gray-500 text-center py-1">No picks yet</p>
                      ) : (
                        <div className="flex w-full" style={{gap:'2px'}}>
                          {counting.map((p) => {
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
                                    p.totalScore < 0 ? 'text-red-600'
                                    : p.totalScore > 0 ? 'text-gray-800'
                                    : 'text-masters-dark/70'
                                  }`}>
                                    {scoreDisplay}
                                  </span>
                                )}
                                {subLabel && (
                                  <span className="text-masters-dark/60 leading-none w-full text-center whitespace-nowrap" style={{fontSize:'11px'}}>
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
