import { useState, useEffect, useMemo } from 'react'
import { db, collection, onSnapshot } from '../lib/firebase'
import { Search } from 'lucide-react'

const fmtRound = (val) => {
  if (val === null || val === undefined) return '—'
  if (val === 0) return 'E'
  return val > 0 ? `+${val}` : `${val}`
}

const fmtTotal = (s) => {
  if (!s) return '—'
  const n = Number(s.totalScore)
  if (isNaN(n)) return '—'
  if (n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}

const roundColor = (val) => {
  if (val === null || val === undefined) return 'text-gray-300'
  if (val < 0) return 'text-red-500'
  if (val > 0) return 'text-blue-600'
  return 'text-gray-500'
}

const totalColor = (s) => {
  if (!s || s.isCut || s.isWD) return 'text-gray-400'
  const n = Number(s.totalScore)
  if (n < 0) return 'text-red-500 font-bold'
  if (n > 0) return 'text-blue-600 font-bold'
  return 'text-gray-600 font-bold'
}

export default function Players() {
  const [rawScores, setRawScores] = useState([])
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [filter, setFilter] = useState('all') // 'all' | 'active' | 'cut'

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'golferScores'), snap => {
      setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    return unsub
  }, [])

  const sorted = useMemo(() => {
    let players = [...rawScores]

    // Filter
    if (filter === 'active') players = players.filter(s => !s.isCut && !s.isWD)
    if (filter === 'cut') players = players.filter(s => s.isCut || s.isWD)

    // Search
    if (search.trim()) {
      const q = search.toLowerCase()
      players = players.filter(s => s.fullName?.toLowerCase().includes(q))
    }

    // Sort: active by totalScore asc, then cut/WD at bottom sorted by totalScore desc
    return players.sort((a, b) => {
      const aCut = a.isCut || a.isWD
      const bCut = b.isCut || b.isWD
      if (aCut && !bCut) return 1
      if (!aCut && bCut) return -1
      return (a.totalScore ?? 0) - (b.totalScore ?? 0)
    })
  }, [rawScores, search, filter])

  const activeCount = rawScores.filter(s => !s.isCut && !s.isWD).length
  const cutCount = rawScores.filter(s => s.isCut || s.isWD).length

  // Determine which rounds have any data
  const hasRd3 = rawScores.some(s => s.rd3 !== 0 || s.rd4 !== 0)
  const hasRd4 = rawScores.some(s => s.rd4 !== 0)

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl text-white">Field</h2>
          <p className="text-white/40 text-xs mt-0.5">{rawScores.length} players · {activeCount} active · {cutCount} cut</p>
        </div>
        <button onClick={() => setShowSearch(s => !s)} className="p-2 rounded-xl bg-white/10 text-white/60 hover:text-white transition-colors">
          <Search size={16} />
        </button>
      </div>

      {/* Search */}
      {showSearch && (
        <div className="relative mb-3">
          <Search size={14} className="absolute left-3 top-3 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search players..."
            autoFocus
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm"
          />
        </div>
      )}

      {/* Filter chips */}
      <div className="flex gap-2 mb-3">
        {[
          { key: 'all', label: `All (${rawScores.length})` },
          { key: 'active', label: `Active (${activeCount})` },
          { key: 'cut', label: `Cut (${cutCount})` },
        ].map(({ key, label }) => (
          <button key={key} onClick={() => setFilter(key)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors ${
              filter === key
                ? 'bg-masters-green text-white border-masters-green'
                : 'bg-white text-gray-500 border-gray-200 hover:border-masters-green/50'
            }`}>
            {label}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-masters-light overflow-hidden shadow-sm">
        {/* Column headers */}
        <div className="grid border-b border-gray-100 px-3 py-2 bg-gray-50/80"
          style={{gridTemplateColumns: '2.5rem 1fr 3rem 3rem 3rem 3rem 3.5rem'}}>
          <span className="text-xs font-bold text-gray-400 text-center">POS</span>
          <span className="text-xs font-bold text-gray-400">PLAYER</span>
          <span className="text-xs font-bold text-gray-400 text-center">R1</span>
          <span className="text-xs font-bold text-gray-400 text-center">R2</span>
          {hasRd3 && <span className="text-xs font-bold text-gray-400 text-center">R3</span>}
          {hasRd4 && <span className="text-xs font-bold text-gray-400 text-center">R4</span>}
          <span className="text-xs font-bold text-gray-400 text-right">TOT</span>
        </div>

        {/* Rows */}
        <div className="divide-y divide-gray-50">
          {sorted.length === 0 ? (
            <p className="text-center text-gray-400 py-10 text-sm">No players yet</p>
          ) : sorted.map((s, i) => {
            const isMC = s.isCut || s.isWD
            const status = s.isWD ? 'WD' : s.isCut ? 'MC' : null
            // Position display
            const pos = isMC ? status : (s.position || '—')
            // Show cut divider
            const prevIsMC = i > 0 && (sorted[i-1].isCut || sorted[i-1].isWD)
            const showCutLine = isMC && !prevIsMC

            return (
              <div key={s.id}>
                {showCutLine && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 border-y border-red-100">
                    <div className="h-px flex-1 bg-red-200" />
                    <span className="text-xs font-semibold text-red-400 tracking-wider">MISSED CUT</span>
                    <div className="h-px flex-1 bg-red-200" />
                  </div>
                )}
                <div className={`grid items-center px-3 py-2.5 hover:bg-gray-50/50 transition-colors ${isMC ? 'opacity-60' : ''}`}
                  style={{gridTemplateColumns: '2.5rem 1fr 3rem 3rem 3rem 3rem 3.5rem'}}>
                  {/* Position */}
                  <span className={`text-xs font-bold text-center ${isMC ? 'text-red-400' : 'text-gray-400'}`}>
                    {pos}
                  </span>
                  {/* Name + headshot */}
                  <div className="flex items-center gap-2 min-w-0">
                    {s.headshot
                      ? <img src={s.headshot} alt={s.fullName}
                          className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                          onError={e => e.target.style.display = 'none'} />
                      : <div className="w-7 h-7 rounded-full bg-masters-green/10 flex-shrink-0" />
                    }
                    <span className="text-sm text-gray-800 font-medium truncate">{s.fullName}</span>
                  </div>
                  {/* R1 */}
                  <span className={`text-xs font-semibold text-center ${roundColor(s.rd1)}`}>
                    {fmtRound(s.rd1)}
                  </span>
                  {/* R2 */}
                  <span className={`text-xs font-semibold text-center ${roundColor(s.rd2)}`}>
                    {fmtRound(s.rd2)}
                  </span>
                  {/* R3 */}
                  {hasRd3 && (
                    <span className={`text-xs font-semibold text-center ${roundColor(s.rd3 || null)}`}>
                      {s.rd3 !== 0 ? fmtRound(s.rd3) : (s.rd4 !== 0 ? 'E' : '—')}
                    </span>
                  )}
                  {/* R4 */}
                  {hasRd4 && (
                    <span className={`text-xs font-semibold text-center ${roundColor(s.rd4 || null)}`}>
                      {s.rd4 !== 0 ? fmtRound(s.rd4) : '—'}
                    </span>
                  )}
                  {/* Total */}
                  <span className={`text-sm text-right ${totalColor(s)}`}>
                    {fmtTotal(s)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {sorted.length > 0 && (
        <p className="text-center text-white/30 text-xs mt-3">{sorted.length} players shown</p>
      )}
    </div>
  )
}
