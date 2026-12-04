import { useState, useEffect, useMemo, useCallback } from 'react'
import { db, collection, doc, onSnapshot } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { TrendingUp, Zap, AlertTriangle, Users, Star, Award, BarChart2 } from 'lucide-react'
import { normalizeName as normGolf, buildScoreMap, findScore as findScoreGolf, computeWorstRoundScores, mcEffectiveScore as mcEffGolf } from '../lib/golfUtils'

const ordinal = (n) => {
  const s = ['th','st','nd','rd'], v = n % 100
  return n + (s[(v-20)%10] || s[v] || s[0])
}

const fmtScore = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'E'; return n > 0 ? `+${n}` : `${n}` }
const scoreColor = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'text-gray-600'; return n < 0 ? 'text-red-600' : 'text-gray-800' }
// Score color for dark header backgrounds (SectionCard titles)
const headerScoreColor = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'text-white/70'; return n < 0 ? 'text-red-400' : 'text-white/70' }

// Format golfer score with MC/WD status + effective score in parens
const fmtGolferScore = (score) => {
  if (!score) return '-'
  const { isCut, isWD, totalScore } = score
  const label = isCut ? 'MC' : isWD ? 'WD' : null
  if (!label) return fmtScore(totalScore)
  return label
}
const fmtGolferScoreWithPenalty = (score, effectiveScore) => {
  if (!score) return '-'
  const { isCut, isWD, totalScore } = score
  const label = isCut ? 'MC' : isWD ? 'WD' : null
  if (!label) return fmtScore(totalScore)
  if (effectiveScore !== undefined && effectiveScore !== totalScore) {
    return `${label} (${effectiveScore > 0 ? '+' : ''}${effectiveScore})`
  }
  return label
}

// Pure utility — no hooks, defined at module level
function lookup(name, map) {
  return findScoreGolf(name, map)
}

