import { useState, useEffect, useMemo } from 'react'
import { db, collection, onSnapshot, doc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, ChevronDown } from 'lucide-react'
import { fmtRoundCell, isNotStarted } from '../lib/golfUtils'

const fmtRound = (val) => {
  if (val === null || val === undefined) return '—'
  if (val === 0) return 'E'
  return val > 0 ? `+${val}` : `${val}`
}

const fmtTotal = (s) => {
  if (!s) return '—'
  // If player hasn't started (thru is a tee time string), show the tee time
  if (isNotStarted(s.thru)) {
    // Clean tee time: strip seconds from "10:05:00 AM" → "10:05 AM"
    return (s.thru || '').replace(/:(\d{2})(\s*(AM|PM))/i, '$2').trim() || '—'
  }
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
  if (isNotStarted(s.thru)) return 'text-gray-400 font-medium'
  const n = Number(s.totalScore)
  if (n < 0) return 'text-red-500 font-bold'
  if (n > 0) return 'text-gray-800 font-bold'
  return 'text-gray-600 font-bold'
}

const lastName = (full) => {
  if (!full) return ''
  const parts = full.trim().split(' ')
  if (parts.length < 2) return full
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`
}


const SCORECARD_URL = 'https://us-central1-green-jacket-pool.cloudfunctions.net/getScorecard'

// Map ESPN scoreType to display style
const scoreTypeStyle = (scoreType) => {
  switch (scoreType) {
    case 'EAGLE':
    case 'DOUBLE_EAGLE': return { bg: 'bg-yellow-400', text: 'text-white', shape: 'rounded-full' }
    case 'BIRDIE':       return { bg: 'bg-red-500',    text: 'text-white', shape: 'rounded-full' }
    case 'PAR':          return { bg: '',              text: 'text-gray-500', shape: '' }
    case 'BOGEY':        return { bg: 'bg-gray-700',   text: 'text-white', shape: '' }
    default:             return { bg: 'bg-blue-700',   text: 'text-white', shape: '' } // double bogey+
  }
}

// Scorecard for one player
function Scorecard({ espnId, eventId }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!eventId) { setError('Set ESPN Event ID in Admin → Setup'); setLoading(false); return }
    if (!espnId) { setError('No ESPN ID for this player'); setLoading(false); return }
    fetch(`${SCORECARD_URL}?espnId=${espnId}&eventId=${eventId}`)
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(json => { setData(json); setLoading(false) })
      .catch(() => { setError('Scorecard unavailable'); setLoading(false) })
  }, [espnId, eventId])

  // Default to the in-progress round (partial holes) or the most recent completed round
  const defaultRound = useMemo(() => {
    if (!data?.rounds?.length) return null
    const rounds = data.rounds
    // In-progress = has holes but fewer than 18
    const inProgress = rounds.find(r => r.holes.length > 0 && r.holes.length < 18)
    if (inProgress) return inProgress.number
    // Otherwise most recent completed (highest round number with 18 holes)
    const completed = rounds.filter(r => r.holes.length === 18)
    return completed.length ? completed[completed.length - 1].number : rounds[0].number
  }, [data])

  const [selectedRound, setSelectedRound] = useState(null)
  useEffect(() => {
    if (defaultRound !== null) setSelectedRound(defaultRound)
  }, [defaultRound])

  if (loading) return (
    <div className="flex items-center justify-center py-6">
      <div className="w-5 h-5 border-2 border-masters-green border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (error) return <p className="text-center text-gray-400 text-xs py-4">{error}</p>

  const rounds = data?.rounds || []
  if (!rounds.length) return <p className="text-center text-gray-400 text-xs py-4">No scorecard available</p>

  const round = rounds.find(r => r.number === selectedRound) || rounds[rounds.length - 1]
  const toParStr = round.displayValue || '—'
  const toPar = parseInt(round.displayValue)
  const toParColor = toPar < 0 ? 'text-red-500' : toPar > 0 ? 'text-gray-800' : 'text-gray-500'

  // Augusta National pars for all 18 holes — used to fill unplayed slots
  const AUGUSTA_PARS = [4,5,4,3,4,3,4,5,4, 4,4,3,5,4,5,3,4,4]

  // Always build a full 9-hole half regardless of how many holes have been played.
  // The API may return holes sequentially (not by hole number) so we look up by
  // hole number across ALL returned holes rather than slicing first.
  const padHalf = (allHoles, startHole) =>
    Array.from({ length: 9 }, (_, i) => {
      const holeNum = startHole + i
      // Match by explicit hole number first, then fall back to positional index
      const played = allHoles.find(h => h.number === holeNum)
        || (startHole === 1 ? allHoles[i] : allHoles[9 + i])
      if (played && played.score != null) return { ...played, number: holeNum }
      return { number: holeNum, par: AUGUSTA_PARS[holeNum - 1], score: null, scoreType: null }
    })

  const front = padHalf(round.holes, 1)
  const back  = padHalf(round.holes, 10)

  const renderHalf = (holes, label) => {
    const playedScores = holes.filter(h => h.score !== null)
    const subtotal = playedScores.reduce((s, h) => s + h.score, 0)
    const parTotal = holes.reduce((s, h) => s + h.par, 0)
    return (
      <div className="overflow-x-auto px-2 py-1" style={{WebkitOverflowScrolling:'touch'}}>
        <table className="text-center border-collapse text-xs w-full" style={{tableLayout: 'fixed', minWidth: '320px', maxWidth: '100%'}}>
          <colgroup>
            <col style={{width: '2.8rem'}} />
            {holes.map(h => <col key={h.number} style={{width: '1.7rem'}} />)}
            <col style={{width: '2.2rem'}} />
          </colgroup>
          <thead>
            <tr className="bg-gray-50">
              <td className="text-left text-gray-400 font-semibold px-2 py-1.5 uppercase text-xs">Hole</td>
              {holes.map(h => <td key={h.number} className="text-gray-400 font-semibold py-1.5">{h.number}</td>)}
              <td className="text-gray-500 font-bold py-1.5 px-1">{label}</td>
            </tr>
            <tr className="bg-gray-50/50">
              <td className="text-left text-gray-300 px-2 py-1">Par</td>
              {holes.map(h => <td key={h.number} className="text-gray-300 py-1">{h.par}</td>)}
              <td className="text-gray-400 font-semibold py-1 px-1">{parTotal}</td>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="text-left text-gray-500 px-2 py-2 font-medium">Score</td>
              {holes.map(h => {
                if (h.score === null) {
                  // Unplayed hole — show a neutral dash
                  return (
                    <td key={h.number} className="py-2">
                      <div className="w-6 h-6 flex items-center justify-center text-xs text-gray-200 font-bold mx-auto">—</div>
                    </td>
                  )
                }
                const st = scoreTypeStyle(h.scoreType)
                return (
                  <td key={h.number} className="py-2">
                    <div className={`w-6 h-6 flex items-center justify-center text-xs font-bold mx-auto ${st.bg} ${st.text} ${st.shape}`}>
                      {h.score}
                    </div>
                  </td>
                )
              })}
              <td className="py-2 px-1 font-bold text-gray-700">{playedScores.length > 0 ? subtotal : '—'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className="border-t border-gray-100 bg-gray-50/30">
      {/* Round selector header */}
      <div className="flex items-center justify-between px-3 py-2 bg-white border-b border-gray-100">
        <div className="flex items-center gap-1">
          {rounds.map(r => (
            <button
              key={r.number}
              onClick={() => setSelectedRound(r.number)}
              className={`text-xs font-semibold px-2.5 py-1 rounded-full transition-colors ${
                r.number === round.number
                  ? 'bg-masters-green text-white'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              R{r.number}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className={`text-sm font-bold ${toParColor}`}>{toParStr}</span>
        </div>
      </div>
      {renderHalf(front, 'OUT')}
      {renderHalf(back, 'IN')}
    </div>
  )
}

