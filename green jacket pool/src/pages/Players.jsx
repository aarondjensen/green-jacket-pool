import { useState, useEffect, useMemo } from 'react'
import { db, collection, onSnapshot, doc } from '../lib/firebase'
import { Search, ChevronDown } from 'lucide-react'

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
  if (val > 0) return 'text-gray-800 font-semibold'
  return 'text-gray-500'
}

const totalColor = (s) => {
  if (!s || s.isCut || s.isWD) return 'text-gray-400 font-semibold'
  const n = Number(s.totalScore)
  if (n < 0) return 'text-red-500 font-bold'
  if (n > 0) return 'text-gray-800 font-bold'
  return 'text-gray-600 font-bold'
}

const lastName = (full) => {
  if (!full) return ''
  const parts = full.trim().split(' ')
  return parts.length > 1 ? parts.slice(1).join(' ') : full
}

const holeScoreColor = (score, par) => {
  if (score == null || par == null) return 'text-gray-400'
  const diff = score - par
  if (diff <= -2) return 'bg-yellow-400 text-white rounded-full' // eagle or better
  if (diff === -1) return 'bg-red-500 text-white rounded-full'   // birdie
  if (diff === 0) return 'text-gray-600'                          // par
  if (diff === 1) return 'bg-gray-800 text-white'                  // bogey (square)
  return 'bg-blue-700 text-white'                                  // double+
}

const holeScoreShape = (score, par) => {
  if (score == null || par == null) return ''
  const diff = score - par
  if (diff <= -2) return 'rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold mx-auto'
  if (diff === -1) return 'rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold mx-auto'
  if (diff >= 1) return 'w-6 h-6 flex items-center justify-center text-xs font-bold mx-auto'
  return 'w-6 h-6 flex items-center justify-center text-xs font-bold mx-auto'
}

const SCORECARD_URL = 'https://us-central1-green-jacket-pool.cloudfunctions.net/getScorecard'