const Avatar = ({ headshot, name, size = 'sm', className: extraClass = '' }) => {
  const sz = size === 'sm' ? 'w-7 h-7' : 'w-9 h-9'
  const parts = (name||'').split(' ')
  const initials = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length-1][0]}` : (parts[0]?.[0]||'?')
  const colors = ['#1a5c38','#2d6a4f','#1b4332','#40916c']
  const color = colors[(name?.charCodeAt(0)||0) % colors.length]
  if (headshot) return <img src={headshot} alt={name} className={`${sz} rounded-full object-cover flex-shrink-0 ${extraClass}`} onError={e => e.target.style.display='none'} />
  return <div className={`${sz} rounded-full flex items-center justify-center flex-shrink-0 text-white font-bold text-xs ${extraClass}`} style={{backgroundColor: color}}>{initials.toUpperCase()}</div>
}

const SectionCard = ({ title, icon: Icon, children, sub, right }) => (
  <div className="scoreboard rounded-2xl overflow-hidden shadow-sm mb-4">
    <div className="flex items-center gap-2 px-4 py-3 bg-masters-dark border-b border-masters-board-border">
      {Icon && <Icon size={14} className="text-masters-gold flex-shrink-0" />}
      <p className="text-xs font-bold text-white tracking-widest uppercase flex-1">{title}</p>
      {right && <div className="flex-shrink-0">{right}</div>}
    </div>
    {sub && <p className="text-xs text-gray-400 px-4 pt-2 pb-1">{sub}</p>}
    {children}
  </div>
)

const Row = ({ left, right, sub, headshot, avatar }) => (
  <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0">
    {(avatar || headshot) && <Avatar headshot={headshot} name={avatar} />}
    <div className="flex-1 min-w-0">
      <p className="text-sm text-gray-800 font-medium truncate">{left}</p>
      {sub && <p className="text-xs text-gray-400 truncate">{sub}</p>}
    </div>
    <div className="flex-shrink-0 w-[25%] flex items-center justify-center">{right}</div>
  </div>
)

export default function Stats() {
  const { user } = useAuth()
  const [entries, setEntries] = useState([])
  const [groups, setGroups] = useState([])
  const [rawScores, setRawScores] = useState([])
  const [profiles, setProfiles] = useState({})
  const [settings, setSettings] = useState({})
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [greenJackets, setGreenJackets] = useState([])
  const [syncMeta, setSyncMeta] = useState(null)

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'entries'), snap => setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u2 = onSnapshot(doc(db, 'settings', 'groups'), snap => { if (snap.exists()) setGroups(snap.data().groups || []) })
    const u3 = onSnapshot(collection(db, 'golferScores'), snap => setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u4 = onSnapshot(doc(db, 'settings', 'tournament'), snap => { if (snap.exists()) setSettings(snap.data()); setSettingsLoaded(true) })
    const u5 = onSnapshot(collection(db, 'profiles'), snap => {
      const m = {}; snap.forEach(d => { m[d.id] = d.data() }); setProfiles(m)
    })
    const u6 = onSnapshot(doc(db, 'history', 'greenJackets'), snap => {
      if (snap.exists()) setGreenJackets(snap.data().winners || [])
    })
    const u7 = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    return () => { u1(); u2(); u3(); u4(); u5(); u6(); u7() }
  }, [])

  const isActive = settingsLoaded && !!settings.isActive
  const countingCount = settings.countingPlayers || 6
  const mcPenaltyRule = settings.mcPenaltyRule || 'worstPlusOne'
  const totalEntries = entries.length

  const scoreMap = useMemo(() => buildScoreMap(rawScores), [rawScores])

  const allGolfers = useMemo(() => groups.flatMap(g => g.golfers || []), [groups])

  // ID-keyed map for fast and reliable golfer lookup — avoids silent drops when
  // a golfer ID in an entry doesn't find a match via array .find()
  const golferById = useMemo(() => {
    const m = {}
    allGolfers.forEach(g => { m[g.id] = g })
    return m
  }, [allGolfers])

  const worstRoundScores = useMemo(() => computeWorstRoundScores(syncMeta, rawScores), [syncMeta, rawScores])

  const mcEffectiveScore = useCallback((s) => mcEffGolf(s, worstRoundScores, mcPenaltyRule), [worstRoundScores, mcPenaltyRule])

  const pickCounts = useMemo(() => {
    const c = {}
    entries.forEach(e => (e.golferIds || []).forEach(id => { c[id] = (c[id]||0) + 1 }))
    return c
  }, [entries])

  // All derived data computed in one memo to avoid cross-memo closure issues
  const derived = useMemo(() => {
    const sm = scoreMap  // local reference — no closure over hook

    const golferData = allGolfers.map(g => ({
      ...g,
      picks: pickCounts[g.id] || 0,
      pct: totalEntries > 0 ? Math.round(((pickCounts[g.id]||0) / totalEntries) * 100) : 0,
      score: lookup(g.name, sm),
      group: groups.find(gr => gr.golfers?.some(x => x.id === g.id))?.name || '',
    }))

    const rankedEntries = entries.map(e => {
      const players = (e.golferIds||[]).map(id => {
        const g = allGolfers.find(x => x.id === id)
        if (!g) return { score: 0, effectiveScore: 0, isCut: false, isWD: false }
        const s = lookup(g.name, sm)
        const effectiveScore = s ? mcEffGolf(s, worstRoundScores, mcPenaltyRule) : 0
        return { score: s?.totalScore ?? 0, effectiveScore, isCut: s?.isCut || false, isWD: s?.isWD || false }
      }).sort((a,b) => a.effectiveScore - b.effectiveScore)
      return { ...e, score: players.slice(0, countingCount).reduce((sum, p) => sum + p.effectiveScore, 0) }
    }).sort((a,b) => a.score - b.score)
    let rank = 1
    rankedEntries.forEach((e,i) => { if (i > 0 && e.score !== rankedEntries[i-1].score) rank = i+1; e.rank = rank })

    const popularPicks = [...golferData].filter(g => g.picks > 0).sort((a,b) => b.picks - a.picks).slice(0, 10)
    const unpickedGolfers = golferData.filter(g => g.picks === 0)
    const unpickedMissed = unpickedGolfers.filter(g => {
      if (!g.score || g.score.isCut || g.score.isWD) return false
      const pos = parseInt(String(g.score.position).replace(/^T/, ''))   // "T46" -> 46
      return !isNaN(pos) && pos <= 50
    }).sort((a,b) => a.score.totalScore - b.score.totalScore)

    // Tournament leader score — the benchmark for "how good is this score"
    const activeTourneyScores = Object.values(sm).filter(s => !s.isCut && !s.isWD && s.totalScore !== undefined)
    const tourneyLeaderScore = activeTourneyScores.length > 0
      ? Math.min(...activeTourneyScores.map(s => s.totalScore))
      : 0

    const hotHand = isActive ? golferData
      .filter(g => g.score && !g.score.isCut && !g.score.isWD && g.picks > 0)
      .map(g => {
        // Score relative to tournament leader (0 = leading, positive = strokes back)
        // A golfer at -1 when leader is -2 is 1 back — pretty good
        // A golfer at -1 when leader is -10 is 9 back — not great
        const strokesBack = g.score.totalScore - tourneyLeaderScore
        // Normalize to 0-1 scale: 0 strokes back = 1.0, 10+ strokes back = ~0
        const scoreQuality = Math.max(0, 1 - strokesBack / 10)
        // Low ownership amplifier: 0% owned = 2x, 100% owned = 1x
        const ownershipFactor = 1 + (1 - g.pct / 100)
        // Power rank: higher = better. Negate for ascending sort.
        const powerRank = -(scoreQuality * ownershipFactor)
        return { ...g, powerRank }
      })
      .sort((a, b) => a.powerRank - b.powerRank)
      .slice(0, 8) : []

    const busts = isActive ? golferData.filter(g => g.score && (g.score.isCut || g.score.totalScore > 5) && g.pct >= 20)
      .sort((a,b) => b.pct - a.pct).slice(0, 5) : []

    const differencemakers = []  // consolidated into hotHand above

    const ownershipByGroup = groups.map(g => ({
      ...g,
      golfers: (g.golfers||[]).map(gl => ({
        ...gl,
        picks: pickCounts[gl.id]||0,
        pct: totalEntries > 0 ? Math.round(((pickCounts[gl.id]||0)/totalEntries)*100) : 0,
        score: lookup(gl.name, sm),
      })).sort((a,b) => b.picks - a.picks)
    }))

    const groupSpread = groups.map(g => {
      const golfers = (g.golfers||[]).map(gl => ({
        ...gl, picks: pickCounts[gl.id]||0, score: lookup(gl.name, sm)
      })).filter(gl => gl.picks > 0).sort((a,b) => b.picks - a.picks)
      const total = golfers.reduce((s,x) => s+x.picks, 0)
      const entropy = total > 0 ? golfers.reduce((s,x) => { const p = x.picks/total; return s - (p > 0 ? p*Math.log2(p) : 0) }, 0) : 0
      return { ...g, golfers, total, entropy: Math.round(entropy*10)/10, isChalk: entropy < 1.5 }
    })

    // Most/least balanced group by entropy (higher = more spread)
    const activeGroups = groupSpread.filter(g => g.total > 0)
    const mostBalancedGroup = activeGroups.length ? activeGroups.reduce((a,b) => b.entropy > a.entropy ? b : a).id : null
    const leastBalancedGroup = activeGroups.length ? activeGroups.reduce((a,b) => b.entropy < a.entropy ? b : a).id : null

    // Best N golfers per group by score (active only), where N = picksPerGroup
    const optimalRoster = isActive ? groups.flatMap(g => {
      const picksAllowed = g.picksPerGroup || 1
      const ranked = (g.golfers||[])
        .map(gl => ({ ...gl, score: lookup(gl.name, sm) }))
        .filter(gl => gl.score && !gl.score.isCut && !gl.score.isWD)
        .sort((a,b) => a.score.totalScore - b.score.totalScore)
        .slice(0, picksAllowed)
      return ranked.map(golfer => ({ groupName: g.name, golfer }))
    }).filter(g => g.golfer) : []

    // Most picked golfer(s) per group — the "chalk" roster
    const favoritesRoster = groups.flatMap(g => {
      const picksAllowed = g.picksPerGroup || 1
      const ranked = (g.golfers||[])
        .map(gl => ({ ...gl, picks: pickCounts[gl.id]||0, score: lookup(gl.name, sm) }))
        .filter(gl => gl.picks > 0)
        .sort((a,b) => b.picks - a.picks)
        .slice(0, picksAllowed)
      return ranked.map(golfer => ({ groupName: g.name, golfer }))
    }).filter(g => g.golfer)

    // Count how many players made the cut per roster
    const totalPicksPerRoster = groups.reduce((sum, g) => sum + (g.picksPerGroup || 1), 0)
    const cutBreakdown = (() => {
      if (!isActive) return []
      // Check if any cuts have happened
      const anyCuts = Object.values(sm).some(s => s.isCut || s.isWD)
      if (!anyCuts) return []

      const counts = {}
      for (let i = 0; i <= totalPicksPerRoster; i++) counts[i] = 0

      entries.forEach(e => {
        const ids = e.golferIds || []
        let madeCut = 0
        ids.forEach(id => {
          const g = allGolfers.find(x => x.id === id)
          if (!g) return
          const s = lookup(g.name, sm)
          if (!s || (!s.isCut && !s.isWD)) madeCut++
        })
        const capped = Math.min(madeCut, totalPicksPerRoster)
        counts[capped] = (counts[capped] || 0) + 1
      })

      return Object.entries(counts)
        .map(([made, count]) => ({ made: parseInt(made), count, pct: totalEntries > 0 ? Math.round((count / totalEntries) * 100) : 0 }))
        .sort((a, b) => b.made - a.made)
    })()

    return { golferData, rankedEntries, popularPicks, unpickedMissed, hotHand, busts, differencemakers, ownershipByGroup, groupSpread, optimalRoster, favoritesRoster, cutBreakdown, totalPicksPerRoster, mostBalancedGroup, leastBalancedGroup, sm }
  }, [scoreMap, allGolfers, pickCounts, totalEntries, groups, entries, countingCount, mcPenaltyRule, worstRoundScores, isActive])

  const { golferData, rankedEntries, popularPicks, unpickedMissed, hotHand, busts, differencemakers, ownershipByGroup, groupSpread, optimalRoster, favoritesRoster, cutBreakdown, totalPicksPerRoster, mostBalancedGroup, leastBalancedGroup, sm } = derived

  const myEntries = useMemo(() => user ? entries.filter(e => e.userId === user.uid) : [], [user, entries])
  const myEntry = myEntries[0] || null

  const myRosterOwnership = useMemo(() => {
    if (!myEntries.length) return []
    return myEntries.map(e => {
      const golfers = (e.golferIds || []).map(id => {
        const g = golferData.find(x => x.id === id)
        if (!g) return null
        const s = lookup(g.name, sm)
        return { ...g, score: s }
      }).filter(Boolean)
      return { entryName: e.entryName, golfers }
    })
  }, [myEntries, golferData, sm])

  const myOverlap = useMemo(() => {
    if (!myEntries.length || rankedEntries.length === 0) return null
    const leader = rankedEntries[0]
    const iAmLeader = myEntries.some(e => e.id === leader.id)
    const leaderIds = new Set(leader.golferIds || [])

    // Resolve a golfer ID to a full golfer object.
    // Falls back to a stub so no picks are silently dropped if the groups config
    // changed after an entry was saved (which was causing the "only shows 6" bug).
    const resolveGolfer = (id) => golferById[id] || { id, name: 'WD', headshot: '', isRemovedWD: true }

    // Full leader roster — every single pick, guaranteed no drops
    const leaderRoster = (leader.golferIds || []).map(resolveGolfer)

    const myProfile = profiles[myEntries[0]?.userId]
    const myPlayerName = myProfile ? `${myProfile.firstName || ''} ${myProfile.lastName || ''}`.trim() : ''

    const entryOverlaps = myEntries
      .filter(e => e.id !== leader.id)
      .map(e => {
        // Full roster for my entry — every pick, with isShared matched by raw ID
        const fullRoster = (e.golferIds || []).map(id => ({
          ...resolveGolfer(id),
          isShared: leaderIds.has(id),
        }))
        return { entryName: e.entryName, playerName: myPlayerName, fullRoster }
      })

    const leaderProfile = profiles[leader.userId]
    const leaderPlayerName = leaderProfile ? `${leaderProfile.firstName || ''} ${leaderProfile.lastName || ''}`.trim() : ''

    if (!entryOverlaps.length) return null
    return { entryOverlaps, leaderRoster, leaderName: leader.entryName, leaderPlayerName, isLeader: iAmLeader }
  }, [myEntries, rankedEntries, golferById, profiles])

  const pastChampions = useMemo(() => {
    if (!greenJackets.length) return []
    return [...greenJackets].sort((a,b) => b.year - a.year).map(jacket => {
      const jn = jacket.name.toLowerCase().trim()
      const jnParts = jn.split(' ')
      const jnFirst = jnParts[0]
      const jnLast = jnParts[jnParts.length - 1]

      const championEntries = rankedEntries.filter(e => {
        const p = profiles[e.userId]
        if (!p) return false
        const fullName = `${p.firstName||''} ${p.lastName||''}`.toLowerCase().trim()
        const firstName = (p.firstName||'').toLowerCase().trim()
        const lastName = (p.lastName||'').toLowerCase().trim()
        // Require both first AND last name to match — prevents false positives
        return fullName === jn ||
          (firstName === jnFirst && lastName === jnLast) ||
          (lastName === jnLast && jn.includes(lastName) && lastName.length > 3 && firstName === jnFirst)
      })
      return { ...jacket, entries: championEntries }
    }).filter(champ => champ.entries.length > 0)
  }, [greenJackets, rankedEntries, profiles])

  if (!isActive) return (
    <div className="max-w-2xl mx-auto text-center py-20">
      <img src="/favicon-96x96.png" alt="jacket" className="w-16 h-16 mx-auto mb-4 opacity-40" />
      <p className="text-white/50 text-lg font-display">Stats Hidden</p>
      <p className="text-white/30 text-sm mt-2">Pool stats will be revealed when the tournament begins</p>
    </div>
  )
  if (entries.length === 0) return (
    <div className="max-w-2xl mx-auto text-center py-16">
      <p className="text-white/40 text-lg font-display">No entries yet</p>
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto pb-4">
      <div className="mb-4">
        <h2 className="font-display text-2xl text-white">Pool Stats</h2>
        <p className="text-white/40 text-sm mt-0.5">{totalEntries} entries · {allGolfers.length} golfers</p>
      </div>

      {/* My overlap with leader */}
      {myOverlap && (
        <SectionCard
          title={myOverlap.isLeader ? "You're Leading! 🏆" : "Picks in Common with Leader"}
          icon={Star}
        >
          {(() => {
            // Dynamic columns: 4 for ≤8 golfers, 5 for 9-10
            const allRosters = [myOverlap.leaderRoster, ...myOverlap.entryOverlaps.map(e => e.fullRoster)]
            const maxRosterSize = Math.max(...allRosters.map(r => r.length))
            const cols = maxRosterSize >= 9 ? 5 : 4

            const RosterRow = ({ label, playerName, roster, isLeaderRow }) => (
              <div className="px-2 py-2">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <p className="text-xs font-bold text-masters-dark/60 tracking-widest uppercase">{label}</p>
                  {playerName && <p className="text-xs text-masters-dark/40 font-medium">{playerName}</p>}
                </div>
                <div className="grid gap-x-1 gap-y-2" style={{gridTemplateColumns: `repeat(${cols}, 1fr)`}}>
                  {roster.map(g => {
                    const s = lookup(g.name, sm)
                    const gData = golferData.find(x => x.id === g.id)
                    const shared = g.isShared
                    // Leader row: all fully visible. My row: shared = visible, not shared = dimmed
                    const highlight = isLeaderRow || shared
                    return (
                      <div key={g.id} className={`flex flex-col items-center text-center transition-opacity ${highlight ? 'opacity-100' : 'opacity-25'}`}>
                        {g.isRemovedWD ? (
                          <div className="w-9 h-9 rounded-full bg-gray-100 border-2 border-dashed border-gray-300 flex items-center justify-center flex-shrink-0">
                            <span className="text-gray-300 font-bold" style={{fontSize:'9px'}}>WD</span>
                          </div>
                        ) : (
                          <Avatar headshot={gData?.headshot || g.headshot} name={g.name} size="lg" className="border-2 border-masters-green/30" />
                        )}
                        <span className={`font-semibold leading-tight truncate w-full mt-0.5 ${highlight ? 'text-masters-dark/70' : 'text-gray-300'}`} style={{fontSize:'10px'}}>
                          {g.isRemovedWD ? 'WD' : g.name.split(' ').pop()}
                        </span>
                        {!g.isRemovedWD && s && (
                          <span className={`font-bold leading-none ${s.isCut ? 'text-gray-400' : scoreColor(s.totalScore)}`} style={{fontSize:'10px'}}>
                            {s.isCut ? `MC (${fmtScore(mcEffectiveScore(s))})` : s.isWD ? `WD (${fmtScore(mcEffectiveScore(s))})` : fmtScore(s.totalScore)}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )

            const allMyIds = new Set(myEntries.flatMap(e => e.golferIds || []))
            const leaderRosterWithShared = myOverlap.leaderRoster.map(g => ({ ...g, isShared: allMyIds.has(g.id) }))

            return (
              <>
                {/* Leader section — tight green border */}
                <div className="mx-2 mt-2 mb-1 rounded-xl border-2 border-masters-green/40 bg-masters-green/5">
                  <RosterRow
                    label={myOverlap.leaderName}
                    playerName={myOverlap.leaderPlayerName}
                    roster={leaderRosterWithShared}
                    isLeaderRow
                  />
                </div>
                {/* My entries */}
                {myOverlap.entryOverlaps.map((eo, i) => (
                  <div key={i} className="border-t border-gray-100">
                    <RosterRow label={eo.entryName} playerName={eo.playerName} roster={eo.fullRoster} />
                  </div>
                ))}
              </>
            )
          })()}
        </SectionCard>
      )}

      {/* My Roster Ownership */}
      {myRosterOwnership.length > 0 && (
        <SectionCard title="My Roster Ownership" icon={Users}>
          {myRosterOwnership.map((entry, ei) => (
            <div key={ei} className={ei > 0 ? 'border-t border-gray-100' : ''}>
              {myRosterOwnership.length > 1 && (
                <p className="text-xs font-bold text-masters-dark/40 tracking-widest uppercase px-4 pt-2.5 pb-1">{entry.entryName}</p>
              )}
              <div className="px-4 pb-2.5 pt-1 space-y-1.5">
                {entry.golfers.map(g => (
                  <div key={g.id} className="flex items-center gap-2">
                    <Avatar headshot={g.headshot} name={g.name} />
                    <span className="text-xs font-medium text-gray-700 flex-1 truncate">{g.name}</span>
                    <span className="text-xs text-gray-400 font-semibold w-10 text-right flex-shrink-0">{g.pct}%</span>
                    <div className="w-[25%] flex-shrink-0 flex items-center justify-center">
                      {isActive && g.score && (
                        <span className={`text-xs font-bold ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                          {g.score.isCut ? `MC (${fmtScore(mcEffectiveScore(g.score))})` : g.score.isWD ? `WD (${fmtScore(mcEffectiveScore(g.score))})` : fmtScore(g.score.totalScore)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </SectionCard>
      )}

      {/* Past Champions */}
      {pastChampions.length > 0 && (
        <SectionCard title="Past Pool Champions" icon={Award}>
          {/* Leaderboard-style header */}
          <div className="grid grid-cols-12 gap-0 bg-masters-dark/5 border-b border-gray-100 px-3 py-1.5 text-xs font-bold text-masters-dark/40 tracking-widest">
            <div className="col-span-2 text-center">Pos</div>
            <div className="col-span-7 pl-1">Team</div>
            <div className="col-span-3 text-center">Total</div>
          </div>
          {pastChampions.flatMap((champ) =>
            champ.entries.map((e, ei) => {
              const tieCount = rankedEntries.filter(x => x.score === e.score).length
              const isTied = tieCount > 1
              const rankLabel = isTied ? `T${e.rank}` : ordinal(e.rank)
              const rankNum = e.rank
              return (
                <div key={e.id} className="grid grid-cols-12 gap-0 px-3 py-2.5 border-b border-gray-50 last:border-0 items-center">
                  {/* Pos */}
                  <div className="col-span-2 flex flex-col items-center justify-center">
                    <span className={`text-sm font-bold leading-none ${rankNum <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                      {rankLabel}
                    </span>
                  </div>
                  {/* Team */}
                  <div className="col-span-7 pl-1 flex items-center gap-1.5 min-w-0">
                    <img src="/favicon-96x96.png" alt="jacket" className="w-4 h-4 flex-shrink-0 opacity-60" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-bold text-masters-dark truncate">{e.entryName}</p>
                        <p className="text-xs text-masters-green font-medium flex-shrink-0">{champ.name} · {champ.year}</p>
                      </div>
                    </div>
                  </div>
                  {/* Total */}
                  <div className="col-span-3 flex items-center justify-center">
                    <span className={`text-lg font-bold font-display ${scoreColor(e.score)}`}>
                      {fmtScore(e.score)}
                    </span>
                  </div>
                </div>
              )
            })
          )}
        </SectionCard>
      )}

      {/* Difference Makers 🔥 */}
      {hotHand.length > 0 && (
        <SectionCard title="Difference Makers 🔥" icon={Zap}>
          {hotHand.map(g => (
            <div key={g.id} className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0">
              <Avatar headshot={g.headshot} name={g.name} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-800 font-medium truncate">{g.name}</p>
                {g.group && <p className="text-xs text-gray-400 truncate">{g.group}</p>}
              </div>
              <span className="text-xs text-gray-400 font-semibold w-10 text-right flex-shrink-0">{g.pct}%</span>
              <div className="w-[25%] flex-shrink-0 flex items-center justify-center">
                <span className={`text-sm font-bold ${scoreColor(g.score?.totalScore)}`}>{fmtScore(g.score?.totalScore)}</span>
              </div>
            </div>
          ))}
        </SectionCard>
      )}

      {/* Busts */}
      {busts.length > 0 && (
        <SectionCard title="🧊 Busts" icon={AlertTriangle}>
          {busts.map(g => (
            <div key={g.id} className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0">
              <Avatar headshot={g.headshot} name={g.name} />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-800 font-medium truncate">{g.name}</p>
                {g.group && <p className="text-xs text-gray-400 truncate">{g.group}</p>}
              </div>
              <span className="text-xs text-gray-400 font-semibold w-10 text-right flex-shrink-0">{g.pct}%</span>
              <div className="w-[25%] flex-shrink-0 flex items-center justify-center">
                <span className={`text-sm font-bold ${g.score?.isCut ? 'text-gray-400' : scoreColor(g.score?.totalScore)}`}>
                  {g.score?.isCut ? `MC (${fmtScore(mcEffectiveScore(g.score))})` : g.score?.isWD ? `WD (${fmtScore(mcEffectiveScore(g.score))})` : fmtScore(g.score?.totalScore)}
                </span>
              </div>
            </div>
          ))}
        </SectionCard>
      )}

      {/* Ownership by group */}
      <SectionCard title="Ownership by Group" icon={BarChart2}>
        {ownershipByGroup.map(g => {
          const isMostBalanced = g.id === mostBalancedGroup
          const isLeastBalanced = g.id === leastBalancedGroup
          return (
          <div key={g.id} className="px-4 py-2.5 border-b border-gray-50 last:border-0">
            <div className="flex items-center gap-2 mb-1.5">
              <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-wide">{g.name}</p>
              {isMostBalanced && <span className="text-xs bg-masters-green/10 text-masters-green font-semibold px-1.5 py-0.5 rounded-full">Most balanced</span>}
              {isLeastBalanced && <span className="text-xs bg-orange-50 text-orange-500 font-semibold px-1.5 py-0.5 rounded-full">Most top-heavy</span>}
            </div>
            <div className="space-y-1.5">
              {g.golfers.map(gl => (
                <div key={gl.id} className={`flex items-center gap-2 ${gl.picks === 0 ? 'opacity-35' : ''}`}>
                  <span className="text-xs font-medium text-gray-700 flex-1 truncate">{gl.name.split(' ').pop()}</span>
                  <span className="text-xs text-gray-400 font-semibold w-10 text-right flex-shrink-0">{gl.pct}%</span>
                  <div className="w-[25%] flex-shrink-0 flex items-center justify-center">
                    {isActive && gl.score && (
                      <span className={`text-xs font-bold ${gl.score.isCut ? 'text-gray-400' : scoreColor(gl.score.totalScore)}`}>
                        {gl.score.isCut ? `MC (${fmtScore(mcEffectiveScore(gl.score))})` : gl.score.isWD ? `WD (${fmtScore(mcEffectiveScore(gl.score))})` : fmtScore(gl.score.totalScore)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )})}
      </SectionCard>

      {/* Most Picked */}
      <SectionCard title="Most Picked" icon={BarChart2}>
        {popularPicks.map(g => (
          <div key={g.id} className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0">
            <Avatar headshot={g.headshot} name={g.name} />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-800 font-medium truncate">{g.name}</p>
              {g.group && <p className="text-xs text-gray-400 truncate">{g.group}</p>}
            </div>
            <span className="text-xs text-gray-400 font-semibold w-10 text-right flex-shrink-0">{g.pct}%</span>
            <div className="w-[25%] flex-shrink-0 flex items-center justify-center">
              {isActive && g.score && (
                <span className={`text-sm font-bold ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                  {g.score.isCut ? `MC (${fmtScore(mcEffectiveScore(g.score))})` : g.score.isWD ? `WD (${fmtScore(mcEffectiveScore(g.score))})` : fmtScore(g.score.totalScore)}
                </span>
              )}
            </div>
          </div>
        ))}
      </SectionCard>

      {/* Missed Opportunities */}
      {unpickedMissed.length > 0 && (
        <SectionCard title="Missed Opportunities" sub="Unpicked golfers inside the top 50">
          <div className="px-4 pt-2.5 pb-3 flex flex-wrap gap-x-3 gap-y-0.5">
            {unpickedMissed.map(g => (
              <span key={g.id} className="text-sm font-semibold text-gray-700">
                {g.name.split(' ').pop()}
                <span className={`ml-1 text-xs font-bold ${scoreColor(g.score.totalScore)}`}>{fmtScore(g.score.totalScore)}</span>
              </span>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Made Cuts */}
      {cutBreakdown.length > 0 && (
        <SectionCard title="Made Cuts" icon={Award}>
          <div className="px-4 py-2.5">
            {cutBreakdown.map(({ made, count, pct }) => (
              <div key={made} className={`flex items-center gap-2 py-1.5 ${count === 0 ? 'opacity-30' : ''}`}>
                <span className="text-xs font-bold text-masters-dark w-10 flex-shrink-0">{made}/{totalPicksPerRoster}</span>
                <div className="flex-1 bg-gray-200/60 rounded-full h-2.5 overflow-hidden">
                  <div className="h-2.5 rounded-full bg-masters-green/70 transition-all"
                    style={{ width: `${pct}%` }} />
                </div>
                <span className="text-xs text-gray-500 font-semibold w-14 text-right flex-shrink-0">
                  {count} ({pct}%)
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Favorites Roster — most picked per group */}
      {favoritesRoster.length > 0 && (() => {
        const sorted = [...favoritesRoster].sort((a, b) => {
          const aScore = a.golfer.score ? mcEffectiveScore(a.golfer.score) : 0
          const bScore = b.golfer.score ? mcEffectiveScore(b.golfer.score) : 0
          return aScore - bScore
        })
        const countingIds = new Set(sorted.slice(0, countingCount).map(x => x.golfer.id))
        const total = sorted.slice(0, countingCount).reduce((sum, {golfer}) => {
          return sum + (golfer.score ? mcEffectiveScore(golfer.score) : 0)
        }, 0)
        const totalPicks = favoritesRoster.length
        const cols = totalPicks <= 4 ? totalPicks : totalPicks <= 8 ? 4 : 5
        return (
          <SectionCard title="Favorites Roster" right={<span className={`text-lg font-bold font-display ${headerScoreColor(total)}`}>{fmtScore(total)}</span>}>
            <div className="px-3 pt-2.5 pb-3">
              <div className="grid gap-x-2 gap-y-3" style={{gridTemplateColumns: `repeat(${cols}, 1fr)`}}>
                {favoritesRoster.map(({ golfer, groupName }) => {
                  const s = golfer.score
                  const isCounting = countingIds.has(golfer.id)
                  return (
                    <div key={golfer.id} className={`flex flex-col items-center text-center gap-0.5 transition-opacity ${isCounting ? 'opacity-100' : 'opacity-30'}`}>
                      <span className="text-masters-dark/40 font-bold uppercase tracking-wider truncate w-full leading-none" style={{fontSize:'8px'}}>{groupName}</span>
                      <Avatar headshot={golfer.headshot} name={golfer.name} size="lg" />
                      <span className="text-xs text-masters-dark/70 font-semibold truncate w-full leading-tight">
                        {golfer.name.split(' ').pop()}
                      </span>
                      {isActive && s && (
                        <span className={`text-xs font-bold leading-none ${
                          s.isCut || s.isWD ? 'text-gray-400'
                          : s.totalScore < 0 ? 'text-red-400/80'
                          : s.totalScore > 0 ? 'text-gray-800'
                          : 'text-masters-dark/50'
                        }`}>
                          {s.isCut ? `MC (${fmtScore(mcEffectiveScore(s))})` : s.isWD ? `WD (${fmtScore(mcEffectiveScore(s))})` : fmtScore(s.totalScore)}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </SectionCard>
        )
      })()}

      {/* Optimal Roster */}
      {optimalRoster.length > 0 && (() => {
        // Sort by score to identify counting picks (best countingCount)
        const sorted = [...optimalRoster].sort((a, b) => (a.golfer.score?.totalScore || 0) - (b.golfer.score?.totalScore || 0))
        const countingIds = new Set(sorted.slice(0, countingCount).map(x => x.golfer.id))
        const total = sorted.slice(0, countingCount).reduce((sum, {golfer}) => sum + (golfer.score?.totalScore || 0), 0)
        // Total picks = sum of picksPerGroup across all groups (may be > number of groups)
        const totalPicks = optimalRoster.length
        const cols = totalPicks <= 4 ? totalPicks : totalPicks <= 8 ? 4 : 5
        return (
          <SectionCard title="Optimal Roster" right={<span className={`text-lg font-bold font-display ${headerScoreColor(total)}`}>{fmtScore(total)}</span>}>
            <div className="px-3 pt-2.5 pb-3">
              <div className="grid gap-x-2 gap-y-3" style={{gridTemplateColumns: `repeat(${cols}, 1fr)`}}>
                {optimalRoster.map(({ golfer, groupName }) => {
                  const s = golfer.score
                  const isCounting = countingIds.has(golfer.id)
                  return (
                    <div key={golfer.id} className={`flex flex-col items-center text-center gap-0.5 transition-opacity ${isCounting ? 'opacity-100' : 'opacity-30'}`}>
                      <span className="text-masters-dark/40 font-bold uppercase tracking-wider truncate w-full leading-none" style={{fontSize:'8px'}}>{groupName}</span>
                      <Avatar headshot={golfer.headshot} name={golfer.name} size="lg" />
                      <span className="text-xs text-masters-dark/70 font-semibold truncate w-full leading-tight">
                        {golfer.name.split(' ').pop()}
                      </span>
                      <span className={`text-xs font-bold leading-none ${
                        s.isCut || s.isWD ? 'text-gray-400'
                        : s.totalScore < 0 ? 'text-red-400/80'
                        : s.totalScore > 0 ? 'text-gray-800'
                        : 'text-masters-dark/50'
                      }`}>
                        {s.isCut ? `MC (${fmtScore(mcEffectiveScore(s))})` : s.isWD ? `WD (${fmtScore(mcEffectiveScore(s))})` : fmtScore(s.totalScore)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </SectionCard>
        )
      })()}
    </div>
  )
}