export default function Players() {
  const { user } = useAuth()
  const [rawScores, setRawScores] = useState([])
  const [syncMeta, setSyncMeta] = useState(null)
  const [entries, setEntries] = useState([])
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
      if (snap.exists()) {
        setSyncMeta(snap.data())
        // syncMeta.eventId is set by the sync function — most reliable source
        if (snap.data().eventId) setEventId(snap.data().eventId)
      }
    })
    const u3 = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists() && snap.data().espnEventId) {
        // Only use as fallback if syncMeta hasn't provided it yet
        setEventId(prev => prev || snap.data().espnEventId)
      }
    })
    const u4 = onSnapshot(collection(db, 'entries'), snap => {
      setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    return () => { u1(); u2(); u3(); u4() }
  }, [])

  const enriched = useMemo(() => rawScores.map(s => {
    if (s.isCut || s.isWD) return s
    const sum = (s.rd1||0) + (s.rd2||0) + (s.rd3||0) + (s.rd4||0)
    if (sum !== (s.totalScore||0)) {
      if (s.rd3 === 0 && s.rd4 === 0) {
        // Only infer rd3 if player is actively playing or finished R3 (not just waiting with a tee time)
        const inRd3 = /^\d+$/.test(s.thru) || s.thru === 'F'
        const inferred = (s.totalScore||0) - (s.rd1||0) - (s.rd2||0)
        if (inferred !== 0 && inRd3) return { ...s, rd3: inferred }
      } else if (s.rd4 === 0) {
        // Only infer rd4 if player is actively playing or finished R4
        const inRd4 = /^\d+$/.test(s.thru) || s.thru === 'F'
        const inferred = (s.totalScore||0) - (s.rd1||0) - (s.rd2||0) - (s.rd3||0)
        if (inferred !== 0 && inRd4) return { ...s, rd4: inferred }
      }
    }
    return s
  }), [rawScores])

  // Build set of ESPN IDs belonging to the current user's team picks
  const myTeamScoreIds = useMemo(() => {
    if (!user) return new Set()
    const myEntries = entries.filter(e => e.userId === user.uid)
    const espnIds = new Set()
    myEntries.forEach(e => {
      (e.golferIds || []).forEach(gid => {
        // golferIds format: "groupId_espnId" — grab the espnId suffix
        const parts = gid.split('_')
        if (parts.length >= 2) espnIds.add(parts[parts.length - 1])
      })
    })
    const matched = new Set()
    rawScores.forEach(s => {
      if (s.espnId && espnIds.has(String(s.espnId))) matched.add(s.id)
    })
    return matched
  }, [user, entries, rawScores])

  // Only check active (non-MC/WD) players to determine which rounds have started.
  // MC/WD players may have ESPN pre-filled penalty scores in rd3/rd4 before those rounds begin.
  const activeOnly = enriched.filter(s => !s.isCut && !s.isWD)
  const hasRd3 = activeOnly.some(s => s.rd3 !== 0 || s.rd4 !== 0)
  const hasRd4 = activeOnly.some(s => s.rd4 !== 0)
  // Active round = highest round with any scores (used for column header highlight + thru-aware display)
  const activeRound = hasRd4 ? 4 : hasRd3 ? 3 : activeOnly.some(s => s.rd2 !== 0) ? 2 : 1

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
    if (filter === 'myteam') players = players.filter(s => myTeamScoreIds.has(s.id))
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
  const myTeamCount = myTeamScoreIds.size
  const cols = `1.2rem 2rem 1fr 2.2rem 2.2rem${hasRd3 ? ' 2.2rem' : ''}${hasRd4 ? ' 2.2rem' : ''} 2.8rem`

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

      <div className="flex gap-2 mb-3 flex-wrap">
        {[
          { key: 'all', label: `All (${rawScores.length})` },
          ...(user && myTeamCount > 0 ? [{ key: 'myteam', label: `My Players (${myTeamCount})` }] : []),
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
                  <ChevronDown size={12} className={`text-gray-300 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                  <div className="flex-shrink-0">
                    {s.headshot
                      ? <img src={s.headshot} alt={s.fullName} className="w-6 h-6 rounded-full object-cover" onError={e => e.target.style.display='none'} />
                      : <div className="w-6 h-6 rounded-full bg-gray-100" />}
                  </div>
                  <span className={`text-sm text-gray-800 font-medium truncate pr-1`}>{lastName(s.fullName)}</span>
                  <span className={`text-xs text-center ${roundColor(s.rd1, false)}`}>{fmtRoundCell(s.rd1, activeRound === 1, s.thru, isMC)}</span>
                  <span className={`text-xs text-center ${roundColor(s.rd2, false)}`}>{fmtRoundCell(s.rd2, activeRound === 2, s.thru, isMC)}</span>
                  {hasRd3 && (
                    <span className={`text-xs text-center ${isWorstR3 ? '' : roundColor(!isMC ? s.rd3 : (s.rd3 !== 0 ? s.rd3 : null), false)}`}>
                      {isWorstR3
                        ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd3)}</span>
                        : fmtRoundCell(s.rd3, activeRound === 3, s.thru, isMC)}
                    </span>
                  )}
                  {hasRd4 && (
                    <span className={`text-xs text-center ${isWorstR4 ? '' : roundColor(s.rd4 !== 0 ? s.rd4 : null, false)}`}>
                      {isWorstR4
                        ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd4)}</span>
                        : isMC ? '—'
                        : fmtRoundCell(s.rd4, activeRound === 4, s.thru, isMC)}
                    </span>
                  )}
                  <span className={`text-sm text-right ${totalColor(s)}`}>
                    {isMC ? (s.isWD ? 'WD' : 'MC') : fmtTotal(s)}
                  </span>

                </button>

                {isExpanded && s.espnId && (
                  <Scorecard espnId={s.espnId} eventId={eventId} />
                )}
                {isExpanded && !s.espnId && (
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