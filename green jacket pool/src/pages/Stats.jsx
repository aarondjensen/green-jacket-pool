import { useState, useEffect } from 'react'
import { db, collection, doc, onSnapshot } from '../lib/firebase'

const fmtScore = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'E'; return n > 0 ? `+${n}` : `${n}` }
const scoreColor = (s) => { const n = Number(s); if (isNaN(n) || n === 0) return 'text-gray-700'; return n < 0 ? 'text-red-600' : 'text-blue-700' }

const normalizeName = (name) =>
  (name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/gi, '').toLowerCase().trim()

export default function Stats() {
  const [entries, setEntries] = useState([])
  const [groups, setGroups] = useState([])
  const [rawScores, setRawScores] = useState([])
  const [settings, setSettings] = useState({})
  const [activeTab, setActiveTab] = useState('popular')

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'entries'), snap => setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u2 = onSnapshot(doc(db, 'settings', 'groups'), snap => { if (snap.exists()) setGroups(snap.data().groups || []) })
    const u3 = onSnapshot(collection(db, 'golferScores'), snap => setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() }))))
    const u4 = onSnapshot(doc(db, 'settings', 'tournament'), snap => { if (snap.exists()) setSettings(snap.data()) })
    return () => { u1(); u2(); u3(); u4() }
  }, [])

  const allGolfers = groups.flatMap(g => g.golfers || [])
  const isActive = settings.isActive

  // Build score lookup
  const scoreMap = {}
  rawScores.forEach(s => {
    if (s.normalizedFullName) scoreMap[s.normalizedFullName] = s
    if (s.normalizedLastName) scoreMap[s.normalizedLastName] = s
  })

  const findScore = (name) => {
    const norm = normalizeName(name)
    if (scoreMap[norm]) return scoreMap[norm]
    const last = norm.split(' ').slice(-1)[0]
    if (scoreMap[last]) return scoreMap[last]
    for (const [key, val] of Object.entries(scoreMap)) {
      if (key.includes(norm) || norm.includes(key)) return val
    }
    return null
  }

  // Count how many times each golfer was picked
  const pickCounts = {}
  entries.forEach(entry => {
    (entry.golferIds || []).forEach(id => {
      pickCounts[id] = (pickCounts[id] || 0) + 1
    })
  })

  const totalEntries = entries.length

  // Most popular picks
  const popularPicks = allGolfers
    .map(g => ({
      ...g,
      picks: pickCounts[g.id] || 0,
      pct: totalEntries > 0 ? Math.round(((pickCounts[g.id] || 0) / totalEntries) * 100) : 0,
      score: findScore(g.name),
    }))
    .filter(g => g.picks > 0)
    .sort((a, b) => b.picks - a.picks)

  // Least picked (potential sleepers)
  const leastPicked = allGolfers
    .map(g => ({
      ...g,
      picks: pickCounts[g.id] || 0,
      pct: totalEntries > 0 ? Math.round(((pickCounts[g.id] || 0) / totalEntries) * 100) : 0,
      score: findScore(g.name),
    }))
    .sort((a, b) => a.picks - b.picks)
    .slice(0, 15)

  // Group breakdown — ownership % per group
  const groupBreakdown = groups.map(g => ({
    ...g,
    golfers: (g.golfers || []).map(gl => ({
      ...gl,
      picks: pickCounts[gl.id] || 0,
      pct: totalEntries > 0 ? Math.round(((pickCounts[gl.id] || 0) / totalEntries) * 100) : 0,
      score: findScore(gl.name),
    })).sort((a, b) => b.picks - a.picks)
  }))

  const tabs = [
    { id: 'popular', label: 'Most Picked' },
    { id: 'groups', label: 'By Group' },
    { id: 'sleepers', label: 'Sleepers' },
  ]

  if (entries.length === 0) return (
    <div className="max-w-2xl mx-auto text-center py-16">
      <p className="text-white/40 text-lg font-display">No entries yet</p>
      <p className="text-white/20 text-sm mt-1">Stats will appear once players submit their teams</p>
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4">
        <h2 className="font-display text-2xl text-white">Pool Stats</h2>
        <p className="text-white/40 text-sm mt-0.5">{totalEntries} entries</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-masters-dark/60 rounded-xl p-1 mb-4 border border-white/10">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors
              ${activeTab === t.id ? 'bg-masters-green text-white shadow-sm' : 'text-white/40 hover:text-white/70'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Most Picked */}
      {activeTab === 'popular' && (
        <div className="bg-white/95 rounded-2xl overflow-hidden border border-masters-board-border shadow-xl">
          <div className="grid grid-cols-12 bg-masters-dark px-3 py-2 text-xs font-bold text-white/60 tracking-widest">
            <div className="col-span-6">Player</div>
            <div className="col-span-3 text-center">Picked</div>
            <div className="col-span-3 text-center">{isActive ? 'Score' : 'Ownership'}</div>
          </div>
          {popularPicks.map((g, i) => (
            <div key={g.id} className={`grid grid-cols-12 px-3 py-2.5 items-center border-b border-gray-50 ${i % 2 === 0 ? 'bg-white' : 'bg-masters-cream/40'}`}>
              <div className="col-span-6 flex items-center gap-2">
                {g.headshot
                  ? <img src={g.headshot} alt={g.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" onError={e => e.target.style.display='none'} />
                  : <div className="w-7 h-7 rounded-full bg-masters-green/20 flex items-center justify-center flex-shrink-0 text-xs font-bold text-masters-green">{g.name.split(' ').map(p=>p[0]).join('').slice(0,2)}</div>
                }
                <span className="text-sm text-gray-700 truncate">{g.name}</span>
              </div>
              <div className="col-span-3 text-center">
                <div className="flex flex-col items-center">
                  <span className="text-sm font-bold text-masters-dark">{g.picks}</span>
                  <div className="w-full bg-gray-100 rounded-full h-1 mt-0.5">
                    <div className="bg-masters-green h-1 rounded-full" style={{width: `${g.pct}%`}} />
                  </div>
                </div>
              </div>
              <div className="col-span-3 text-center">
                {isActive && g.score
                  ? <span className={`text-sm font-bold ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                      {g.score.isCut ? 'CUT' : fmtScore(g.score.totalScore)}
                    </span>
                  : <span className="text-sm text-gray-400">{g.pct}%</span>
                }
              </div>
            </div>
          ))}
        </div>
      )}

      {/* By Group */}
      {activeTab === 'groups' && (
        <div className="space-y-3">
          {groupBreakdown.map(group => (
            <div key={group.id} className="bg-white/95 rounded-2xl overflow-hidden border border-masters-board-border shadow-sm">
              <div className="bg-masters-green/10 px-4 py-2.5 border-b border-masters-board-border">
                <p className="text-sm font-bold text-masters-green">{group.name}</p>
              </div>
              {group.golfers.filter(g => g.picks > 0).map((g, i) => (
                <div key={g.id} className={`flex items-center gap-2.5 px-3 py-2 border-b border-gray-50 last:border-0 ${i % 2 === 0 ? 'bg-white' : 'bg-masters-cream/30'}`}>
                  {g.headshot
                    ? <img src={g.headshot} alt={g.name} className="w-6 h-6 rounded-full object-cover flex-shrink-0" onError={e => e.target.style.display='none'} />
                    : <div className="w-6 h-6 rounded-full bg-masters-green/15 flex items-center justify-center flex-shrink-0 text-xs font-bold text-masters-green">{g.name[0]}</div>
                  }
                  <span className="flex-1 text-sm text-gray-700 truncate">{g.name}</span>
                  <div className="flex items-center gap-2">
                    <div className="w-16 bg-gray-100 rounded-full h-1.5">
                      <div className="bg-masters-green h-1.5 rounded-full" style={{width: `${g.pct}%`}} />
                    </div>
                    <span className="text-xs font-bold text-masters-dark w-8 text-right">{g.pct}%</span>
                  </div>
                  {isActive && g.score && (
                    <span className={`text-xs font-bold w-8 text-right ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                      {g.score.isCut ? 'CUT' : fmtScore(g.score.totalScore)}
                    </span>
                  )}
                </div>
              ))}
              {group.golfers.filter(g => g.picks > 0).length === 0 && (
                <p className="text-xs text-gray-400 text-center py-3">No picks yet</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Sleepers */}
      {activeTab === 'sleepers' && (
        <div className="bg-white/95 rounded-2xl overflow-hidden border border-masters-board-border shadow-xl">
          <div className="px-4 py-3 bg-masters-dark border-b border-masters-board-border">
            <p className="text-xs text-white/60 font-medium">Least picked golfers — potential value</p>
          </div>
          {leastPicked.map((g, i) => (
            <div key={g.id} className={`flex items-center gap-2.5 px-3 py-2.5 border-b border-gray-50 last:border-0 ${i % 2 === 0 ? 'bg-white' : 'bg-masters-cream/30'}`}>
              {g.headshot
                ? <img src={g.headshot} alt={g.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" onError={e => e.target.style.display='none'} />
                : <div className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-xs font-bold text-gray-500">{g.name.split(' ').map(p=>p[0]).join('').slice(0,2)}</div>
              }
              <span className="flex-1 text-sm text-gray-700 truncate">{g.name}</span>
              <span className="text-xs text-gray-400 font-medium">{g.picks === 0 ? 'Unpicked' : `${g.picks} pick${g.picks !== 1 ? 's' : ''}`}</span>
              {isActive && g.score && (
                <span className={`text-sm font-bold w-10 text-right ${g.score.isCut ? 'text-gray-400' : scoreColor(g.score.totalScore)}`}>
                  {g.score.isCut ? 'CUT' : fmtScore(g.score.totalScore)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
