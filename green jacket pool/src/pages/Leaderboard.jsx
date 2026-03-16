import { useState, useEffect } from 'react'
import { db, doc, onSnapshot, setDoc, deleteDoc } from '../lib/firebase'
import { useAuth } from '../context/AuthContext'
import { Search, Star, X, Clock } from 'lucide-react'

const fmtScore = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}
const scoreColor = (score) => {
  const n = Number(score)
  if (isNaN(n) || n === 0) return 'text-gray-700'
  return n < 0 ? 'text-red-700' : 'text-blue-700'
}

// ── Team Card Modal ───────────────────────────────────────────────────────────
function TeamCard({ team, onClose, countingCount }) {
  const players = team.players || []
  const counting = players.slice(0, countingCount)
  const dropped = players.slice(countingCount)

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4" onClick={onClose}>
      <div className="bg-masters-board w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[85vh] overflow-y-auto border border-masters-board-border" onClick={e => e.stopPropagation()}>
        {/* Header — dark green like the site */}
        <div className="bg-masters-dark px-6 py-4 flex items-center justify-between sticky top-0">
          <div>
            <h3 className="font-display text-white text-lg leading-tight">{team.teamName}</h3>
            <div className="flex items-center gap-3 mt-0.5">
              <span className={`text-xl font-bold font-display ${scoreColor(team.score)}`} style={{color: Number(team.score) < 0 ? '#dc2626' : Number(team.score) > 0 ? '#1d4ed8' : '#374151'}}>
                {fmtScore(team.score)}
              </span>
              <span className="text-white/50 text-sm">Rank {team.rank}</span>
              {team.payout > 0 && (
                <span className="bg-masters-gold text-masters-dark text-xs font-bold px-2.5 py-0.5 rounded-full">
                  ${team.payout}
                </span>
              )}
            </div>
          </div>
          <button onClick={onClose} className="text-white/50 hover:text-white p-1"><X size={20} /></button>
        </div>

        <div className="p-4">
          <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-widest mb-2">
            Counting Players (best {countingCount})
          </p>
          <div className="space-y-1.5 mb-4">
            {counting.map((p, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5 bg-white rounded-xl border border-masters-board-border">
                <div className="w-6 h-6 rounded-full bg-masters-green flex items-center justify-center flex-shrink-0">
                  <span className="text-white text-xs font-bold">{i + 1}</span>
                </div>
                <p className="flex-1 font-semibold text-masters-dark text-sm">{p.lastName}</p>
                <span className={`font-bold text-sm ${scoreColor(p.scoreToPar)}`}>{fmtScore(p.scoreToPar)}</span>
              </div>
            ))}
          </div>

          {dropped.length > 0 && (
            <>
              <p className="text-xs font-bold text-masters-dark/50 uppercase tracking-widest mb-2">Dropped</p>
              <div className="space-y-1.5">
                {dropped.map((p, i) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-2.5 bg-white/50 rounded-xl border border-masters-board-border opacity-60">
                    <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                      <X size={10} className="text-gray-400" />
                    </div>
                    <p className="flex-1 text-gray-500 text-sm">{p.lastName}</p>
                    <span className={`font-bold text-sm ${scoreColor(p.scoreToPar)}`}>{fmtScore(p.scoreToPar)}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {team.greenJacketYear && (
            <div className="mt-4 flex items-center gap-2 bg-masters-gold/20 border border-masters-gold/40 rounded-xl px-4 py-2.5">
              <span className="text-xl">🏆</span>
              <p className="text-sm font-semibold text-masters-dark">Green Jacket — {team.greenJacketYear}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Main Leaderboard ──────────────────────────────────────────────────────────
export default function Leaderboard() {
  const { user } = useAuth()
  const [teams, setTeams] = useState([])
  const [settings, setSettings] = useState({})
  const [favorites, setFavorites] = useState(new Set())
  const [search, setSearch] = useState('')
  const [selectedTeam, setSelectedTeam] = useState(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'leaderboard', '2025'), (snap) => {
      if (snap.exists()) { setTeams(snap.data().teams || []); setLastUpdated(new Date()) }
      setLoading(false)
    })
    return unsub
  }, [])

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'tournament'), (snap) => {
      if (snap.exists()) setSettings(snap.data())
    })
    return unsub
  }, [])

  useEffect(() => {
    if (!user) return
    const unsub = onSnapshot(doc(db, 'profiles', user.uid), (snap) => {
      if (snap.exists()) setFavorites(new Set(snap.data().favorites || []))
    })
    return unsub
  }, [user])

  const toggleFavorite = async (teamName) => {
    if (!user) return
    const newFavs = new Set(favorites)
    if (newFavs.has(teamName)) newFavs.delete(teamName)
    else newFavs.add(teamName)
    setFavorites(newFavs)
    await setDoc(doc(db, 'profiles', user.uid), { favorites: [...newFavs] }, { merge: true })
  }

  const countingCount = settings.countingPlayers || 6
  const prizeCount = Math.max(1, Math.ceil(teams.length * ((settings.topPercentPaid || 10) / 100)))

  const filtered = teams.filter(t => {
    const q = search.toLowerCase()
    return !q || t.teamName?.toLowerCase().includes(q) ||
      t.players?.some(p => p.lastName?.toLowerCase().includes(q))
  })

  const favTeams = filtered.filter(t => favorites.has(t.teamName))
  const otherTeams = filtered.filter(t => !favorites.has(t.teamName))
  const sorted = [...favTeams, ...otherTeams]

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">
      {/* Status bar */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          {settings.isActive
            ? <span className="flex items-center gap-1.5 text-xs font-bold text-masters-gold bg-masters-dark/60 px-3 py-1.5 rounded-full border border-masters-gold/30">
                <span className="w-2 h-2 rounded-full bg-masters-gold animate-pulse" />LIVE
              </span>
            : <span className="text-xs text-white/40 bg-masters-dark/40 px-3 py-1.5 rounded-full">Pre-Tournament</span>}
          {lastUpdated && (
            <span className="text-xs text-white/30 flex items-center gap-1">
              <Clock size={10} />{lastUpdated.toLocaleTimeString()}
            </span>
          )}
        </div>
        <span className="text-xs text-white/40">{teams.length} teams • Top {settings.topPercentPaid || 10}% paid</span>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search size={15} className="absolute left-3.5 top-3 text-white/40" />
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search teams or players..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-masters-dark/60 backdrop-blur border border-white/10 text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-masters-gold/50 text-sm" />
      </div>

      {/* Scoreboard */}
      {teams.length === 0 ? (
        <div className="text-center py-16 text-white/30">
          <p className="font-display text-lg">No scores yet</p>
          <p className="text-xs mt-1">Leaderboard will appear once the tournament begins</p>
        </div>
      ) : (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          {/* Column headers */}
          <div className="grid grid-cols-12 gap-0 bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 uppercase tracking-widest">
            <div className="col-span-1 text-center">Pos</div>
            <div className="col-span-7 pl-2">Team</div>
            <div className="col-span-2 text-center hidden sm:block">$</div>
            <div className="col-span-4 sm:col-span-2 text-center">Total</div>
          </div>

          {favTeams.length > 0 && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-gold/10 border-b border-masters-board-border">
              <Star size={11} className="text-masters-green fill-masters-green" />
              <span className="text-xs font-bold text-masters-green uppercase tracking-widest">Favorites</span>
            </div>
          )}

          {sorted.map((team, idx) => {
            const isFav = favorites.has(team.teamName)
            const rankNum = parseInt(team.rank)
            const inPrize = rankNum <= prizeCount
            const isLastFav = idx === favTeams.length - 1 && favTeams.length > 0 && otherTeams.length > 0
            const isEven = idx % 2 === 0

            return (
              <div key={team.teamName}>
                {isLastFav && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-masters-dark/10 border-y border-masters-board-border">
                    <div className="flex-1 h-px bg-masters-board-border" />
                    <span className="text-xs font-bold text-masters-dark/40 uppercase tracking-widest">All Teams</span>
                    <div className="flex-1 h-px bg-masters-board-border" />
                  </div>
                )}

                <div
                  onClick={() => setSelectedTeam(team)}
                  className={`grid grid-cols-12 gap-0 px-3 py-3 cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border last:border-0
                    ${isEven ? 'bg-white/60' : 'bg-masters-board'}
                    ${isFav ? 'bg-masters-gold/15 border-l-2 border-l-masters-green' : ''}`}
                >
                  {/* Position */}
                  <div className="col-span-1 flex items-center justify-center">
                    <span className={`text-sm font-bold ${rankNum <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                      {rankNum <= 3 ? ['🏆','🥈','🥉'][rankNum - 1] : team.rank}
                    </span>
                  </div>

                  {/* Team name + players */}
                  <div className="col-span-7 pl-2">
                    <div className="flex items-center gap-1.5">
                      <p className="font-bold text-masters-dark text-sm leading-tight">{team.teamName}</p>
                      {team.greenJacketYear && <span className="text-xs">🏆</span>}
                    </div>
                    <p className="text-xs text-masters-dark/50 mt-0.5 leading-tight truncate">
                      {(team.players || []).slice(0, countingCount).map(p =>
                        `${p.lastName} (${fmtScore(p.scoreToPar)})`
                      ).join(', ')}
                    </p>
                  </div>

                  {/* Payout */}
                  <div className="col-span-2 hidden sm:flex items-center justify-center">
                    {team.payout > 0
                      ? <span className="text-sm font-bold text-masters-green">${team.payout}</span>
                      : <span className="text-xs text-masters-dark/30">—</span>}
                  </div>

                  {/* Score + favorite */}
                  <div className="col-span-4 sm:col-span-2 flex items-center justify-end gap-1.5">
                    <span className={`text-lg font-bold font-display ${scoreColor(team.score)}`}>
                      {fmtScore(team.score)}
                    </span>
                    <button onClick={e => { e.stopPropagation(); toggleFavorite(team.teamName) }}
                      className={`p-1 rounded transition-colors flex-shrink-0 ${isFav ? 'text-masters-green' : 'text-masters-dark/20 hover:text-masters-green'}`}>
                      <Star size={15} className={isFav ? 'fill-masters-green' : ''} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {selectedTeam && (
        <TeamCard team={selectedTeam} onClose={() => setSelectedTeam(null)} countingCount={countingCount} />
      )}
    </div>
  )
}
