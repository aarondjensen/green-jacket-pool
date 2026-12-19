import { useState, useEffect, useMemo } from 'react'
import { db, collection, onSnapshot, doc, getIdToken } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, ChevronDown } from 'lucide-react'
import { fmtRoundCell, computeWorstRoundScores, timeAgo } from '../lib/golfUtils'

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

// Returns true when fmtRoundCell would show a tee time string instead of a score
const isTeeTimeCell = (val, isActiveRound, thru, isMC, roundTeeTime) => {
  if (!isActiveRound) return false // non-active rounds always show the score
  if (isMC) return false
  if (val !== 0) return false
  // val is 0 for the active round — same logic as fmtRoundCell
  if (!thru || thru === '-' || thru === '0' || thru === 0) return !!roundTeeTime
  if (/^\d+$/.test(thru) && parseInt(thru) > 0) return false // mid-round at even
  return true // tee time or 'F' with tee time
}

const roundColor = (val, isWorst, teeTime = false) => {
  if (teeTime) return 'text-gray-400'
  if (isWorst) return 'text-orange-500 font-bold'
  if (val === null || val === undefined) return 'text-gray-400'
  if (val < 0) return 'text-red-500 font-semibold'
  return 'text-gray-800 font-semibold'
}

const totalColor = (s) => {
  if (!s || s.isCut || s.isWD) return 'text-gray-500 font-semibold'
  const n = Number(s.totalScore)
  if (n < 0) return 'text-red-500 font-bold'
  return 'text-gray-800 font-bold'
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

// Scorecards are fetched on demand and cached per player/event for the session
// (they change slowly; re-opening a row shouldn't re-download them).
const scorecardCache = new Map()
const CACHE_MS = 60_000

async function loadScorecard(espnId, eventId) {
  const key = `${eventId}:${espnId}`
  const hit = scorecardCache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data
  const token = await getIdToken()
  const r = await fetch(`${SCORECARD_URL}?espnId=${encodeURIComponent(espnId)}&eventId=${encodeURIComponent(eventId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!r.ok) throw new Error(`scorecard ${r.status}`)
  const data = await r.json()
  scorecardCache.set(key, { at: Date.now(), data })
  return data
}

// Scorecard for one player
function Scorecard({ espnId, eventId }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!eventId) { setError('Set ESPN Event ID in Admin → Setup'); setLoading(false); return }
    if (!espnId) { setError('No ESPN ID for this player'); setLoading(false); return }
    let cancelled = false
    loadScorecard(espnId, eventId)
      .then(json => { if (!cancelled) { setData(json); setLoading(false) } })
      .catch(() => { if (!cancelled) { setError('Scorecard unavailable'); setLoading(false) } })
    return () => { cancelled = true }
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
  if (error) return <p className="text-center text-gray-500 text-xs py-4">{error}</p>

  const rounds = data?.rounds || []
  if (!rounds.length) return <p className="text-center text-gray-500 text-xs py-4">No scorecard available</p>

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
              <td className="text-left text-gray-500 font-semibold px-2 py-1.5 uppercase text-xs">Hole</td>
              {holes.map(h => <td key={h.number} className="text-gray-500 font-semibold py-1.5">{h.number}</td>)}
              <td className="text-gray-500 font-bold py-1.5 px-1">{label}</td>
            </tr>
            <tr className="bg-gray-50/50">
              <td className="text-left text-gray-400 px-2 py-1">Par</td>
              {holes.map(h => <td key={h.number} className="text-gray-400 py-1">{h.par}</td>)}
              <td className="text-gray-500 font-semibold py-1 px-1">{parTotal}</td>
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
              aria-pressed={r.number === round.number}
              className={`text-xs font-semibold px-2.5 py-1 rounded-full transition-colors ${
                r.number === round.number
                  ? 'bg-masters-green text-white'
                  : 'text-gray-500 hover:text-gray-600'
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

export default function Scores() {
  const { user } = useAuth()
  const [rawScores, setRawScores] = useState([])
  const [syncMeta, setSyncMeta] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])
  const [entries, setEntries] = useState([])
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [filter, setFilter] = useState(() => {
    try { return sessionStorage.getItem('scores_filter') || 'all' } catch { return 'all' }
  })
  const updateFilter = (fn) => {
    setFilter(prev => {
      const next = typeof fn === 'function' ? fn(prev) : fn
      try { sessionStorage.setItem('scores_filter', next) } catch { /* storage unavailable */ }
      return next
    })
  }
  const [expandedId, setExpandedId] = useState(null)
  const [eventId, setEventId] = useState(null)
  const [mcPenaltyRule, setMcPenaltyRule] = useState('worstPlusOne')
  const [sortCol, setSortCol] = useState('tot')  // 'rd1','rd2','rd3','rd4','tot'
  const [sortDir, setSortDir] = useState('asc')   // 'asc' = lowest first (best)

  const handleSort = (col) => {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    } else {
      setSortCol(col)
      setSortDir('asc') // default to best/lowest first
    }
  }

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
      if (snap.exists()) {
        if (snap.data().espnEventId) {
          // Only use as fallback if syncMeta hasn't provided it yet
          setEventId(prev => prev || snap.data().espnEventId)
        }
        setMcPenaltyRule(snap.data().mcPenaltyRule || 'worstPlusOne')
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
  const hasRd3 = true  // Always show all 4 rounds
  const hasRd4 = true
  const rd2Started = activeOnly.some(s => s.rd2 !== 0)
  const rd3Started = activeOnly.some(s => s.rd3 !== 0 || s.rd4 !== 0)
  const rd4Started = activeOnly.some(s => s.rd4 !== 0)

  // Detect if a round is fully complete (no one is currently on the course).
  // Between rounds, thru resets to next round's tee time for everyone — no one has a hole number in thru.
  const anyoneOnCourse = activeOnly.some(s => /^\d+$/.test(s.thru))

  // If no one is on the course but a round has scores, that round is complete.
  // Bump activeRound to the next round so fmtRoundCell treats finished rounds as non-active.
  const activeRound = (() => {
    if (rd4Started) return anyoneOnCourse ? 4 : 4  // R4 is always the last
    if (rd3Started) return anyoneOnCourse ? 3 : 4
    if (rd2Started) return anyoneOnCourse ? 2 : 3
    return anyoneOnCourse ? 1 : 1  // R1 not yet complete or hasn't started
  })()

  const worstScores = useMemo(() => computeWorstRoundScores(syncMeta, rawScores), [syncMeta, rawScores])

  // Compute MC penalty score for a given round — matches mcEffectiveScore in golfUtils
  const mcRoundPenalty = (rdKey) => {
    const worst = worstScores[rdKey]
    if (worst === null) return null
    switch (mcPenaltyRule) {
      case 'worstScore': return worst
      case 'fixed5': return 5
      case 'fixed10': return 10
      default: return worst + 1  // worstPlusOne
    }
  }

  const sorted = useMemo(() => {
    let players = [...enriched]
    if (filter === 'active') players = players.filter(s => !s.isCut && !s.isWD)
    if (filter === 'cut') players = players.filter(s => s.isCut || s.isWD)
    if (filter === 'myteam') players = players.filter(s => myTeamScoreIds.has(s.id))
    if (search.trim()) {
      const q = search.toLowerCase()
      players = players.filter(s => s.fullName?.toLowerCase().includes(q))
    }
    // If no one has a score yet, sort by R1 tee time
    const anyScores = players.some(s => s.rd1 !== 0 || s.rd2 !== 0 || s.isCut || s.isWD)
    if (!anyScores) {
      const parseTeeTime = (t) => {
        if (!t) return 9999
        const m = String(t).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
        if (!m) return 9999
        let h = parseInt(m[1])
        const min = parseInt(m[2])
        const ampm = (m[3] || '').toUpperCase()
        if (ampm === 'PM' && h < 12) h += 12
        if (ampm === 'AM' && h === 12) h = 0
        return h * 60 + min
      }
      return players.sort((a, b) => parseTeeTime(a.teeTime1) - parseTeeTime(b.teeTime1))
    }

    const key = sortCol === 'tot' ? 'totalScore' : sortCol  // rd1, rd2, rd3, rd4, or totalScore
    const dir = sortDir === 'asc' ? 1 : -1

    // Has this player started the tournament at all? (completed at least 1 hole ever)
    // Different from "currently on the course" — a player who finished R1 at E and is
    // waiting for R2 tee time HAS started the tournament.
    const hasTourneyScore = (s) => {
      if (s.isCut || s.isWD) return true
      if (s.rd1 !== 0 || s.rd2 !== 0 || s.rd3 !== 0 || s.rd4 !== 0) return true
      if (s.hasStarted) return true
      if (/^\d+$/.test(s.thru) || s.thru === 'F') return true
      // E at totalScore=0 with a tee time could be "finished R1 at E" or "hasn't teed off".
      // If anyone in the field has R2 data, then everyone has completed R1.
      if (s.totalScore === 0 && rd2Started) return true
      return false
    }

    // Is this player currently on the course for the active round?
    const isOnCourse = (s) => {
      if (s.isCut || s.isWD) return false
      if (/^\d+$/.test(s.thru)) return true  // thru is a hole number
      if (s.thru === 'F') return true         // finished current round
      return false
    }

    const parseTeeTime = (t) => {
      if (!t) return 9999
      const m = String(t).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
      if (!m) return 9999
      let h = parseInt(m[1])
      const min = parseInt(m[2])
      const ampm = (m[3] || '').toUpperCase()
      if (ampm === 'PM' && h < 12) h += 12
      if (ampm === 'AM' && h === 12) h = 0
      return h * 60 + min
    }

    // Get the tee time for the current active round, falling back to thru
    // (between rounds, thru resets to the next round's tee time)
    const getActiveTeeTime = (s) => {
      let tt = 9999
      if (activeRound === 1) tt = parseTeeTime(s.teeTime1)
      else if (activeRound === 2) tt = parseTeeTime(s.teeTime2)
      else if (activeRound === 3) tt = parseTeeTime(s.teeTime3)
      else tt = parseTeeTime(s.teeTime4)
      // If no dedicated tee time field, thru often contains it between rounds
      if (tt === 9999 && s.thru && !/^\d+$/.test(s.thru) && s.thru !== 'F' && s.thru !== '-') {
        tt = parseTeeTime(s.thru)
      }
      return tt
    }

    // Is the user sorting by a round column?
    const sortingByRound = sortCol !== 'tot'
    // Which round number is being sorted? e.g. 'rd1' -> 1, 'rd2' -> 2
    const sortRoundNum = sortingByRound ? parseInt(sortCol.replace('rd', '')) : 0
    // Is the sorted round a completed/past round (not the active one)?
    const sortingCompletedRound = sortingByRound && sortRoundNum < activeRound

    return players.sort((a, b) => {
      const aCut = a.isCut || a.isWD
      const bCut = b.isCut || b.isWD
      // MC/WD always sink to bottom
      if (aCut && !bCut) return 1
      if (!aCut && bCut) return -1

      if (sortingByRound) {
        if (sortingCompletedRound) {
          // Completed round — everyone has a score, just sort by it
          return ((a[key] ?? 0) - (b[key] ?? 0)) * dir
        }
        // Active round: players on the course first, then by score,
        // then not-started players sorted by tee time
        const aOnCourse = isOnCourse(a)
        const bOnCourse = isOnCourse(b)
        if (aOnCourse && !bOnCourse) return -1
        if (!aOnCourse && bOnCourse) return 1
        if (!aOnCourse && !bOnCourse) {
          // Both not on course — sort by tee time
          return getActiveTeeTime(a) - getActiveTeeTime(b)
        }
        // Both on course — sort by round score
        return ((a[key] ?? 0) - (b[key] ?? 0)) * dir
      } else {
        // Sorting by TOT: players with a tournament score sort above those without
        const aHasScore = hasTourneyScore(a)
        const bHasScore = hasTourneyScore(b)
        if (aHasScore && !bHasScore) return -1
        if (!aHasScore && bHasScore) return 1
        if (!aHasScore && !bHasScore) {
          // Neither has started — sort by tee time
          return getActiveTeeTime(a) - getActiveTeeTime(b)
        }
        // Both have scores — sort by totalScore
        return ((a.totalScore ?? 0) - (b.totalScore ?? 0)) * dir
      }
    })
  }, [enriched, search, filter, sortCol, sortDir, activeRound, myTeamScoreIds, rd2Started])

  const activeCount = rawScores.filter(s => !s.isCut && !s.isWD).length
  const cutCount = rawScores.filter(s => s.isCut || s.isWD).length
  const myTeamCount = myTeamScoreIds.size
  // Responsive column widths: chevron, avatar, player name (flex), round cols, total
  const roundCount = 4
  const cols = `0.7rem 1.5rem 1fr${' 2.5rem'.repeat(roundCount)} 2.6rem`

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl text-white">Scores</h2>
          {user && myTeamCount > 0 && (
            <button role="switch" aria-checked={filter === 'myteam'} onClick={() => updateFilter(f => f === 'myteam' ? 'all' : 'myteam')}
              className="flex items-center gap-2 text-xs font-semibold text-white/60 transition-colors">
              <span>My Players</span>
              <div className={`w-9 h-5 rounded-full flex items-center transition-colors px-0.5 ${filter === 'myteam' ? 'bg-masters-gold justify-end' : 'bg-white/20 justify-start'}`}>
                <div className={`w-4 h-4 rounded-full shadow transition-colors ${filter === 'myteam' ? 'bg-white' : 'bg-white/50'}`} />
              </div>
            </button>
          )}
        </div>
        <div className="flex items-center justify-between mt-0.5">
          <p className="text-white/60 text-xs">
            {rawScores.length} players · {activeCount} active · {cutCount} cut
            {syncMeta?.lastSync && timeAgo(syncMeta.lastSync, now) ? ` · Updated ${timeAgo(syncMeta.lastSync, now)}` : ''}
          </p>
          {filter === 'myteam' && (
            <p className="text-white/60 text-xs">{sorted.length} shown</p>
          )}
        </div>
      </div>

      <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
        {/* Column headers */}
        <div className="grid bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 tracking-widest" style={{gridTemplateColumns: cols}}>
          <span />
          <span />
          <span className="flex items-center gap-1.5 min-w-0">
            {!showSearch && <span>PLAYER</span>}
            <button aria-label={showSearch ? 'Close player search' : 'Search players'} aria-expanded={showSearch} onClick={() => { setShowSearch(s => !s); if (showSearch) setSearch('') }}
              className={`flex items-center transition-colors flex-shrink-0 ${showSearch ? 'text-masters-gold' : 'text-white/60 hover:text-white/80'}`}>
              <Search size={12} />
            </button>
            {showSearch && (
              <input aria-label="Search players" value={search} onChange={e => setSearch(e.target.value)} autoFocus
                placeholder="Search..."
                className="flex-1 min-w-0 bg-transparent border-b border-white/30 text-white placeholder-white/30 focus:outline-none focus:border-masters-gold/70 text-xs py-0.5" />
            )}
          </span>
          {['rd1','rd2','rd3','rd4'].map((col, i) => {
            const label = `R${i+1}`
            const isRd3 = col === 'rd3'
            const isRd4 = col === 'rd4'
            if (isRd3 && !hasRd3) return null
            if (isRd4 && !hasRd4) return null
            const isWorst = (isRd3 && worstScores.rd3 !== null) || (isRd4 && worstScores.rd4 !== null)
            const isActiveSort = sortCol === col
            return (
              <button key={col} onClick={() => handleSort(col)}
                aria-label={`Sort by round ${i + 1}${isActiveSort ? `, currently ${sortDir === 'asc' ? 'ascending' : 'descending'}` : ''}`}
                className={`text-center transition-colors ${isActiveSort ? 'text-masters-gold' : isWorst ? 'text-orange-400' : 'text-white/60 hover:text-white/80'}`}>
                {label}{isActiveSort ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            )
          })}
          <button onClick={() => handleSort('tot')}
            aria-label={`Sort by total${sortCol === 'tot' ? `, currently ${sortDir === 'asc' ? 'ascending' : 'descending'}` : ''}`}
            className={`text-right transition-colors ${sortCol === 'tot' ? 'text-masters-gold' : 'text-white/60 hover:text-white/80'}`}>
            TOT{sortCol === 'tot' ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
          </button>
        </div>

        {sorted.length === 0 ? (
          <p className="text-center text-gray-500 py-10 text-sm">No players yet</p>
        ) : sorted.map((s, i) => {
          const isMC = s.isCut || s.isWD
          const prevIsMC = i > 0 && (sorted[i-1].isCut || sorted[i-1].isWD)
          const showCutLine = isMC && !prevIsMC
          const isWorstR3 = hasRd3 && worstScores.rd3 !== null && s.rd3 === worstScores.rd3 && !isMC
          const isWorstR4 = hasRd4 && worstScores.rd4 !== null && s.rd4 === worstScores.rd4 && !isMC
          const isExpanded = expandedId === s.id
          const isEven = i % 2 === 0

          return (
            <div key={s.id}>
              {showCutLine && (
                <div className="flex items-center gap-2 px-3 py-1 bg-masters-green/10 border-y-2 border-masters-dark/20">
                  <div className="flex-1 h-px bg-masters-dark/20" />
                  <span className="text-xs font-bold text-masters-dark/50 tracking-widest uppercase">Missed Cut</span>
                  <div className="flex-1 h-px bg-masters-dark/20" />
                </div>
              )}
              <button
                onClick={() => setExpandedId(isExpanded ? null : s.id)}
                aria-expanded={isExpanded}
                className={`w-full grid items-center px-3 py-2.5 transition-colors text-left border-b border-masters-board-border
                  ${isEven ? 'bg-[#f5f2e9]' : ''}
                  ${isExpanded ? 'bg-masters-green/5' : 'hover:bg-masters-gold/10'}
                  ${isMC ? 'opacity-50' : ''}`}
                style={{gridTemplateColumns: cols}}>
                <ChevronDown size={12} className={`text-masters-dark/55 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                <div className="flex-shrink-0">
                  {s.headshot
                    ? <img src={s.headshot} alt={s.fullName} className="w-6 h-6 rounded-full object-cover" onError={e => e.target.style.display='none'} />
                    : <div className="w-6 h-6 rounded-full bg-gray-100" />}
                </div>
                <span className="text-sm text-masters-dark font-medium truncate pr-1">{lastName(s.fullName)}</span>
                <span className={`text-xs text-center whitespace-nowrap ${roundColor(s.rd1, false, isTeeTimeCell(s.rd1, activeRound === 1, s.thru, isMC, s.teeTime1))}`}>{fmtRoundCell(s.rd1, activeRound === 1, s.thru, isMC, s.teeTime1)}</span>
                <span className={`text-xs text-center whitespace-nowrap ${rd2Started ? roundColor(s.rd2, false, isTeeTimeCell(s.rd2, activeRound === 2, s.thru, isMC, s.teeTime2)) : ''}`}>{rd2Started || activeRound === 2 ? fmtRoundCell(s.rd2, activeRound === 2, s.thru, isMC, s.teeTime2) : '—'}</span>
                {hasRd3 && (
                  <span className={`text-xs text-center whitespace-nowrap ${isWorstR3 ? '' : isMC ? 'text-orange-500 font-bold' : rd3Started ? roundColor(s.rd3, false) : ''}`}>
                    {isWorstR3
                      ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd3)}</span>
                      : isMC && (rd3Started || activeRound >= 3) && mcRoundPenalty('rd3') !== null
                        ? fmtRound(mcRoundPenalty('rd3'))
                        : rd3Started || activeRound === 3 ? fmtRoundCell(s.rd3, activeRound === 3, s.thru, isMC, s.teeTime3) : '—'}
                  </span>
                )}
                {hasRd4 && (
                  <span className={`text-xs text-center whitespace-nowrap ${isWorstR4 ? '' : isMC ? 'text-orange-500 font-bold' : rd4Started ? roundColor(s.rd4, false) : ''}`}>
                    {isWorstR4
                      ? <span className="bg-orange-100 text-orange-600 font-bold rounded px-0.5">{fmtRound(s.rd4)}</span>
                      : isMC && (rd4Started || activeRound >= 4) && mcRoundPenalty('rd4') !== null
                        ? fmtRound(mcRoundPenalty('rd4'))
                        : isMC && (rd3Started || activeRound >= 3) && mcRoundPenalty('rd3') !== null
                          ? fmtRound(mcRoundPenalty('rd3'))
                          : rd4Started || activeRound === 4 ? fmtRoundCell(s.rd4, activeRound === 4, s.thru, isMC, s.teeTime4) : '—'}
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
                <div className="px-4 py-3 text-xs text-gray-500 text-center border-b border-masters-board-border bg-masters-board">
                  Scorecard not available
                </div>
              )}
            </div>
          )
        })}
      </div>

      {sorted.length > 0 && filter !== 'myteam' && (
        <p className="text-center text-white/55 text-xs mt-3 pb-2">{sorted.length} players shown</p>
      )}
    </div>
  )
}