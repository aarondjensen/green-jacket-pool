import { useState, useEffect, useMemo } from 'react'
import { db, collection, doc, onSnapshot } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { TrendingUp, TrendingDown, Zap, AlertTriangle, Users, Star, Award, BarChart2 } from 'lucide-react'

const fmtScore = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'E'; return n > 0 ? `+${n}` : `${n}` }
const scoreColor = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'text-gray-600'; return n < 0 ? 'text-red-600' : 'text-blue-700' }
const normalizeName = (n) => (n||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/gi,'').toLowerCase().trim()

const Avatar = ({ headshot, name, size = 'sm' }) => {
  const sz = size === 'sm' ? 'w-7 h-7' : 'w-9 h-9'
  const parts = (name||'').split(' ')
  const initials = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length-1][0]}` : (parts[0]?.[0]||'?')
  const colors = ['#1a5c38','#2d6a4f','#1b4332','#40916c']
  const color = colors[(name?.charCodeAt(0)||0) % colors.length]
  if (headshot) return <img src={headshot} alt={name} className={`${sz} rounded-full object-cover flex-shrink-0`} onError={e => e.target.style.display='none'} />
  return <div className={`${sz} rounded-full flex items-center justify-center flex-shrink-0 text-white font-bold text-xs`} style={{backgroundColor: color}}>{initials.toUpperCase()}</div>
}

const SectionCard = ({ title, icon: Icon, children, color = 'masters-green' }) => (
  <div className="bg-white/95 rounded-2xl overflow-hidden border border-masters-board-border shadow-sm mb-4">
    <div className="flex items-center gap-2 px-4 py-3 bg-masters-dark border-b border-masters-board-border">
      {Icon && <Icon size={14} className="text-masters-gold flex-shrink-0" />}
      <p className="text-xs font-bold text-white tracking-widest uppercase">{title}</p>
    </div>
    {children}
  </div>
)

const Row = ({ left, right, sub, avatar, headshot, highlight }) => (
  <div className={`flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0 ${highlight ? 'bg-masters-gold/5' : ''}`}>
    {(avatar || headshot) && <Avatar headshot={headshot} name={avatar} />}
    <div className="flex-1 min-w-0">
      <p className="text-sm text-gray-800 font-medium truncate">{left}</p>
      {sub && <p className="text-xs text-gray-400 truncate">{sub}</p>}
    </div>
    <div className="flex-shrink-0 text-right">{right}</div>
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
  const [myEntry, setMyEntry] = useState(null)

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'entries'), snap => setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u2 = onSnapshot(doc(db, 'settings', 'groups'), snap => { if (snap.exists()) setGroups(snap.data().groups || []) })
    const u3 = onSnapshot(collection(db, 'golferScores'), snap => setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u4 = onSnapshot(doc(db, 'settings', 'tournament'), snap => { if (snap.exists()) setSettings(snap.data()); setSettingsLoaded(true) })
    const u5 = onSnapshot(collection(db, 'profiles'), snap => {
      const m = {}; snap.forEach(d => { m[d.id] = d.data() }); setProfiles(m)
    })
    return () => { u1(); u2(); u3(); u4(); u5() }
  }, [])

  useEffect(() => {
    if (!user || !entries.length) return
    setMyEntry(entries.find(e => e.userId === user.uid) || null)
  }, [user, entries])

  const isActive = settingsLoaded && !!settings.isActive
  const allGolfers = useMemo(() => groups.flatMap(g => g.golfers || []), [groups])
  const countingCount = settings.countingPlayers || 6

  const worstMadeCutScore = useMemo(() => {
    const madeCut = rawScores.filter(s => !s.isCut && !s.isWD && s.totalScore !== undefined)
    if (madeCut.length === 0) return 0
    return Math.max(...madeCut.map(s => s.totalScore))
  }, [rawScores])
  const totalEntries = entries.length

  const scoreMap = useMemo(() => {
    const m = {}
    rawScores.forEach(s => {
      if (s.normalizedFullName) m[s.normalizedFullName] = s
      if (s.normalizedLastName) m[s.normalizedLastName] = s
    })
    return m
  }, [rawScores])

  const findScore = (name) => {
    const norm = normalizeName(name)
    if (scoreMap[norm]) return scoreMap[norm]
    const last = norm.split(' ').slice(-1)[0]
    if (scoreMap[last]) return scoreMap[last]
    for (const [k, v] of Object.entries(scoreMap)) { if (k.includes(norm) || norm.includes(k)) return v }
    return null
  }

  const pickCounts = useMemo(() => {
    const c = {}
    entries.forEach(e => (e.golferIds || []).forEach(id => { c[id] = (c[id]||0) + 1 }))
    return c
  }, [entries])

  const golferData = useMemo(() => allGolfers.map(g => ({
    ...g,
    picks: pickCounts[g.id] || 0,
    pct: totalEntries > 0 ? Math.round(((pickCounts[g.id]||0) / totalEntries) * 100) : 0,
    score: findScore(g.name),
  })), [allGolfers, pickCounts, totalEntries, scoreMap])

  const computeEntryScore = (golferIds) => {
    const cutPenalty = worstMadeCutScore + 1
    const players = (golferIds||[]).map(id => {
      const g = allGolfers.find(x => x.id === id)
      if (!g) return { score: 0, isCut: false, isWD: false }
      const s = findScore(g.name)
      return { score: s?.totalScore ?? 0, isCut: s?.isCut || false, isWD: s?.isWD || false }
    }).sort((a,b) => a.score - b.score)
    return players.slice(0, countingCount).reduce((sum, p) => {
      return sum + ((p.isCut || p.isWD) ? cutPenalty : p.score)
    }, 0)
  }

  // Ranked leaderboard
  const rankedEntries = useMemo(() => {
    const scored = entries.map(e => ({ ...e, score: computeEntryScore(e.golferIds) })).sort((a,b) => a.score - b.score)
    let rank = 1
    return scored.map((e,i) => { if (i > 0 && e.score !== scored[i-1].score) rank = i+1; return { ...e, rank } })
  }, [entries, allGolfers, scoreMap, countingCount])

  // ── Stats computations ────────────────────────────────────────────────────
  const popularPicks = useMemo(() => [...golferData].filter(g => g.picks > 0).sort((a,b) => b.picks - a.picks).slice(0, 10), [golferData])
  const uniquePicks = useMemo(() => golferData.filter(g => g.picks === 1), [golferData])
  const unpickedGolfers = useMemo(() => golferData.filter(g => g.picks === 0), [golferData])

  const hotHand = useMemo(() => {
    if (!isActive) return []
    return golferData
      .filter(g => g.score && !g.score.isCut && g.picks > 0)
      .map(g => ({ ...g, value: g.score.totalScore - (g.pct / 10) }))
      .sort((a,b) => a.value - b.value)
      .slice(0, 5)
  }, [golferData, isActive])

  const busts = useMemo(() => {
    if (!isActive) return []
    return golferData
      .filter(g => g.score && (g.score.isCut || g.score.totalScore > 5) && g.pct >= 20)
      .sort((a,b) => b.pct - a.pct)
      .slice(0, 5)
  }, [golferData, isActive])

  const movers = useMemo(() => {
    if (!isActive) return { up: [], down: [] }
    const withRound = rankedEntries.map((e, i) => ({
      ...e, rank: e.rank,
    }))
    return {
      up: [...rankedEntries].filter(e => e.rank <= Math.ceil(totalEntries * 0.3)).slice(0, 5),
      down: [...rankedEntries].reverse().filter(e => e.rank > Math.ceil(totalEntries * 0.7)).slice(0, 5),
    }
  }, [rankedEntries, isActive, totalEntries])

  // Unique picks per entry (how many golfers only they have)
  const uniquePicksPerEntry = useMemo(() => {
    return entries.map(e => {
      const unique = (e.golferIds||[]).filter(id => (pickCounts[id]||0) === 1).length
      return { ...e, unique }
    }).sort((a,b) => b.unique - a.unique).slice(0, 5)
  }, [entries, pickCounts])

  // Most common team — find duplicate rosters
  const mostCommonTeam = useMemo(() => {
    const rosterMap = {}
    entries.forEach(e => {
      const key = [...(e.golferIds||[])].sort().join(',')
      if (!rosterMap[key]) rosterMap[key] = { count: 0, entry: e }
      rosterMap[key].count++
    })
    return Object.values(rosterMap).filter(r => r.count > 1).sort((a,b) => b.count - a.count)
  }, [entries])

  // My pick overlap with leader
  const myOverlap = useMemo(() => {
    if (!myEntry || rankedEntries.length === 0) return null
    const leader = rankedEntries[0]
    if (leader.id === myEntry.id) return null
    const myIds = new Set(myEntry.golferIds || [])
    const leaderIds = leader.golferIds || []
    const shared = leaderIds.filter(id => myIds.has(id))
    return { shared: shared.length, total: leaderIds.length, leaderName: leader.entryName }
  }, [myEntry, rankedEntries])

  // Group pick spread
  const groupSpread = useMemo(() => groups.map(g => {
    const golfers = (g.golfers||[]).map(gl => ({ ...gl, picks: pickCounts[gl.id]||0 }))
    const total = golfers.reduce((s,x) => s+x.picks, 0)
    const top = golfers.sort((a,b) => b.picks-a.picks)[0]
    const entropy = total > 0 ? golfers.reduce((s,x) => { const p = x.picks/total; return s - (p > 0 ? p*Math.log2(p) : 0) }, 0) : 0
    return { ...g, golfers, top, entropy: Math.round(entropy * 10) / 10, isChalk: entropy < 1.5 }
  }), [groups, pickCounts])

  // Past winners
  const pastWinners = useMemo(() => Object.entries(profiles).filter(([,p]) => p.isPastWinner).map(([,p]) => p), [profiles])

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
        <div className="bg-masters-gold/10 border border-masters-gold/30 rounded-2xl px-4 py-3 mb-4 flex items-center gap-3">
          <Star size={16} className="text-masters-gold flex-shrink-0" />
          <div>
            <p className="text-sm font-semibold text-white">You share {myOverlap.shared} of {myOverlap.total} picks with the leader</p>
            <p className="text-xs text-white/40">{myOverlap.leaderName}</p>
          </div>
        </div>
      )}

      {/* Hot Hand */}
      {isActive && hotHand.length > 0 && (
        <SectionCard title="Hot Hand" icon={Zap}>
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Low owned, scoring well — biggest value plays</p>
          {hotHand.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub={`${g.pct}% ownership`}
              right={<span className={`text-sm font-bold ${scoreColor(g.score?.totalScore)}`}>{fmtScore(g.score?.totalScore)}</span>} />
          ))}
        </SectionCard>
      )}

      {/* Busts */}
      {isActive && busts.length > 0 && (
        <SectionCard title="Busts" icon={AlertTriangle}>
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Highly owned players struggling or cut</p>
          {busts.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub={`${g.pct}% ownership`}
              right={<span className={`text-sm font-bold ${g.score?.isCut ? 'text-gray-400' : scoreColor(g.score?.totalScore)}`}>{g.score?.isCut ? 'CUT' : fmtScore(g.score?.totalScore)}</span>} />
          ))}
        </SectionCard>
      )}

      {/* Movers */}
      {isActive && (movers.up.length > 0 || movers.down.length > 0) && (
        <SectionCard title="Leaderboard Position" icon={TrendingUp}>
          {movers.up.length > 0 && (
            <>
              <p className="text-xs font-bold text-masters-green px-4 pt-3 pb-1 flex items-center gap-1"><TrendingUp size={11} /> Top of the board</p>
              {movers.up.map(e => (
                <Row key={e.id} left={e.entryName}
                  sub={profiles[e.userId] ? `${profiles[e.userId].firstName} ${profiles[e.userId].lastName}` : ''}
                  right={<div className="text-right"><span className={`text-sm font-bold ${scoreColor(e.score)}`}>{fmtScore(e.score)}</span><p className="text-xs text-gray-400">Rank {e.rank}</p></div>} />
              ))}
            </>
          )}
          {movers.down.length > 0 && (
            <>
              <p className="text-xs font-bold text-red-400 px-4 pt-3 pb-1 flex items-center gap-1"><TrendingDown size={11} /> Bottom of the board</p>
              {movers.down.map(e => (
                <Row key={e.id} left={e.entryName}
                  sub={profiles[e.userId] ? `${profiles[e.userId].firstName} ${profiles[e.userId].lastName}` : ''}
                  right={<div className="text-right"><span className={`text-sm font-bold ${scoreColor(e.score)}`}>{fmtScore(e.score)}</span><p className="text-xs text-gray-400">Rank {e.rank}</p></div>} />
              ))}
            </>
          )}
        </SectionCard>
      )}

      {/* Most Picked */}
      <SectionCard title="Most Picked" icon={BarChart2}>
        {popularPicks.map(g => (
          <div key={g.id} className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-50 last:border-0">
            <Avatar headshot={g.headshot} name={g.name} />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-800 font-medium truncate">{g.name}</p>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="flex-1 bg-gray-100 rounded-full h-1.5">
                  <div className="bg-masters-green h-1.5 rounded-full" style={{width:`${g.pct}%`}} />
                </div>
                <span className="text-xs text-gray-400 flex-shrink-0">{g.pct}%</span>
              </div>
            </div>
            {isActive && g.score && (
              <span className={`text-sm font-bold flex-shrink-0 ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                {g.score.isCut ? 'CUT' : fmtScore(g.score.totalScore)}
              </span>
            )}
          </div>
        ))}
      </SectionCard>

      {/* Group Spread */}
      <SectionCard title="Pick Spread by Group" icon={Users}>
        <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Chalk = everyone picked the same · Spread = lots of variety</p>
        {groupSpread.map(g => (
          <div key={g.id} className="px-4 py-2.5 border-b border-gray-50 last:border-0">
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-xs font-bold text-masters-dark">{g.name}</p>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${g.isChalk ? 'bg-orange-50 text-orange-500' : 'bg-masters-green/10 text-masters-green'}`}>
                {g.isChalk ? 'Chalk' : 'Spread'}
              </span>
            </div>
            <div className="flex gap-1 flex-wrap">
              {g.golfers.filter(x => x.picks > 0).slice(0, 6).map(gl => (
                <span key={gl.id} className="text-xs bg-gray-50 border border-gray-100 rounded-lg px-2 py-0.5 text-gray-600">
                  {gl.name.split(' ').pop()} <span className="text-masters-green font-bold">{gl.picks}</span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </SectionCard>

      {/* Unique Picks */}
      {uniquePicks.length > 0 && (
        <SectionCard title="Unique Picks" icon={Star}>
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Only one person picked these golfers</p>
          {uniquePicks.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub="1 pick · contrarian"
              right={isActive && g.score ? <span className={`text-sm font-bold ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>{g.score.isCut ? 'CUT' : fmtScore(g.score.totalScore)}</span> : <span className="text-xs text-gray-300">—</span>} />
          ))}
        </SectionCard>
      )}

      {/* Most contrarian entries */}
      {uniquePicksPerEntry.length > 0 && (
        <SectionCard title="Most Contrarian Entries" icon={TrendingUp}>
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Entries with the most unique (solo) picks</p>
          {uniquePicksPerEntry.map(e => (
            <Row key={e.id} left={e.entryName}
              sub={profiles[e.userId] ? `${profiles[e.userId].firstName} ${profiles[e.userId].lastName}` : ''}
              right={<span className="text-sm font-bold text-masters-dark">{e.unique} unique</span>} />
          ))}
        </SectionCard>
      )}

      {/* Most common team */}
      {mostCommonTeam.length > 0 && (
        <SectionCard title="Duplicate Rosters" icon={Users}>
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">Multiple entries with identical picks</p>
          {mostCommonTeam.map((r, i) => (
            <Row key={i} left={r.entry.entryName} sub="Same picks as other entries"
              right={<span className="text-sm font-bold text-orange-500">{r.count}× duplicate</span>} />
          ))}
        </SectionCard>
      )}

      {/* Unpicked golfers */}
      {unpickedGolfers.length > 0 && (
        <SectionCard title="Unpicked Golfers">
          <p className="text-xs text-gray-400 px-4 pt-2 pb-1">{unpickedGolfers.length} golfers nobody picked</p>
          <div className="px-4 py-3 flex flex-wrap gap-1.5">
            {unpickedGolfers.map(g => (
              <span key={g.id} className={`text-xs border rounded-lg px-2 py-1 ${isActive && g.score && g.score.totalScore < 0 ? 'border-red-200 bg-red-50 text-red-600 font-semibold' : 'border-gray-100 bg-gray-50 text-gray-500'}`}>
                {g.name.split(' ').pop()}
                {isActive && g.score && <span className="ml-1 font-bold">{fmtScore(g.score.totalScore)}</span>}
              </span>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Past Winners */}
      {pastWinners.length > 0 && (
        <SectionCard title="Past Pool Champions" icon={Award}>
          {pastWinners.map((p, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-50 last:border-0">
              <img src="/favicon-96x96.png" alt="jacket" className="w-6 h-6 flex-shrink-0" />
              <p className="text-sm font-medium text-gray-800">{p.firstName} {p.lastName}</p>
            </div>
          ))}
        </SectionCard>
      )}
    </div>
  )
}
