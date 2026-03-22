import { useState, useEffect, useMemo } from 'react'
import { db, collection, onSnapshot, doc } from '../lib/firebase'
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

const roundColor = (val, isWorst) => {
  if (isWorst) return 'text-orange-500 font-bold'
  if (val === null || val === undefined) return 'text-gray-300'
  if (val < 0) return 'text-red-500 font-semibold'
  if (val > 0) return 'text-blue-600 font-semibold'
  return 'text-gray-500'
}

const totalColor = (s) => {
  if (!s || s.isCut || s.isWD) return 'text-gray-400 font-semibold'
  const n = Number(s.totalScore)
  if (n < 0) return 'text-red-500 font-bold'
  if (n > 0) return 'text-blue-600 font-bold'
  return 'text-gray-600 font-bold'
}

const lastName = (full) => {
  if (!full) return ''
  const parts = full.trim().split(' ')
  return parts.length > 1 ? parts.slice(1).join(' ') : full
}

export default function Players() {
  const [rawScores, setRawScores] = useState([])
  const [syncMeta, setSyncMeta] = useState(null)
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'golferScores'), snap => {
      setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const u2 = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    return () => { u1(); u2() }
  }, [])

  const worstScores = useMemo(() => {
    const active = rawScores.filter(s => !s.isWD && !s.isCut)
    const liveWorst = (rdKey, laterKey) => {
      const played = active.filter(s =>
        s[rdKey] !== 0 || (laterKey && s[laterKey] !== undefined && s[laterKey] !== 0)
      )
      return played.length > 0 ? Math.max(...played.map(s => s[rdKey])) : null
    }
    return {
      rd1: syncMeta?.worstRd1 ?? liveWorst('rd1', 'rd2'),
      rd2: syncMeta?.worstRd2 ?? liveWorst('rd2', 'rd3'),
      rd3: syncMeta?.worstRd3 ?? liveWorst('rd3', 'rd4'),
      rd4: syncMeta?.worstRd4 ?? liveWorst('rd4', null),
    }
  }, [syncMeta, rawScores])

  const sorted = useMemo(() => {
    let players = [...rawScores]
    if (filter === 'active') players = players.filter(s => !s.isCut && !s.isWD)
    if (filter === 'cut') players = players.filter(s => s.isCut || s.isWD)
    if (search.trim()) {
      const q = search.toLowerCase()
      players = players.filter(s => s.fullName?.toLowerCase().includes(q))
    }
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
  const hasRd3 = rawScores.some(s => s.rd3 !== 0 || s.rd4 !== 0)
  const hasRd4 = rawScores.some(s => s.rd4 !== 0)

  const cols = `2rem 1fr 2.2rem 2.2rem${hasRd3 ? ' 2.2rem' : ''}${hasRd4 ? ' 2.2rem' : ''} 2.8rem`

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="font-display text-2xl text-white">Field</h2>
          <p className="text-white/40 text-xs mt-0.5">{rawScores.length} players · {activeCount} active · {cutCount} cut</p>
        </div>
        <button onClick={() => setShowSearch(s => !s)}
          className="p-2 rounded-xl bg-white/10 text-white/60 hover:text-white transition-colors">
          <Search size={16} />
        </button>
      </div>

      {showSearch && (
        <div className="relative mb-3">
          <Search size={14} className="absolute left-3 top-3 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search players..." autoFocus
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
        </div>
      )}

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

      {(worstScores.rd3 !== null || worstScores.rd4 !== null) && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl px-3 py-2 mb-3 flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-orange-600 uppercase tracking-wide">MC Penalty Ref</span>
          {worstScores.rd3 !== null && (
            <span className="text-xs text-orange-700">
              R3 worst: <strong>{fmtRound(worstScores.rd3)}</strong>
              <span className="text-orange-400 ml-1">→ MC gets {fmtRound(worstScores.rd3 + 1)}</span>
            </span>
          )}
          {worstScores.rd4 !== null && (
            <span className="text-xs text-orange-700">
              R4 worst: <strong>{fmtRound(worstScores.rd4)}</strong>
              <span className="text-orange-400 ml-1">→ MC gets {fmtRound(worstScores.rd4 + 1)}</span>
            </span>
          )}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-masters-light overflow-hidden shadow-sm">
        <div className="grid border-b border-gray-100 px-3 py-2 bg-gray-50/80" style={{gridTemplateColumns: cols}}>
          <span />
          <span className="text-xs font-bold text-gray-400">PLAYER</span>
          <span className="text-xs font-bold text-gray-400 text-center">R1</span>
          <span className="text-xs font-bold text-gray-400 text-center">R2</span>
          {hasRd3 && <span className={`text-xs font-bold text-center ${worstScores.rd3 !== null ? 'text-orange-400' : 'text-gray-400'}`}>R3</span>}
          {hasRd4 && <span className={`text-xs font-bold text-center ${worstScores.rd4 !== null ? 'text-orange-400' : 'text-gray-400'}`}>R4</span>}
          <span className="text-xs font-bold text-gray-400 text-right">TOT</span>
        </div>

        <div className="divide-y divide-gray-50">
          {sorted.length === 0 ? (
            <p className="text-center text-gray-400 py-10 text-sm">No players yet</p>
          ) : sorted.map((s, i) => {
            const isMC = s.isCut || s.isWD
            const prevIsMC = i > 0 && (sorted[i-1].isCut || sorted[i-1].isWD)
            const showCutLine = isMC && !prevIsMC
            const isWorstR3 = hasRd3 && worstScores.rd3 !== null && s.rd3 === worstScores.rd3 && !isMC
            const isWorstR4 = hasRd4 && worstScores.rd4 !== null && s.rd4 === worstScores.rd4 && !isMC
            const rd3val = s.rd3 !== 0 ? s.rd3 : (s.rd4 !== 0 ? 0 : null)

            return (
              <div key={s.id}>
                {showCutLine && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 border-y border-red-100">
                    <div className="h-px flex-1 bg-red-200" />
                    <span className="text-xs font-semibold text-red-400 tracking-wider">MISSED CUT</span>
                    <div className="h-px flex-1 bg-red-200" />
                  </div>
                )}
                <div className={`grid items-center px-3 py-2 transition-colors hover:bg-gray-50/50 ${isMC ? 'opacity-50' : ''}`}
                  style={{gridTemplateColumns: cols}}>
                  <div className="flex-shrink-0">
                    {s.headshot
                      ? <img src={s.headshot} alt={s.fullName} className="w-6 h-6 rounded-full object-cover" onError={e => e.target.style.display='none'} />
                      : <div className="w-6 h-6 rounded-full bg-gray-100" />}
                  </div>
                  <span className="text-sm text-gray-800 font-medium truncate pr-1">{lastName(s.fullName)}</span>
                  <span className={`text-xs text-center ${roundColor(s.rd1, false)}`}>{fmtRound(s.rd1)}</span>
                  <span className={`text-xs text-center ${roundColor(s.rd2, false)}`}>{fmtRound(s.rd2)}</span>
                  {hasRd3 && (
                    <span className={`text-xs text-center ${isWorstR3 ? '' : roundColor(rd3val, false)}`}>
                      {isWorstR3
                        ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd3)}</span>
                        : rd3val !== null ? fmtRound(rd3val) : '—'}
                    </span>
                  )}
                  {hasRd4 && (
                    <span className={`text-xs text-center ${isWorstR4 ? '' : roundColor(s.rd4 !== 0 ? s.rd4 : null, false)}`}>
                      {isWorstR4
                        ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd4)}</span>
                        : s.rd4 !== 0 ? fmtRound(s.rd4) : '—'}
                    </span>
                  )}
                  <span className={`text-sm text-right ${totalColor(s)}`}>
                    {isMC ? (s.isWD ? 'WD' : 'MC') : fmtTotal(s)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {sorted.length > 0 && (
        <p className="text-center text-white/30 text-xs mt-3 pb-2">{sorted.length} players shown</p>
      )}
    </div>
  )
}
