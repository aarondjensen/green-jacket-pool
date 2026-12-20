import { useState, useEffect, useMemo } from 'react'
import { db, collection, doc, onSnapshot, setDoc, getDocs } from '../lib/firebase'
import { useFeedback } from '../components/Feedback'
import { useAuth } from '../context/AuthContext'
import { X } from 'lucide-react'
import { GroupsTab } from './admin/GroupsTab'
import { PaymentsTab } from './admin/PaymentsTab'
import { RostersTab } from './admin/RostersTab'
import { SetupTab } from './admin/SetupTab'

const tabs = ['Groups', 'Setup', 'Payments', 'Rosters']

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function AdminPanel() {
  const { confirm } = useFeedback()
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState('Payments')
  const [entries, setEntries] = useState([])
  const [rawProfiles, setProfiles] = useState([])
  const [contacts, setContacts] = useState({})
  const [settings, setSettings] = useState({})
  const [loading, setLoading] = useState(true)
  // Emails live in the admin-only contacts collection; merge them back in so the
  // tabs can keep reading profile.email. Legacy profile.email is the fallback.
  const profiles = useMemo(
    () => rawProfiles.map(p => ({ ...p, legacyEmail: !!p.email, email: contacts[p.id] || p.email || '' })),
    [rawProfiles, contacts])

  useEffect(() => {
    const unsubEntries = onSnapshot(collection(db, 'entries'), async snap => {
      const raw = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      // Enrich with profile names
      const profSnap = await getDocs(collection(db, 'profiles'))
      const profMap = {}
      profSnap.forEach(d => { profMap[d.id] = d.data() })
      setEntries(raw.map(e => ({
        ...e,
        firstName: profMap[e.userId]?.firstName,
        lastName: profMap[e.userId]?.lastName
      })))
      setLoading(false)
    })
    const unsubProfiles = onSnapshot(collection(db, 'profiles'), snap => {
      setProfiles(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })
    const unsubContacts = onSnapshot(collection(db, 'contacts'), snap => {
      const map = {}
      snap.forEach(d => { map[d.id] = d.data().email })
      setContacts(map)
    })
    const unsubSettings = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setSettings(snap.data())
    })
    return () => { unsubEntries(); unsubProfiles(); unsubContacts(); unsubSettings() }
  }, [])

  if (!profile?.isAdmin) return (
    <div className="text-center py-20">
      <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-4">
        <X size={24} className="text-red-400" />
      </div>
      <p className="text-gray-500 font-medium">Admin access required</p>
    </div>
  )

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const handleGoLive = async () => {
    const isLive = settings.isActive && settings.isLocked
    const msg = isLive
      ? 'Turn off Go Live? This will hide picks/stats and unlock rosters. (Score Sync is controlled separately — turn it off in Setup when the tournament ends.)'
      : 'Go Live? This will lock rosters and reveal picks/stats to all users. (Score Sync is now a separate switch — turn it on in Setup when play begins.)'
    const paid = entries.filter(e => e.hasPaid).length
    const detail = isLive ? '' : `\n\nPre-flight: ${entries.length} entries (${paid} marked paid) · Score Sync is ${settings.liveScoring ? 'ON' : 'OFF'} · ESPN event ${settings.espnEventId || 'NOT SET'}.`
    if (!(await confirm({ title: isLive ? 'Turn off Go Live?' : 'Go Live?', message: msg + detail, confirmText: isLive ? 'Turn off' : 'Go Live', danger: isLive }))) return
    await setDoc(doc(db, 'settings', 'tournament'), {
      isActive: !isLive,
      isLocked: !isLive,
    }, { merge: true })
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl text-white">Admin Panel</h2>
          <div className="flex items-center gap-2.5">
            {/* Go Live toggle — locks rosters + reveals picks/stats (Score Sync is separate) */}
            <button onClick={handleGoLive}
              className="flex items-center gap-2 group">
              <span className={`text-xs font-bold tracking-wider transition-colors ${settings.isActive ? 'text-masters-gold' : 'text-white/70 group-hover:text-white/80'}`}>
                {settings.isActive ? '● LIVE' : 'Go Live'}
              </span>
              <div className={`relative w-10 h-5 rounded-full transition-colors ${settings.isActive ? 'bg-masters-green' : 'bg-white/15'}`}>
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.isActive ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </div>
            </button>
          </div>
        </div>
      </div>

      <div className="flex gap-1 bg-masters-dark/40 rounded-xl p-1 mb-5 overflow-x-auto scrollbar-hide border border-white/10">
        {tabs.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap px-1
              ${activeTab === tab
                ? 'bg-masters-green text-white shadow-md'
                : 'text-white/60 hover:text-white/70'}`}>
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Groups' && <GroupsTab />}
      {activeTab === 'Setup' && <SetupTab settings={settings} entries={entries} profiles={profiles} />}
      {activeTab === 'Payments' && <PaymentsTab profiles={profiles.filter(p => entries.some(e => e.userId === p.id))} entries={entries} />}
      {activeTab === 'Rosters' && <RostersTab entries={entries} profiles={profiles} />}
    </div>
  )
}
