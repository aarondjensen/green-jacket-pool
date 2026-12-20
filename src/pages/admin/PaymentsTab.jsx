import { useState } from 'react'
import { db, doc, setDoc, writeBatch } from '../../lib/firebase'
import { useFeedback } from '../../components/Feedback'
import { Save, CheckCircle, Search, Edit2, X, AlertTriangle } from 'lucide-react'

// ─── EDIT PROFILE MODAL ───────────────────────────────────────────────────────
function EditProfileModal({ profile, onClose }) {
  const [firstName, setFirstName] = useState(profile.firstName || '')
  const [lastName, setLastName] = useState(profile.lastName || '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (!firstName.trim() && !lastName.trim()) return
    setSaving(true)
    await setDoc(doc(db, 'profiles', profile.id), {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
    }, { merge: true })
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-6">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs p-6">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-bold text-masters-dark text-base">Edit Profile</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-600 p-1"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4 truncate">{profile.email}</p>
        <div className="space-y-3 mb-5">
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">First Name</label>
            <input
              value={firstName}
              onChange={e => setFirstName(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green"
              placeholder="First name"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-500 block mb-1">Last Name</label>
            <input
              value={lastName}
              onChange={e => setLastName(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-masters-green"
              placeholder="Last name"
              onKeyDown={e => e.key === 'Enter' && save()}
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 font-medium hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={save} disabled={saving}
            className="flex-1 py-2.5 rounded-xl bg-masters-green text-white text-sm font-semibold disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── PAYMENTS TAB ─────────────────────────────────────────────────────────────
const PAYMENT_METHODS = [
  { value: 'Venmo',  label: 'Venmo',  icon: <img src="https://cdn.simpleicons.org/venmo/white" alt="Venmo" className="w-5 h-5 object-contain flex-shrink-0" /> ,  iconDark: <img src="https://cdn.simpleicons.org/venmo/008CFF" alt="Venmo" className="w-5 h-5 object-contain flex-shrink-0" /> },
  { value: 'PayPal', label: 'PayPal', icon: <img src="https://cdn.simpleicons.org/paypal/white" alt="PayPal" className="w-5 h-5 object-contain flex-shrink-0" />, iconDark: <img src="https://cdn.simpleicons.org/paypal/003087" alt="PayPal" className="w-5 h-5 object-contain flex-shrink-0" /> },
  { value: 'Cash',   label: 'Cash',   icon: <span className="text-base leading-none">💵</span>, iconDark: <span className="text-base leading-none">💵</span> },
  { value: 'Other',  label: 'Other',  icon: <span className="text-base leading-none">✓</span>,  iconDark: <span className="text-base leading-none">✓</span>  },
]

// Compact payment chip — tapping cycles through states, long-press menu via state
function PaymentChip({ paymentType, hasPaid, paidAt, onSet }) {
  const [open, setOpen] = useState(false)

  const current = PAYMENT_METHODS.find(m => m.value === paymentType)

  return (
    <div className="relative flex items-center gap-1.5 flex-shrink-0">
      {hasPaid && paidAt && (
        <span className="text-xs text-gray-500 font-medium">
          {new Date(paidAt).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' })}
        </span>
      )}
      <button
        onClick={() => setOpen(o => !o)}
        className={`text-xs rounded-lg px-2.5 py-1.5 font-semibold border transition-colors flex items-center gap-1
          ${hasPaid ? 'bg-masters-green text-white border-masters-green' : 'bg-gray-100 text-gray-500 border-gray-200'}`}>
        {hasPaid && current
          ? <span className="flex items-center">{current.icon}</span>
          : <span>Unpaid</span>}
        <span className="opacity-60 text-xs">▾</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 bottom-full mb-1 z-50 bg-white rounded-xl shadow-xl border border-gray-200 overflow-hidden">
            <button
              onClick={() => { onSet(''); setOpen(false) }}
              className="w-full flex items-center justify-center px-4 py-2.5 text-xs font-semibold text-gray-500 hover:bg-gray-50 border-b border-gray-100">
              Unpaid
            </button>
            {PAYMENT_METHODS.map(m => (
              <button key={m.value}
                onClick={() => { onSet(m.value); setOpen(false) }}
                className={`w-full flex items-center justify-center px-4 py-2.5 hover:bg-masters-green/5 ${paymentType === m.value ? 'bg-masters-green/5' : ''}`}>
                <span className="flex items-center text-base">{m.iconDark}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function PaymentsTab({ profiles, entries }) {
  const { toast } = useFeedback()
  const [search, setSearch] = useState('')
  const [unpaidFilter, setUnpaidFilter] = useState(true)
  const [editingProfile, setEditingProfile] = useState(null)
  const [emailCopied, setEmailCopied] = useState(false)
  const [migrating, setMigrating] = useState(false)
  const [migrated, setMigrated] = useState(false)

  // Build profile lookup
  const profMap = {}
  profiles.forEach(p => { profMap[p.id] = p })

  // Check if migration is needed: any profile has hasPaid but their entries don't
  const needsMigration = profiles.some(p => p.hasPaid) && entries.length > 0 && !entries.some(e => e.hasPaid)

  const migratePayments = async () => {
    setMigrating(true)
    try {
      const batch = writeBatch(db)
      let count = 0
      entries.forEach(e => {
        const prof = profMap[e.userId]
        if (prof?.hasPaid) {
          batch.update(doc(db, 'entries', e.id), {
            hasPaid: true,
            paymentType: prof.paymentType || '',
            paidAt: prof.paidAt || new Date().toISOString(),
          })
          count++
        }
      })
      if (count > 0) await batch.commit()
      setMigrated(true)
      setTimeout(() => setMigrated(false), 5000)
    } catch (err) {
      toast('Migration failed: ' + err.message, 'error')
    }
    setMigrating(false)
  }

  // Enrich entries with profile data
  const enriched = entries.map(e => {
    const prof = profMap[e.userId] || {}
    return {
      ...e,
      firstName: prof.firstName || '',
      lastName: prof.lastName || '',
      email: prof.email || '',
      isPastWinner: prof.isPastWinner || false,
    }
  }).sort((a, b) => {
    // Unpaid first, then alphabetical by last name
    if (a.hasPaid !== b.hasPaid) return a.hasPaid ? 1 : -1
    return (a.lastName || '').localeCompare(b.lastName || '')
  })

  const paid = enriched.filter(e => e.hasPaid).length
  const unpaidCount = enriched.length - paid

  const filtered = enriched.filter(e => {
    if (unpaidFilter && e.hasPaid) return false
    const q = search.toLowerCase()
    return !q || e.firstName?.toLowerCase().includes(q) || e.lastName?.toLowerCase().includes(q)
      || e.email?.toLowerCase().includes(q) || e.entryName?.toLowerCase().includes(q)
  })

  const setPaymentMethod = async (entryId, method) => {
    const hasPaid = method !== ''
    await setDoc(doc(db, 'entries', entryId), {
      paymentType: method,
      hasPaid,
      paidAt: hasPaid ? new Date().toISOString() : null
    }, { merge: true })
  }

  const togglePastWinner = async (profileId, isPastWinner) => {
    await setDoc(doc(db, 'profiles', profileId), { isPastWinner }, { merge: true })
  }

  const copyEmails = () => {
    const emails = [...new Set(enriched.filter(e => !e.hasPaid).map(e => e.email).filter(Boolean))]
    if (emails.length === 0) return
    navigator.clipboard.writeText(emails.join(', '))
    setEmailCopied(true)
    setTimeout(() => setEmailCopied(false), 2000)
  }

  return (
    <div>
      {editingProfile && (
        <EditProfileModal
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
        />
      )}
      {/* One-time migration banner: copy profile-level payments to entries */}
      {needsMigration && !migrated && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">
          <p className="text-sm font-semibold text-amber-700 mb-1">Payment data needs migration</p>
          <p className="text-xs text-amber-600 mb-2">Payments were previously tracked per user. Tap below to copy payment status to each entry.</p>
          <button onClick={migratePayments} disabled={migrating}
            className="w-full py-2 rounded-lg font-semibold text-sm border border-amber-300 text-amber-700 hover:bg-amber-100 transition-colors disabled:opacity-50">
            {migrating ? 'Migrating...' : 'Migrate Payment Data →'}
          </button>
        </div>
      )}
      {migrated && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-3 mb-4 flex items-center gap-2">
          <CheckCircle size={16} className="text-green-500" />
          <p className="text-sm font-semibold text-green-700">Payment data migrated to entries!</p>
        </div>
      )}
      {/* Compact payment summary bar */}
      <div className="bg-white rounded-xl border border-masters-light p-3 mb-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-masters-dark">{paid}/{enriched.length} entries paid</span>
            <span className="text-xs text-gray-500">{enriched.length > 0 ? Math.round((paid/enriched.length)*100) : 0}%</span>
          </div>
          {/* Toggle slider */}
          <button onClick={() => setUnpaidFilter(f => !f)}
            className="flex items-center gap-2 flex-shrink-0">
            <span className={`text-xs font-semibold ${unpaidFilter ? 'text-red-500' : 'text-gray-500'}`}>
              Unpaid {unpaidFilter && `(${unpaidCount})`}
            </span>
            <div className={`relative w-10 h-5 rounded-full transition-colors ${unpaidFilter ? 'bg-red-500' : 'bg-gray-200'}`}>
              <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${unpaidFilter ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </div>
          </button>
        </div>
        <div className="w-full bg-gray-100 rounded-full h-2">
          <div className="bg-masters-green h-2 rounded-full transition-all"
            style={{width: `${enriched.length > 0 ? (paid/enriched.length)*100 : 0}%`}} />
        </div>
        <button onClick={copyEmails}
          className="mt-2 w-full text-xs font-semibold py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-masters-green transition-colors">
          {emailCopied ? '✓ Copied!' : 'Copy Unpaid Emails'}
        </button>
      </div>
      <div className="relative mb-4">
        <Search size={14} className="absolute left-3 top-3 text-gray-500" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search entries..."
          className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:outline-none focus:ring-2 focus:ring-masters-green text-sm" />
      </div>
      <div className="space-y-2">
        {filtered.map(e => {
          return (
          <div key={e.id} className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border ${e.hasPaid ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
            {/* Name + entry */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(e.firstName || e.lastName)
                  ? <div className="flex items-center gap-1.5 min-w-0">
                      <p className="font-semibold text-sm text-gray-800 truncate">{e.firstName} {e.lastName}</p>
                      <button onClick={() => setEditingProfile({ id: e.userId, firstName: e.firstName || '', lastName: e.lastName || '', email: e.email })}
                        className="text-gray-400 hover:text-masters-green flex-shrink-0"><Edit2 size={12} /></button>
                    </div>
                  : <button onClick={() => setEditingProfile({ id: e.userId, firstName: '', lastName: '', email: e.email })}
                      className="flex items-center gap-1 text-sm text-orange-400 font-medium truncate hover:text-orange-600">
                      <AlertTriangle size={13} className="flex-shrink-0" />
                      <span className="truncate">{e.email || 'No name/email'}</span>
                    </button>
                }
                <button
                  onClick={() => togglePastWinner(e.userId, !e.isPastWinner)}
                  title={e.isPastWinner ? 'Remove past champion' : 'Tag as past champion'}
                  className="flex-shrink-0 p-0.5 rounded transition-opacity"
                >
                  <img src="/favicon-96x96.png" alt="Champion"
                    className="w-4 h-4"
                    style={{ opacity: e.isPastWinner ? 1 : 0.15, filter: e.isPastWinner ? 'none' : 'grayscale(100%)' }}
                  />
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-0.5 truncate">{e.entryName || 'Unnamed team'}</p>
            </div>
            {/* Payment chip */}
            <PaymentChip
              profileId={e.id}
              paymentType={e.paymentType}
              hasPaid={e.hasPaid}
              paidAt={e.paidAt}
              onSet={val => setPaymentMethod(e.id, val)}
            />
          </div>
          )
        })}
        {filtered.length === 0 && (
          <p className="text-center text-gray-500 py-8 text-sm">
            {unpaidFilter ? 'Everyone has paid! 🎉' : 'No entrants yet'}
          </p>
        )}
      </div>
    </div>
  )
}
