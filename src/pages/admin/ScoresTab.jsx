import { useState, useEffect } from 'react'
import { db, doc, onSnapshot, setDoc, getIdToken } from '../../lib/firebase'
import { useFeedback } from '../../components/Feedback'
import { RefreshCw, Clock } from 'lucide-react'
import { PGA_EVENTS_2026, GOLF_DATA_URL, SYNC_URL } from './config'

// ─── SCORES TAB ───────────────────────────────────────────────────────────────
export function ScoresTab() {
  const { toast } = useFeedback()
  const [syncing, setSyncing] = useState(false)
  const [syncMeta, setSyncMeta] = useState(null)

  // Settings persisted to Firestore
  const [espnEventId, setEspnEventId] = useState('')
  const [eventLabel, setEventLabel] = useState('')
  const [customId, setCustomId] = useState('')
  const [settingsSaving, setSettingsSaving] = useState(false)


  useEffect(() => {
    const unsubMeta = onSnapshot(doc(db, 'settings', 'syncMeta'), snap => {
      if (snap.exists()) setSyncMeta(snap.data())
    })
    const unsubTournament = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) {
        const d = snap.data()
        if (d.espnEventId) setEspnEventId(d.espnEventId)
      }
    })
    return () => { unsubMeta(); unsubTournament() }
  }, [])

  // Ask ESPN what the configured event ID really is, so a wrong/mislabelled ID is obvious before syncing.
  useEffect(() => {
    if (!espnEventId) return
    let cancelled = false
    setEventLabel('Checking…')
    fetch(`${GOLF_DATA_URL}/api/v1/leaderboard?event=${encodeURIComponent(espnEventId)}`, { headers: { Accept: 'application/json' } })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (cancelled) return
        const ev = j?.events?.[0]
        setEventLabel(ev ? `${ev.name}${ev.date ? ` · ${new Date(ev.date).toLocaleDateString()}` : ''}` : 'Not found on ESPN')
      })
      .catch(() => { if (!cancelled) setEventLabel('Could not verify') })
    return () => { cancelled = true }
  }, [espnEventId])

  const applyCustomId = () => {
    if (!/^\d+$/.test(customId)) return
    handleEventChange(customId)
    setCustomId('')
  }

  const eventMismatch = !!syncMeta?.eventId && !!espnEventId && String(syncMeta.eventId) !== String(espnEventId)

  const handleEventChange = async (id) => {
    setEspnEventId(id)
    setSettingsSaving(true)
    await setDoc(doc(db, 'settings', 'tournament'), { espnEventId: id }, { merge: true })
    setSettingsSaving(false)
  }


  // One scoring engine: this calls the same audited server function the live schedule uses
  // (functions/scoring.js), so a manual sync and the automatic one can never disagree.
  const handleSync = async () => {
    setSyncing(true)
    try {
      const token = await getIdToken()
      const resp = await fetch(`${SYNC_URL}?eventId=${encodeURIComponent(espnEventId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const json = await resp.json().catch(() => ({}))
      if (!resp.ok || json.success === false) throw new Error(json.error || `Server returned ${resp.status}`)
      if (!json.updated) toast(json.message || 'No scores yet — tournament may not have started', 'info')
    } catch (err) {
      toast('Sync failed: ' + err.message, 'error')
    }
    setSyncing(false)
  }

  return (
    <div className="space-y-4">

      {/* ── 1. Tournament selector ── */}
      <div className="bg-white rounded-2xl border border-masters-light p-4">
        <p className="text-xs font-bold text-gray-500 tracking-wider mb-3">Active Tournament</p>
        <div className="space-y-2">
          {PGA_EVENTS_2026.map(event => (
            <button key={event.id} onClick={() => handleEventChange(event.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-all
                ${espnEventId === event.id
                  ? 'border-masters-green bg-masters-green/5 ring-1 ring-masters-green/30'
                  : 'border-gray-100 hover:border-masters-green/30 hover:bg-gray-50'}`}>
              <div className="flex items-center gap-2.5">
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${espnEventId === event.id ? 'bg-masters-green' : 'bg-gray-200'}`} />
                <div>
                  <p className={`text-sm font-semibold ${espnEventId === event.id ? 'text-masters-dark' : 'text-gray-600'}`}>
                    {event.name}
                  </p>
                  <p className="text-xs text-gray-500">{event.dates} · <span className="font-mono">{event.id}</span></p>
                </div>
              </div>
              {espnEventId === event.id && (
                <span className="text-xs font-bold text-masters-green flex-shrink-0">Active</span>
              )}
            </button>
          ))}
        </div>
        {settingsSaving && <p className="text-xs text-masters-green mt-2">saving…</p>}
        <div className="mt-3">
          <label htmlFor="custom-event-id" className="text-xs font-semibold text-gray-500 block mb-1">Other ESPN event ID</label>
          <div className="flex gap-2">
            <input id="custom-event-id" inputMode="numeric" placeholder="e.g. 401811941"
              value={customId} onChange={e => setCustomId(e.target.value.trim())}
              onKeyDown={e => { if (e.key === 'Enter') applyCustomId() }}
              className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green bg-gray-50 font-mono" />
            <button onClick={applyCustomId} disabled={!/^\d+$/.test(customId)}
              className="px-4 py-2 rounded-xl bg-masters-green text-white text-sm font-semibold disabled:opacity-40">Use</button>
          </div>
          <p className="text-xs text-gray-500 mt-1">The line below shows what ESPN says the active ID is.</p>
        </div>
        {espnEventId && (
          <p className="text-xs mt-2 text-gray-600">
            Syncing <span className="font-mono">{espnEventId}</span> → <span className="font-semibold text-masters-dark">{eventLabel}</span>
          </p>
        )}
      </div>

      {eventMismatch && (
        <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Scores currently loaded are for event <span className="font-mono">{syncMeta.eventId}</span>, not the active event
          <span className="font-mono"> {espnEventId}</span>. Sync before archiving.
        </div>
      )}
      {syncMeta?.lastError && (
        <div role="alert" className="rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-800">
          Last automatic sync failed{syncMeta.lastError.at?.toDate ? ` at ${syncMeta.lastError.at.toDate().toLocaleTimeString()}` : ''}: {syncMeta.lastError.message}
        </div>
      )}

      {/* ── 2. Manual sync + last sync info ── */}
      <div className="bg-white rounded-2xl border border-masters-light px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Clock size={12} />
          <span>{syncMeta?.lastSync ? `Last synced: ${syncMeta.lastSync.toDate?.()?.toLocaleTimeString() || '—'}` : 'Never synced'}</span>
        </div>
        <button onClick={handleSync} disabled={syncing}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-masters-green text-white disabled:opacity-50">
          <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
          {syncing ? 'Syncing…' : 'Sync Now'}
        </button>
      </div>

    </div>
  )
}