// Scorecard for one player — fetches via Cloud Function proxy (avoids CORS)
function Scorecard({ espnId, eventId, fullName }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!espnId || !eventId) { setError('No player ID'); setLoading(false); return }
    fetch(`${SCORECARD_URL}?espnId=${espnId}&eventId=${eventId}`)
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(json => { setData(json); setLoading(false) })
      .catch(e => { setError('Scorecard unavailable'); setLoading(false) })
  }, [espnId, eventId])

  if (loading) return (
    <div className="flex items-center justify-center py-6">
      <div className="w-5 h-5 border-2 border-masters-green border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (error) return <p className="text-center text-gray-400 text-xs py-4">{error}</p>

  const rounds = data?.rounds || []
  if (!rounds.length) return <p className="text-center text-gray-400 text-xs py-4">No scorecard available</p>

  return (
    <div className="border-t border-gray-100 bg-gray-50/50">
      {rounds.map((round, ri) => {
        const holes = round.holes || []
        if (!holes.length) return null
        const front = holes.slice(0, 9)
        const back = holes.slice(9, 18)
        const frontScore = front.reduce((s, h) => s + (h.score ?? 0), 0)
        const backScore = back.reduce((s, h) => s + (h.score ?? 0), 0)
        const frontPar = front.reduce((s, h) => s + (h.par ?? 0), 0)
        const backPar = back.reduce((s, h) => s + (h.par ?? 0), 0)
        const totalStrokes = holes.reduce((s, h) => s + (h.score ?? 0), 0)
        const totalPar = holes.reduce((s, h) => s + (h.par ?? 0), 0)
        const toPar = totalStrokes - totalPar

        const renderHoles = (holeSet, startIdx) => (
          <div className="overflow-x-auto">
            <table className="w-full text-center border-collapse" style={{minWidth: '100%'}}>
              <thead>
                <tr className="bg-masters-dark/5">
                  <td className="text-left text-xs text-gray-500 font-semibold px-2 py-1 w-12">Hole</td>
                  {holeSet.map((h, i) => (
                    <td key={i} className="text-xs text-gray-500 font-semibold py-1 w-8">{h.number ?? (startIdx + i + 1)}</td>
                  ))}
                  <td className="text-xs text-gray-500 font-semibold py-1 px-2">{startIdx === 0 ? 'OUT' : 'IN'}</td>
                </tr>
                <tr className="bg-gray-100/60">
                  <td className="text-left text-xs text-gray-400 px-2 py-1">Par</td>
                  {holeSet.map((h, i) => (
                    <td key={i} className="text-xs text-gray-400 py-1">{h.par ?? '—'}</td>
                  ))}
                  <td className="text-xs text-gray-400 py-1 px-2">{startIdx === 0 ? frontPar : backPar}</td>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="text-left text-xs text-gray-500 px-2 py-1.5 font-medium">Score</td>
                  {holeSet.map((h, i) => (
                    <td key={i} className="py-1.5">
                      {h.score != null ? (
                        <div className={`${holeScoreShape(h.score, h.par)} ${holeScoreColor(h.score, h.par)}`}>
                          {h.score}
                        </div>
                      ) : <span className="text-gray-300 text-xs">—</span>}
                    </td>
                  ))}
                  <td className="py-1.5 px-2 text-xs font-bold text-gray-700">
                    {startIdx === 0 ? frontScore || '—' : backScore || '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )

        const toParStr = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `${toPar}`
        const toParColor = toPar < 0 ? 'text-red-500' : toPar > 0 ? 'text-gray-800' : 'text-gray-500'

        return (
          <div key={ri} className="border-b border-gray-100 last:border-0">
            <div className="flex items-center justify-between px-3 py-2 bg-white border-b border-gray-100">
              <span className="text-xs font-bold text-masters-dark/70 uppercase tracking-wider">Round {round.number ?? ri + 1}</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">{totalStrokes} strokes</span>
                <span className={`text-sm font-bold ${toParColor}`}>{toParStr}</span>
              </div>
            </div>
            {renderHoles(front, 0)}
            {back.length > 0 && renderHoles(back, 9)}
            <div className="flex justify-end px-3 py-1.5 bg-white border-t border-gray-100">
              <span className="text-xs text-gray-400 mr-2">TOT</span>
              <span className="text-xs font-bold text-gray-700">{totalStrokes}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default function Players() {
  const [rawScores, setRawScores] = useState([])
  const [syncMeta, setSyncMeta] = useState(null)
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [filter, setFilter] = useState('all')
  const [expandedId, setExpandedId] = useState(null)
  const [eventId, setEventId] = useState(null)

  useEffect(() => {
    const u1 = onSnapshot(collection(db, 'golferScores'), snap => {
      setRawScores(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const u2 = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    const u3 = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists() && snap.data().espnEventId) setEventId(snap.data().espnEventId)
    })
    return () => { u1(); u2(); u3() }
  }, [])

  const enriched = useMemo(() => rawScores.map(s => {
    if (s.isCut || s.isWD) return s
    const sum = (s.rd1||0) + (s.rd2||0) + (s.rd3||0) + (s.rd4||0)
    if (sum !== (s.totalScore||0)) {
      if (s.rd3 === 0 && s.rd4 === 0) {
        const inferred = (s.totalScore||0) - (s.rd1||0) - (s.rd2||0)
        if (inferred !== 0) return { ...s, rd3: inferred }
      } else if (s.rd4 === 0) {
        const inferred = (s.totalScore||0) - (s.rd1||0) - (s.rd2||0) - (s.rd3||0)
        if (inferred !== 0) return { ...s, rd4: inferred }
      }
    }
    return s
  }), [rawScores])

  const hasRd3 = enriched.some(s => s.rd3 !== 0 || s.rd4 !== 0)
  const hasRd4 = enriched.some(s => s.rd4 !== 0)

  const worstScores = useMemo(() => {
    const fromMeta = {
      rd1: syncMeta?.worstRd1 ?? null,
      rd2: syncMeta?.worstRd2 ?? null,
      rd3: syncMeta?.worstRd3 ?? null,
      rd4: syncMeta?.worstRd4 ?? null,
    }
    const active = enriched.filter(s => !s.isWD && !s.isCut)
    const liveWorst = (rdKey, laterKey) => {
      const played = active.filter(s =>
        s[rdKey] !== 0 || (laterKey && s[laterKey] !== undefined && s[laterKey] !== 0)
      )
      return played.length > 0 ? Math.max(...played.map(s => s[rdKey])) : null
    }
    return {
      rd1: fromMeta.rd1 !== null ? fromMeta.rd1 : liveWorst('rd1', 'rd2'),
      rd2: fromMeta.rd2 !== null ? fromMeta.rd2 : liveWorst('rd2', 'rd3'),
      rd3: fromMeta.rd3 !== null ? fromMeta.rd3 : liveWorst('rd3', 'rd4'),
      rd4: fromMeta.rd4 !== null ? fromMeta.rd4 : liveWorst('rd4', null),
    }
  }, [syncMeta, enriched])

  const sorted = useMemo(() => {
    let players = [...enriched]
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
  }, [enriched, search, filter])

  const activeCount = rawScores.filter(s => !s.isCut && !s.isWD).length
  const cutCount = rawScores.filter(s => s.isCut || s.isWD).length
  const cols = `2rem 1fr 2.2rem 2.2rem${hasRd3 ? ' 2.2rem' : ''}${hasRd4 ? ' 2.2rem' : ''} 2.8rem 1.2rem`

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

      <div className="bg-white rounded-2xl border border-masters-light overflow-hidden shadow-sm">
        {/* Column headers */}
        <div className="grid border-b border-gray-100 px-3 py-2 bg-gray-50/80" style={{gridTemplateColumns: cols}}>
          <span />
          <span className="text-xs font-bold text-gray-400">PLAYER</span>
          <span className="text-xs font-bold text-gray-400 text-center">R1</span>
          <span className="text-xs font-bold text-gray-400 text-center">R2</span>
          {hasRd3 && <span className={`text-xs font-bold text-center ${worstScores.rd3 !== null ? 'text-orange-400' : 'text-gray-400'}`}>R3</span>}
          {hasRd4 && <span className={`text-xs font-bold text-center ${worstScores.rd4 !== null ? 'text-orange-400' : 'text-gray-400'}`}>R4</span>}
          <span className="text-xs font-bold text-gray-400 text-right">TOT</span>
          <span />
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
            const isExpanded = expandedId === s.id

            return (
              <div key={s.id}>
                {showCutLine && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-red-50 border-y border-red-100">
                    <div className="h-px flex-1 bg-red-200" />
                    <span className="text-xs font-semibold text-red-400 tracking-wider">MISSED CUT</span>
                    <div className="h-px flex-1 bg-red-200" />
                  </div>
                )}
                <button
                  onClick={() => setExpandedId(isExpanded ? null : s.id)}
                  className={`w-full grid items-center px-3 py-2 transition-colors text-left ${isExpanded ? 'bg-masters-green/5' : 'hover:bg-gray-50/50'} ${isMC ? 'opacity-50' : ''}`}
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
                    <span className={`text-xs text-center ${isWorstR3 ? '' : roundColor(!isMC ? s.rd3 : (s.rd3 !== 0 ? s.rd3 : null), false)}`}>
                      {isWorstR3
                        ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd3)}</span>
                        : (!isMC ? fmtRound(s.rd3) : (s.rd3 !== 0 ? fmtRound(s.rd3) : '—'))}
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
                  <ChevronDown size={12} className={`text-gray-300 ml-1 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                </button>

                {isExpanded && s.espnId && eventId && (
                  <Scorecard espnId={s.espnId} eventId={eventId} fullName={s.fullName} />
                )}
                {isExpanded && (!s.espnId || !eventId) && (
                  <div className="px-4 py-3 text-xs text-gray-400 text-center border-t border-gray-100 bg-gray-50/50">
                    Scorecard not available
                  </div>
                )}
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
