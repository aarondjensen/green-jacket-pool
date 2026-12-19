import { useState, useEffect } from 'react'
import { db, doc, collection, onSnapshot } from '../lib/firebase'
import { ordinal } from '../lib/golfUtils'
import { editionYear } from '../lib/edition'
import { Trophy, ChevronDown, ChevronUp, Search } from 'lucide-react'

// Newest first, from the upcoming edition back to the first pool in 2016
const FIRST_YEAR = 2016
const YEARS = Array.from({ length: editionYear() - FIRST_YEAR + 1 }, (_, i) => editionYear() - i)

const PRIZE_MONEY_YEARS = [2016, 2017, 2018, 2019, 2020, 2021]

// Strip trailing entry number suffixes: " 2", " - 3", " #2", " (2)", " 2nd" etc.
const stripSuffix = (s) => (s || '')
  .replace(/\s*[-–]\s*\d+$/, '')   // " - 3"
  .replace(/\s+#\d+$/, '')          // " #5"
  .replace(/\s+\(\d+\)$/, '')       // " (2)"
  .replace(/\s+\d+$/, '')           // " 2"
  .trim()

const fmtScore = (s, isPrizeMoney) => {
  const n = Number(s)
  if (isNaN(n)) return '-'
  if (isPrizeMoney) return n > 0 ? `$${Math.round(n).toLocaleString()}` : (n === 0 ? '-' : '-')
  if (n === 0) return 'E'
  return n > 0 ? `+${n}` : `${n}`
}

const scoreColor = (s, isPrizeMoney) => {
  if (isPrizeMoney) return 'text-masters-green'
  const n = Number(s)
  if (n < 0) return 'text-red-500'
  if (n > 0) return 'text-gray-800'
  return 'text-gray-500'
}

function GreenJacketBadge() {
  return <img src="/favicon-96x96.png" alt="Green Jacket" className="w-4 h-4 flex-shrink-0" />
}

export default function History() {
  // Default to the most recent completed edition (the upcoming one has no results yet)
  const [selectedYear, setSelectedYear] = useState(YEARS[1] ?? YEARS[0])
  const [yearMeta, setYearMeta] = useState(null)
  const [entries, setEntries] = useState([])
  const [greenJackets, setGreenJackets] = useState([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState(null)
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)

  // Load green jackets once
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'history', 'greenJackets'), snap => {
      if (snap.exists()) setGreenJackets(snap.data().winners || [])
    })
    return unsub
  }, [])

  // Load selected year
  useEffect(() => {
    setLoading(true)
    setEntries([])
    setExpandedId(null)
    setSearch('')
    setShowSearch(false)

    const unsubMeta = onSnapshot(doc(db, 'history', String(selectedYear)), snap => {
      setYearMeta(snap.exists() ? snap.data() : null)
    })

    const entriesRef = collection(db, 'history', String(selectedYear), 'entries')
    const unsubEntries = onSnapshot(entriesRef, snap => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      docs.sort((a, b) => (a.rankNum || 999) - (b.rankNum || 999))
      setEntries(docs)
      setLoading(false)
    }, () => setLoading(false))

    return () => { unsubMeta(); unsubEntries() }
  }, [selectedYear])

  const greenJacketsThisYear = greenJackets.filter(g => g.year === selectedYear)

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="font-display text-2xl text-white">History</h2>
        <Trophy size={18} className="text-masters-gold" />
      </div>

      {/* Year selector — wraps on mobile */}
      <div className="flex flex-wrap gap-2 mb-4">
        {YEARS.map(year => (
          <button key={year} onClick={() => setSelectedYear(year)} aria-pressed={selectedYear === year}
            className={`px-3 py-1.5 rounded-full text-sm font-bold transition-all
              ${selectedYear === year
                ? 'bg-masters-gold text-masters-dark'
                : 'bg-white/10 text-white/75 hover:bg-white/20 hover:text-white'}`}>
            {year}
          </button>
        ))}
      </div>

      {/* Winner card + entry count */}
      {yearMeta && (
        <div className="mb-4 flex flex-col items-center gap-2">
          {greenJacketsThisYear.length > 0 && (
            <div className="flex flex-col items-center gap-2">
              {greenJacketsThisYear.map((gj, i) => (
                <div key={i} className="flex items-center gap-3 bg-masters-gold/10 border border-masters-gold/30 rounded-2xl px-5 py-3">
                  <img src="/favicon-96x96.png" alt="jacket" className="w-10 h-10 flex-shrink-0" />
                  <div>
                    <p className="text-masters-gold font-bold text-base leading-tight">{gj.name}</p>
                    <p className="text-masters-gold/60 text-xs leading-tight">{selectedYear} Green Jacket</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-white/60 text-xs">{yearMeta.entryCount} entries</p>
        </div>
      )}

      {/* Leaderboard */}
      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
        </div>
      ) : entries.length === 0 ? (
        <div className="text-center py-16">
          <Trophy size={36} className="mx-auto mb-3 text-white/55" />
          <p className="text-white/55 font-display text-lg">No data for {selectedYear}</p>
          <p className="text-white/55 text-sm mt-1">Import the spreadsheet to view historical results</p>
        </div>
      ) : (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          {/* Header — Pos | $ | Team (search) | Total */}
          <div className="grid grid-cols-12 gap-0 bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 tracking-widest">
            <div className="col-span-1 text-center">Pos</div>
            <div className="col-span-2 text-center">$</div>
            <div className="col-span-6 flex items-center gap-1.5 pl-1 min-w-0">
              {!showSearch && <span>Team</span>}
              <button aria-label={showSearch ? 'Close team search' : 'Search teams'} aria-expanded={showSearch} onClick={() => setShowSearch(s => !s)}
                className={`flex items-center gap-1 transition-colors flex-shrink-0 ${showSearch ? 'text-masters-gold' : 'text-white/60 hover:text-white/80'}`}>
                <Search size={12} />
              </button>
              {showSearch && (
                <input aria-label="Search teams" value={search} onChange={e => setSearch(e.target.value)} autoFocus
                  placeholder="Search..."
                  className="flex-1 min-w-0 bg-transparent border-b border-white/30 text-white placeholder-white/30 focus:outline-none focus:border-masters-gold/70 text-xs py-0.5" />
              )}
            </div>
            <div className="col-span-3 text-center">{PRIZE_MONEY_YEARS.includes(selectedYear) ? 'Earnings' : 'Total'}</div>
          </div>

          {entries.filter(e => {
            if (!search) return true
            const q = search.toLowerCase()
            return (e.playerName||'').toLowerCase().includes(q) || (e.teamName||'').toLowerCase().includes(q)
          }).map((entry, idx) => {
            const isExpanded = expandedId === entry.id
            const rankNum = entry.rankNum || 999
            const isTied = String(entry.rank).startsWith('T')
            const rankLabel = rankNum < 999 ? (isTied ? entry.rank : ordinal(rankNum)) : '-'
            const isEven = idx % 2 === 0
            const isGreenJacket = entry.rankNum === 1 && greenJacketsThisYear.length > 0 && greenJacketsThisYear.some(gj => {
              const gjName = (gj.name || '').toLowerCase().trim()
              const gjEmail = (gj.email || '').toLowerCase().trim()
              const entryName = (entry.playerName || '').toLowerCase().trim()
              const teamName = (entry.teamName || '').toLowerCase().trim()
              const entryEmail = (entry.email || '').toLowerCase().trim()
              if (entry.isGreenJacket) return true
              if (gj.userId && entry.userId && gj.userId === entry.userId) return true
              if (gjEmail && entryEmail && gjEmail === entryEmail) return true
              if (gjName && (teamName.includes(gjName) || entryName.includes(gjName) || gjName.includes(entryName))) return true
              return false
            })
            const isPrizeMoney = PRIZE_MONEY_YEARS.includes(selectedYear)

            return (
              <div key={entry.id}>
                <div
                  onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                  role="button" tabIndex={0} aria-expanded={isExpanded}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(isExpanded ? null : entry.id) } }}
                  className={`grid grid-cols-12 gap-0 px-3 py-2.5 cursor-pointer hover:bg-masters-gold/10 transition-colors border-b border-masters-board-border
                    ${isExpanded ? '' : 'last:border-0'}
                    ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}
                >
                  {/* Pos */}
                  <div className="col-span-1 flex items-center justify-center">
                    <span className={`text-sm font-bold ${rankNum <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                      {rankLabel}
                    </span>
                  </div>

                  {/* Payout */}
                  <div className="col-span-2 flex items-center justify-center">
                    {entry.payout > 0 && (
                      <span className="text-xs font-bold text-masters-green">${entry.payout.toLocaleString()}</span>
                    )}
                  </div>

                  {/* Name */}
                  <div className="col-span-6 pl-1 flex items-center gap-1.5 min-w-0">
                    {isGreenJacket && <GreenJacketBadge />}
                    <div className="min-w-0">
                      <p className="font-bold text-masters-dark text-sm truncate">
                        {stripSuffix(entry.playerName || entry.teamName)}
                      </p>
                      {entry.teamName && entry.teamName !== entry.playerName && (
                        <p className="text-xs text-masters-dark/60 truncate leading-tight">
                          {stripSuffix(entry.teamName)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Total */}
                  <div className="col-span-3 flex items-center justify-center">
                    <span className={`text-lg font-bold font-display ${scoreColor(entry.total, isPrizeMoney)}`}>
                      {fmtScore(entry.total, isPrizeMoney)}
                    </span>
                  </div>
                </div>

                {/* Expanded picks row */}
                {isExpanded && (
                  <div className={`px-3 py-2.5 border-b border-masters-board-border ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}>
                    {(() => {
                      const pickList = Array.isArray(entry.picks)
                        ? entry.picks
                        : Object.values(entry.picks || {})
                      if (!pickList.length) return <p className="text-xs text-masters-dark/55 italic">No pick data available</p>
                      return (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {pickList.map((golfer, i) => {
                            const parts = String(golfer).trim().split(' ')
                            const lastName = parts[parts.length - 1]
                            const firstInitial = parts.length > 1 ? parts[0][0] + '.' : ''
                            return (
                              <span key={i} className="text-xs font-semibold text-masters-dark/70">
                                {firstInitial} {lastName}
                              </span>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* All-time Green Jacket roll */}
      {!loading && greenJackets.length > 0 && (
        <div className="mt-6 bg-masters-dark/40 rounded-2xl border border-white/10 p-4">
          <p className="text-xs font-bold text-masters-gold/70 tracking-widest mb-3">GREEN JACKET WINNERS</p>
          <div className="space-y-1.5">
            {[...greenJackets].sort((a,b) => b.year - a.year).map(g => (
              <div key={g.year} className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <GreenJacketBadge />
                  <span className="text-white/80 text-sm font-semibold">{g.name}</span>
                </div>
                <span className="text-white/55 text-xs font-bold">{g.year}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
