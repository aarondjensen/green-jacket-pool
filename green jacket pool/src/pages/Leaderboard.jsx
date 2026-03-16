import { useState, useEffect, useCallback } from 'react'
import { db, collection, onSnapshot, doc, setDoc, deleteDoc, query, orderBy, scoreDisplay, scoreColor, computeEntryScore, ALL_GOLFERS, GOLFER_GROUPS } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, X, Trophy, Users, RefreshCw } from 'lucide-react'

const positionBadge = (rank) => {
  if (rank === 1) return 'bg-masters-gold text-white'
  if (rank === 2) return 'bg-gray-300 text-gray-700'
  if (rank === 3) return 'bg-amber-600 text-white'
  return 'bg-gray-100 text-gray-500'
}

function TeamCard({ entry, onClose, golferScores }) {
  const scores = (entry.golferIds || []).map(id => {
    const gs = golferScores[id] || {}
    return { id, name: ALL_GOLFERS.find(g => g.id === id)?.name || id, score: gs.totalScore ?? 0, pos: gs.position || '', thru: gs.thru || '-', isCut: gs.isCut || false }
  }).sort((a, b) => a.score - b.score)

  const counting = scores.slice(0, 6)
  const dropped = scores.slice(6)

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="bg-masters-green px-6 py-4 flex items-center justify-between sticky top-0">
          <div>
            <h3 className="font-display text-white text-lg">{entry.entryName}</h3>
            <p className="text-masters-gold text-sm">{entry.firstName} {entry.lastName}</p>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white"><X size={22} /></button>
        </div>
        <div className="p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs uppercase tracking-widest font-semibold text-gray-400">Counting Golfers (Best 6)</span>
            <span className={`text-xl font-bold font-display ${scoreColor(entry.countingScore)}`}>{scoreDisplay(entry.countingScore)}</span>
          </div>
          <div className="space-y-2">
            {counting.map((g, i) => {
              const group = GOLFER_GROUPS.find(grp => grp.golfers.some(gl => gl.id === g.id))
              return (
                <div key={g.id} className="flex items-center gap-3 p-3 bg-masters-cream rounded-xl border border-masters-light">
                  <div className="w-7 h-7 rounded-full bg-masters-green flex items-center justify-center flex-shrink-0">
                    <span className="text-white text-xs font-bold">{i + 1}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-800 text-sm truncate">{g.name}</p>
                    <p className="text-xs text-gray-400">{group?.name}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold text-sm ${g.isCut ? 'text-gray-400' : scoreColor(g.score)}`}>{g.isCut ? 'CUT' : scoreDisplay(g.score)}</p>
                    <p className="text-xs text-gray-400">{g.pos}{g.thru && g.thru !== '-' ? ` • ${g.thru}` : ''}</p>
                  </div>
                </div>
              )
            })}
          </div>
          {dropped.length > 0 && (
            <>
              <p className="text-xs uppercase tracking-widest font-semibold text-gray-400 mt-4 mb-2">Dropped (Worst Score)</p>
              {dropped.map(g => (
                <div key={g.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl opacity-55">
                  <div className="w-7 h-7 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0"><X size={12} className="text-gray-400" /></div>
                  <div className="flex-1"><p className="font-medium text-gray-600 text-sm">{g.name}</p></div>
                  <p className={`font-bold text-sm ${g.isCut ? 'text-gray-400' : scoreColor(g.score)}`}>{g.isCut ? 'CUT' : scoreDisplay(g.score)}</p>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Leaderboard() {
  const { user } = useAuth()
  const [entries, setEntries] = useState([])
  const [golferScores, setGolferScores] = useState({})
  const [settings, setSettings] = useState({})
  const [favorites, setFavorites] = useState(new Set())
  const [search, setSearch] = useState('')
  const [selectedEntry, setSelectedEntry] = useState(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  // Listen to golfer scores
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'golferScores'), (snap) => {
      const scores = {}
      snap.forEach(d => { scores[d.id] = d.data() })
      setGolferScores(scores)
      setLastUpdated(new Date())
    })
    return unsub
  }, [])

  // Listen to entries
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'entries'), (snap) => {
      const raw = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      setEntries(raw)
      setLoading(false)
    })
    return unsub
  }, [])

  // Listen to tournament settings
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'tournament'), (snap) => {
      if (snap.exists()) setSettings(snap.data())
    })
    return unsub
  }, [])

  // Listen to user's favorites
  useEffect(() => {
    if (!user) return
    const unsub = onSnapshot(collection(db, 'profiles', user.uid, 'favorites'), (snap) => {
      setFavorites(new Set(snap.docs.map(d => d.id)))
    })
    return unsub
  }, [user])

  const toggleFavorite = async (entryId) => {
    if (!user) return
    const ref = doc(db, 'profiles', user.uid, 'favorites', entryId)
    if (favorites.has(entryId)) {
      await deleteDoc(ref)
    } else {
      await setDoc(ref, { entryId, createdAt: new Date().toISOString() })
    }
  }

  // Compute scores and rank all entries
  const rankedEntries = entries.map(e => ({
    ...e,
    countingScore: computeEntryScore(e.golferIds, golferScores)
  })).sort((a, b) => a.countingScore - b.countingScore).map((e, i, arr) => {
    let rank = i + 1
    if (i > 0 && e.countingScore === arr[i - 1].countingScore) rank = arr[i - 1].rank
    return { ...e, rank }
  })

  const prizeCount = Math.max(1, Math.ceil(rankedEntries.length * ((settings.topPercentPaid || 10) / 100)))

  const filtered = rankedEntries.filter(e => {
    const q = search.toLowerCase()
    return !q || e.entryName?.toLowerCase().includes(q) || e.firstName?.toLowerCase().includes(q) || e.lastName?.toLowerCase().includes(q)
  })

  const favEntries = filtered.filter(e => favorites.has(e.id))
  const otherEntries = filtered.filter(e => !favorites.has(e.id))
  const sorted = [...favEntries, ...otherEntries]

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">
      {/* Stats row */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-2xl p-3 text-center border border-masters-light shadow-sm">
          <p className="text-2xl font-bold font-display text-masters-green">{rankedEntries.length}</p>
          <p className="text-xs text-gray-400 mt-0.5">Teams</p>
        </div>
        <div className="bg-white rounded-2xl p-3 text-center border border-masters-light shadow-sm">
          <p className="text-2xl font-bold font-display text-masters-gold">{prizeCount}</p>
          <p className="text-xs text-gray-400 mt-0.5">Prize Spots</p>
        </div>
        <div className="bg-white rounded-2xl p-3 text-center border border-masters-light shadow-sm flex flex-col items-center justify-center">
          {settings.isActive
            ? <span className="text-green-500 font-bold text-sm flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500 animate-pulse inline-block" /> LIVE</span>
            : <span className="text-gray-400 text-sm font-medium">Pre-Tourney</span>}
          <p className="text-xs text-gray-400 mt-0.5">Status</p>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3.5 top-3.5 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search teams or players..."
          className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
      </div>

      {lastUpdated && <p className="text-xs text-gray-400 mb-3 text-right">Live · updated {lastUpdated.toLocaleTimeString()}</p>}

      {sorted.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <Users size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-medium">{search ? 'No results found' : 'No entries yet'}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {favEntries.length > 0 && (
            <div className="flex items-center gap-2 px-1 mb-1">
              <Star size={12} className="text-masters-gold fill-masters-gold" />
              <span className="text-xs uppercase tracking-widest font-semibold text-masters-gold">Favorites</span>
            </div>
          )}
          {sorted.map((entry, idx) => {
            const isFav = favorites.has(entry.id)
            const inPrize = entry.rank <= prizeCount
            const isLastFav = idx === favEntries.length - 1 && favEntries.length > 0 && otherEntries.length > 0

            return (
              <div key={entry.id}>
                {isLastFav && (
                  <div className="flex items-center gap-2 my-3 px-1">
                    <div className="flex-1 h-px bg-gray-200" />
                    <span className="text-xs uppercase tracking-widest font-semibold text-gray-400">All Teams</span>
                    <div className="flex-1 h-px bg-gray-200" />
                  </div>
                )}
                <div
                  className={`bg-white rounded-2xl border cursor-pointer hover:shadow-md transition-shadow ${isFav ? 'border-masters-gold/50 shadow-md' : 'border-masters-light'}`}
                  onClick={() => setSelectedEntry(entry)}
                >
                  <div className="flex items-center p-3.5 gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold ${positionBadge(entry.rank)}`}>
                      {entry.rank <= 3 ? ['🏆', '🥈', '🥉'][entry.rank - 1] : entry.rank}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-gray-800 text-sm truncate">{entry.entryName}</p>
                        {inPrize && <Trophy size={11} className="text-masters-gold flex-shrink-0" />}
                      </div>
                      <p className="text-xs text-gray-400 truncate">
                        {entry.firstName} {entry.lastName}
                        {!entry.hasPaid && <span className="text-orange-400 ml-1">• Unpaid</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <p className={`text-lg font-bold font-display ${scoreColor(entry.countingScore)}`}>{scoreDisplay(entry.countingScore)}</p>
                        <p className="text-xs text-gray-400">Best 6</p>
                      </div>
                      <button
                        onClick={e => { e.stopPropagation(); toggleFavorite(entry.id) }}
                        className={`p-1.5 rounded-lg transition-colors ${isFav ? 'text-masters-gold' : 'text-gray-300 hover:text-masters-gold'}`}
                      >
                        <Star size={16} className={isFav ? 'fill-masters-gold' : ''} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {selectedEntry && (
        <TeamCard entry={selectedEntry} onClose={() => setSelectedEntry(null)} golferScores={golferScores} />
      )}
    </div>
  )
}
