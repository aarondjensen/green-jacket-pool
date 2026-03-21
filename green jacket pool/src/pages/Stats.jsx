import { useState, useEffect, useMemo } from 'react'
import { db, collection, doc, onSnapshot } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { TrendingUp, Zap, AlertTriangle, Users, Star, Award, BarChart2 } from 'lucide-react'

const fmtScore = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'E'; return n > 0 ? `+${n}` : `${n}` }
const scoreColor = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'text-gray-600'; return n < 0 ? 'text-red-600' : 'text-blue-700' }

// Pure utility — no hooks, defined at module level
function norm(n) {
  return (n||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/gi,'').toLowerCase().trim()
}
function lookup(name, map) {
  const n = norm(name)
  if (map[n]) return map[n]
  const last = n.split(' ').pop()
  if (map[last]) return map[last]
  for (const [k, v] of Object.entries(map)) { if (k.includes(n) || n.includes(k)) return v }
  return null
}

const Avatar = ({ headshot, name, size = 'sm' }) => {
  const sz = size === 'sm' ? 'w-7 h-7' : 'w-9 h-9'
  const parts = (name||'').split(' ')
  const initials = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length-1][0]}` : (parts[0]?.[0]||'?')
  const colors = ['#1a5c38','#2d6a4f','#1b4332','#40916c']
  const color = colors[(name?.charCodeAt(0)||0) % colors.length]
  if (headshot) return <img src={headshot} alt={name} className={`${sz} rounded-full object-cover flex-shrink-0`} onError={e => e.target.style.display='none'} />
  return <div className={`${sz} rounded-full flex items-center justify-center flex-shrink-0 text-white font-bold text-xs`} style={{backgroundColor: color}}>{initials.toUpperCase()}</div>
}

const SectionCard = ({ title, icon: Icon, children, sub }) => (
  <div className="bg-white/95 rounded-2xl overflow-hidden border border-masters-board-border shadow-sm mb-4">
    <div className="flex items-center gap-2 px-4 py-3 bg-masters-dark border-b border-masters-board-border">
      {Icon && <Icon size={14} className="text-masters-gold flex-shrink-0" />}
      <p className="text-xs font-bold text-white tracking-widest uppercase">{title}</p>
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
  const [greenJackets, setGreenJackets] = useState([])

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
    return () => { u1(); u2(); u3(); u4(); u5(); u6() }
  }, [])

  const isActive = settingsLoaded && !!settings.isActive
  const countingCount = settings.countingPlayers || 6
  const totalEntries = entries.length

  // Build score map — plain object, no hooks
  const scoreMap = useMemo(() => {
    const m = {}
    rawScores.forEach(s => {
      if (s.normalizedFullName) m[s.normalizedFullName] = s
      if (s.normalizedLastName) m[s.normalizedLastName] = s
    })
    return m
  }, [rawScores])

  const allGolfers = useMemo(() => groups.flatMap(g => g.golfers || []), [groups])

  const worstMadeCutScore = useMemo(() => {
    const made = rawScores.filter(s => !s.isCut && !s.isWD && s.totalScore !== undefined)
    return made.length === 0 ? 0 : Math.max(...made.map(s => s.totalScore))
  }, [rawScores])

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

    const cutPenalty = worstMadeCutScore + 1
    const rankedEntries = entries.map(e => {
      const players = (e.golferIds||[]).map(id => {
        const g = allGolfers.find(x => x.id === id)
        if (!g) return { score: 0, isCut: false, isWD: false }
        const s = lookup(g.name, sm)
        return { score: s?.totalScore ?? 0, isCut: s?.isCut || false, isWD: s?.isWD || false }
      }).sort((a,b) => a.score - b.score)
      return { ...e, score: players.slice(0, countingCount).reduce((sum, p) => sum + ((p.isCut||p.isWD) ? cutPenalty : p.score), 0) }
    }).sort((a,b) => a.score - b.score)
    let rank = 1
    rankedEntries.forEach((e,i) => { if (i > 0 && e.score !== rankedEntries[i-1].score) rank = i+1; e.rank = rank })

    const popularPicks = [...golferData].filter(g => g.picks > 0).sort((a,b) => b.picks - a.picks).slice(0, 10)
    const unpickedGolfers = golferData.filter(g => g.picks === 0)
    const unpickedBelow = unpickedGolfers.filter(g => g.score && g.score.totalScore < 0 && !g.score.isCut && !g.score.isWD).sort((a,b) => a.score.totalScore - b.score.totalScore)
    const unpickedOther = unpickedGolfers.filter(g => !g.score || g.score.totalScore >= 0 || g.score.isCut || g.score.isWD)

    const hotHand = isActive ? golferData.filter(g => g.score && !g.score.isCut && g.picks > 0)
      .map(g => ({ ...g, value: g.score.totalScore - (g.pct / 10) }))
      .sort((a,b) => a.value - b.value).slice(0, 5) : []

    const busts = isActive ? golferData.filter(g => g.score && (g.score.isCut || g.score.totalScore > 5) && g.pct >= 20)
      .sort((a,b) => b.pct - a.pct).slice(0, 5) : []

    const differencemakers = isActive ? golferData.filter(g => {
      if (!g.score || g.score.isCut || g.score.isWD) return false
      const pos = parseInt(g.score.position)
      return g.pct < 25 && !isNaN(pos) && pos <= 25
    }).sort((a,b) => a.score.totalScore - b.score.totalScore) : []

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

    return { golferData, rankedEntries, popularPicks, unpickedBelow, unpickedOther, hotHand, busts, differencemakers, ownershipByGroup, groupSpread, sm }
  }, [scoreMap, allGolfers, pickCounts, totalEntries, groups, entries, countingCount, worstMadeCutScore, isActive])

  const { golferData, rankedEntries, popularPicks, unpickedBelow, unpickedOther, hotHand, busts, differencemakers, ownershipByGroup, groupSpread, sm } = derived

  const myEntry = useMemo(() => user ? entries.find(e => e.userId === user.uid) : null, [user, entries])

  const myOverlap = useMemo(() => {
    if (!myEntry || rankedEntries.length === 0) return null
    const leader = rankedEntries[0]
    if (leader.id === myEntry.id) return null
    const myIds = new Set(myEntry.golferIds || [])
    const leaderIds = new Set(leader.golferIds || [])
    const sharedGolfers = [...leaderIds].filter(id => myIds.has(id)).map(id => allGolfers.find(g => g.id === id)).filter(Boolean)
    const diffGolfers = [...myIds].filter(id => !leaderIds.has(id)).map(id => allGolfers.find(g => g.id === id)).filter(Boolean)
    return { sharedGolfers, diffGolfers, leaderName: leader.entryName }
  }, [myEntry, rankedEntries, allGolfers])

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
        <div className="bg-masters-gold/10 border border-masters-gold/30 rounded-2xl px-4 py-3 mb-4">
          <div className="flex items-center gap-2 mb-2">
            <Star size={14} className="text-masters-gold flex-shrink-0" />
            <p className="text-sm font-semibold text-white">Picks in common with leader</p>
            <span className="text-xs text-white/40 ml-auto truncate">{myOverlap.leaderName}</span>
          </div>
          {myOverlap.sharedGolfers.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {myOverlap.sharedGolfers.map(g => {
                const s = lookup(g.name, sm)
                return (
                  <span key={g.id} className="flex items-center gap-1 bg-masters-green/20 border border-masters-green/30 rounded-lg px-2 py-0.5">
                    <span className="text-xs font-semibold text-masters-green">{g.name.split(' ').pop()}</span>
                    {s && <span className={`text-xs font-bold ${s.isCut ? 'text-gray-400' : scoreColor(s.totalScore)}`}>{s.isCut ? 'CUT' : fmtScore(s.totalScore)}</span>}
                  </span>
                )
              })}
            </div>
          ) : (
            <p className="text-xs text-white/40 mb-2">No picks in common with the leader</p>
          )}
          {myOverlap.diffGolfers.length > 0 && (
            <>
              <p className="text-xs text-white/40 mb-1">Your picks they don't have</p>
              <div className="flex flex-wrap gap-1.5">
                {myOverlap.diffGolfers.map(g => {
                  const s = lookup(g.name, sm)
                  return (
                    <span key={g.id} className="flex items-center gap-1 bg-white/10 border border-white/20 rounded-lg px-2 py-0.5">
                      <span className="text-xs font-semibold text-white/70">{g.name.split(' ').pop()}</span>
                      {s && <span className={`text-xs font-bold ${s.isCut ? 'text-gray-400' : scoreColor(s.totalScore)}`}>{s.isCut ? 'CUT' : fmtScore(s.totalScore)}</span>}
                    </span>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Past Champions */}
      {pastChampions.length > 0 && (
        <SectionCard title="Past Pool Champions" icon={Award} sub="Year won · current leaderboard position">
          {pastChampions.map((champ, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-50 last:border-0">
              <img src="/favicon-96x96.png" alt="jacket" className="w-6 h-6 flex-shrink-0 opacity-80" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-800">{champ.name}</p>
                <p className="text-xs text-masters-green font-medium">{champ.year} champion</p>
              </div>
              {champ.entries.length > 0 ? (
                <div className="flex gap-3 flex-shrink-0">
                  {champ.entries.map(e => (
                    <div key={e.id} className="text-right">
                      <p className="text-xs text-gray-400 leading-none truncate max-w-24">{e.entryName}</p>
                      <div className="flex items-center gap-1 justify-end mt-0.5">
                        <span className="text-xs font-bold text-masters-green">#{e.rank}</span>
                        <span className={`text-sm font-bold ${scoreColor(e.score)}`}>{fmtScore(e.score)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-gray-300 flex-shrink-0 italic">Not entered</span>
              )}
            </div>
          ))}
        </SectionCard>
      )}

      {/* Hot Hand */}
      {hotHand.length > 0 && (
        <SectionCard title="Hot Hand" icon={Zap} sub="Low owned, scoring well — biggest value plays">
          {hotHand.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub={`${g.pct}% ownership`}
              right={<span className={`text-sm font-bold ${scoreColor(g.score?.totalScore)}`}>{fmtScore(g.score?.totalScore)}</span>} />
          ))}
        </SectionCard>
      )}

      {/* Busts */}
      {busts.length > 0 && (
        <SectionCard title="Busts" icon={AlertTriangle} sub="Highly owned players struggling or cut">
          {busts.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub={`${g.pct}% ownership`}
              right={<span className={`text-sm font-bold ${g.score?.isCut ? 'text-gray-400' : scoreColor(g.score?.totalScore)}`}>{g.score?.isCut ? 'CUT' : fmtScore(g.score?.totalScore)}</span>} />
          ))}
        </SectionCard>
      )}

      {/* Ownership by group */}
      <SectionCard title="Ownership by Group" icon={BarChart2} sub="Pick distribution within each group">
        {ownershipByGroup.map(g => (
          <div key={g.id} className="px-4 py-2.5 border-b border-gray-50 last:border-0">
            <p className="text-xs font-bold text-masters-dark/50 mb-1.5 uppercase tracking-wide">{g.name}</p>
            <div className="space-y-1.5">
              {g.golfers.filter(x => x.picks > 0).slice(0, 5).map(gl => (
                <div key={gl.id} className="flex items-center gap-2">
                  <span className="text-xs font-medium text-gray-700 w-24 truncate flex-shrink-0">{gl.name.split(' ').pop()}</span>
                  <div className="flex-1 bg-gray-100 rounded-full h-1.5">
                    <div className="bg-masters-green h-1.5 rounded-full" style={{width:`${gl.pct}%`}} />
                  </div>
                  <span className="text-xs text-gray-400 w-7 text-right flex-shrink-0">{gl.pct}%</span>
                  {isActive && gl.score && (
                    <span className={`text-xs font-bold w-8 text-right flex-shrink-0 ${gl.score.isCut ? 'text-gray-400' : scoreColor(gl.score.totalScore)}`}>
                      {gl.score.isCut ? 'CUT' : fmtScore(gl.score.totalScore)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </SectionCard>

      {/* Pick spread by group */}
      <SectionCard title="Pick Spread by Group" icon={Users} sub="Chalk = one dominant pick · Spread = lots of variety">
        {groupSpread.map(g => {
          const barColors = ['bg-masters-green','bg-yellow-400','bg-blue-400','bg-orange-400','bg-purple-400','bg-pink-400','bg-teal-400','bg-red-400']
          const textColors = ['text-masters-green','text-yellow-600','text-blue-500','text-orange-500','text-purple-500','text-pink-500','text-teal-600','text-red-500']
          return (
            <div key={g.id} className="px-4 py-3 border-b border-gray-50 last:border-0">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-masters-dark">{g.name}</p>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${g.isChalk ? 'bg-orange-50 text-orange-500' : 'bg-masters-green/10 text-masters-green'}`}>
                  {g.isChalk ? 'Chalk' : 'Spread'}
                </span>
              </div>
              <div className="flex h-3 rounded-full overflow-hidden gap-px bg-gray-100">
                {g.golfers.map((gl, i) => {
                  const width = g.total > 0 ? (gl.picks / g.total) * 100 : 0
                  return width > 0 ? (
                    <div key={gl.id} className={`${barColors[i % barColors.length]} h-full`}
                      style={{width:`${width}%`}} title={`${gl.name}: ${gl.picks}`} />
                  ) : null
                })}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5">
                {g.golfers.map((gl, i) => (
                  <span key={gl.id} className={`text-xs font-medium ${textColors[i % textColors.length]}`}>
                    {gl.name.split(' ').pop()} <span className="font-bold">{gl.picks}</span>
                    {isActive && gl.score && !gl.score.isCut && (
                      <span className={`ml-0.5 ${scoreColor(gl.score.totalScore)}`}> {fmtScore(gl.score.totalScore)}</span>
                    )}
                    {isActive && gl.score?.isCut && <span className="text-gray-400 ml-0.5"> CUT</span>}
                  </span>
                ))}
              </div>
            </div>
          )
        })}
      </SectionCard>

      {/* Potential Difference Makers */}
      {differencemakers.length > 0 && (
        <SectionCard title="Potential Difference Makers" icon={Star}
          sub="Under 25% owned, top 25 in the actual tournament — could swing the pool">
          {differencemakers.map(g => (
            <Row key={g.id} headshot={g.headshot} avatar={g.name} left={g.name}
              sub={`${g.pct}% owned · T${g.score?.position || '?'} in field`}
              right={<span className={`text-sm font-bold ${scoreColor(g.score?.totalScore)}`}>{fmtScore(g.score?.totalScore)}</span>} />
          ))}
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

      {/* Unpicked golfers */}
      {(unpickedBelow.length > 0 || unpickedOther.length > 0) && (
        <SectionCard title="Unpicked Golfers" sub={`${unpickedBelow.length + unpickedOther.length} golfers nobody picked`}>
          {unpickedBelow.length > 0 && (
            <div className="px-4 pt-3 pb-2.5 border-b border-gray-100">
              <p className="text-xs font-bold text-red-500 mb-2 flex items-center gap-1">
                <TrendingUp size={11} /> Under par — missed opportunities
              </p>
              <div className="flex flex-wrap gap-1.5">
                {unpickedBelow.map(g => (
                  <span key={g.id} className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1">
                    <span className="text-xs text-gray-700 font-medium">{g.name.split(' ').pop()}</span>
                    <span className={`text-xs font-bold ${scoreColor(g.score.totalScore)}`}>{fmtScore(g.score.totalScore)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {unpickedOther.length > 0 && (
            <div className="px-4 pt-2.5 pb-3">
              {unpickedBelow.length > 0 && <p className="text-xs text-gray-400 font-semibold mb-2">Even par or over</p>}
              <div className="flex flex-wrap gap-1">
                {unpickedOther.map(g => (
                  <span key={g.id} className="text-xs border border-gray-100 bg-gray-50 text-gray-500 rounded-lg px-2 py-0.5 flex items-center gap-1">
                    {g.name.split(' ').pop()}
                    {isActive && g.score && !g.score.isCut && g.score.totalScore !== 0 && (
                      <span className="font-bold text-gray-400">{fmtScore(g.score.totalScore)}</span>
                    )}
                    {isActive && g.score?.isCut && <span className="font-bold text-gray-300">CUT</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  )
}
