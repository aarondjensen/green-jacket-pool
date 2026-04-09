import { useState, useEffect, useMemo } from 'react'
import { db, doc, collection, onSnapshot } from '../lib/firebase'
import { ordinal } from '../lib/golfUtils'
import { DollarSign } from 'lucide-react'

export default function Payouts() {
  const [settings, setSettings] = useState({})
  const [entryCount, setEntryCount] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
      setLoading(false)
    })
    const unsubEntries = onSnapshot(collection(db, 'entries'), snap => {
      setEntryCount(snap.size)
    })
    return () => { unsubSettings(); unsubEntries() }
  }, [])

  const entryFee = parseFloat(settings.entryFee) || 0
  const prizePool = entryFee * entryCount
  const splits = settings.payoutSplits || []
  const splitSum = splits.reduce((s, v) => s + (parseFloat(v) || 0), 0)

  const rows = useMemo(() => {
    if (!splits.length || splitSum === 0 || prizePool === 0) return []
    return splits.map((pct, i) => ({
      place: i + 1,
      pct: ((parseFloat(pct) || 0) / splitSum * 100),
      amount: Math.round(((parseFloat(pct) || 0) / splitSum) * prizePool),
    }))
  }, [splits, splitSum, prizePool])

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="max-w-2xl mx-auto">
      <h2 className="font-display text-2xl text-white mb-3">Payouts</h2>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="bg-white/10 rounded-xl p-3 text-center border border-white/10">
          <p className="text-lg font-bold text-white">{entryCount}</p>
          <p className="text-xs text-white/40">Entries</p>
        </div>
        <div className="bg-masters-gold/15 rounded-xl p-3 text-center border border-masters-gold/20">
          <p className="text-lg font-bold text-masters-gold">${entryFee}</p>
          <p className="text-xs text-white/40">Entry Fee</p>
        </div>
        <div className="bg-masters-green/15 rounded-xl p-3 text-center border border-masters-green/20">
          <p className="text-lg font-bold text-masters-green">${prizePool.toLocaleString()}</p>
          <p className="text-xs text-white/40">Prize Pool</p>
        </div>
      </div>

      {/* Payout table */}
      {rows.length > 0 ? (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          {/* Column headers */}
          <div className="grid grid-cols-12 gap-0 bg-masters-dark px-3 py-2.5 text-xs font-bold text-white/60 tracking-widest">
            <div className="col-span-2 text-center">Place</div>
            <div className="col-span-5">Payout</div>
            <div className="col-span-2 text-center">%</div>
            <div className="col-span-3 text-right pr-1">Amount</div>
          </div>

          {rows.map((row, idx) => {
            const isEven = idx % 2 === 0
            const barWidth = splitSum > 0 ? (row.pct / rows[0].pct) * 100 : 0
            return (
              <div key={row.place}
                className={`grid grid-cols-12 gap-0 px-3 py-3 border-b border-masters-board-border last:border-0
                  ${isEven ? 'bg-white/60' : 'bg-masters-board'}`}>
                {/* Place */}
                <div className="col-span-2 flex items-center justify-center">
                  <span className={`text-sm font-bold ${row.place <= 3 ? 'text-masters-green' : 'text-masters-dark/60'}`}>
                    {ordinal(row.place)}
                  </span>
                </div>
                {/* Bar */}
                <div className="col-span-5 flex items-center px-1">
                  <div className="w-full bg-gray-200/60 rounded-full h-2.5 overflow-hidden">
                    <div className="h-2.5 rounded-full bg-masters-green/70 transition-all"
                      style={{ width: `${barWidth}%` }} />
                  </div>
                </div>
                {/* Percent */}
                <div className="col-span-2 flex items-center justify-center">
                  <span className="text-xs text-masters-dark/50 font-medium">
                    {row.pct.toFixed(1)}%
                  </span>
                </div>
                {/* Amount */}
                <div className="col-span-3 flex items-center justify-end pr-1">
                  <span className="text-sm font-bold text-masters-green">
                    ${row.amount.toLocaleString()}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="scoreboard rounded-2xl overflow-hidden shadow-2xl border border-masters-board-border">
          <div className="text-center py-12 text-masters-dark/30">
            <DollarSign size={32} className="mx-auto mb-2 opacity-30" />
            <p className="font-display text-base">No payouts configured yet</p>
            <p className="text-xs mt-1">Payout structure will appear once the admin sets it up</p>
          </div>
        </div>
      )}
    </div>
  )
}
