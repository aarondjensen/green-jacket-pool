import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { db, doc, getDoc, setDoc } from '../lib/firebase'
import { friendlyError } from '../lib/authErrors'
import { editionYear } from '../lib/edition'
import { ArrowLeft, Mail, CheckCircle, Loader } from 'lucide-react'

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
  </svg>
)

const Divider = () => (
  <div className="flex items-center gap-3 my-4">
    <div className="flex-1 h-px bg-white/20" />
    <span className="text-xs text-white/60 font-medium uppercase tracking-wider">or</span>
    <div className="flex-1 h-px bg-white/20" />
  </div>
)

export const AuthCard = ({ children }) => (
  <div className="w-full max-w-sm mx-auto flex flex-col items-center">
    <div className="flex flex-col items-center mb-6 px-4 text-center">
      <img src="/web-app-manifest-192x192.png" alt="" className="w-20 h-20" />
      <h1 className="font-masters-script text-2xl text-white mt-3 tracking-widest text-center whitespace-nowrap">
        THE GREEN JACKET POOL
      </h1>
      <p className="text-masters-gold text-xs tracking-[0.25em] uppercase mt-1.5" style={{ fontWeight: 300 }}>
        THE {editionYear()} EDITION
      </p>
    </div>
    <div className="w-full bg-masters-dark/80 backdrop-blur-md rounded-2xl border border-white/10 shadow-2xl p-6">
      {children}
    </div>
    <p className="text-center text-xs text-white/50 mt-5">Members Only</p>
  </div>
)

const inputClass = 'w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/50 focus:outline-none focus:ring-2 focus:ring-masters-gold focus:border-transparent text-sm'
const labelClass = 'block text-xs font-semibold text-white/70 tracking-wider mb-1.5'
const errorClass = 'text-red-300 text-sm bg-red-400/10 rounded-lg px-3 py-2'
const primaryBtn = 'w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm hover:bg-masters-gold-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60'

export const FullScreen = ({ children }) => (
  <div className="min-h-screen augusta-bg flex flex-col items-center justify-center p-4">{children}</div>
)

// ── Profile gate ──────────────────────────────────────────────────────────────
// Shown to a signed-in user who either has no profile yet (joining the pool —
// this is where the invite code is checked) or whose profile has no name.
export function ProfileGate({ user, profile }) {
  const { createProfile } = useAuth()
  const isNew = !profile
  const [form, setForm] = useState({
    firstName: profile?.firstName || localStorage.getItem('pendingFirstName') || (user.displayName || '').split(' ')[0] || '',
    lastName: profile?.lastName || localStorage.getItem('pendingLastName') || (user.displayName || '').split(' ').slice(1).join(' ') || '',
    inviteCode: '',
  })
  // null = unknown (gate doc not published yet): show the field but don't insist on it; the server decides.
  const [codeRequired, setCodeRequired] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { signOut } = useAuth()

  // Only a public yes/no is readable here; the code itself never leaves the server.
  useEffect(() => {
    if (!isNew) return
    getDoc(doc(db, 'settings', 'signupGate'))
      .then(snap => setCodeRequired(snap.exists() ? !!snap.data().required : null))
      .catch(() => setCodeRequired(null))
  }, [isNew])

  const set = (k) => (e) => setForm(p => ({ ...p, [k]: e.target.value }))
  const ready = form.firstName.trim() && form.lastName.trim() && (codeRequired !== true || form.inviteCode.trim())

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!ready) return
    setSaving(true); setError('')
    if (isNew) {
      const { error: err } = await createProfile(form)
      if (err) {
        setError(err.code === 'permission-denied'
          ? 'That invite code is not valid. Ask the pool admin for the current code.'
          : friendlyError(err))
      }
    } else {
      try {
        await setDoc(doc(db, 'profiles', user.uid), {
          firstName: form.firstName.trim(), lastName: form.lastName.trim(),
        }, { merge: true })
      } catch (err) { setError(friendlyError(err)) }
    }
    setSaving(false)
  }

  return (
    <FullScreen>
      <AuthCard>
        <h2 className="font-display text-xl text-white mb-1 text-center">{isNew ? 'Join the Pool' : 'Almost there'}</h2>
        <p className="text-white/60 text-sm mb-5 text-center">
          {isNew ? 'Tell us your name for the leaderboard and payments.' : 'We need your name for the leaderboard and payments.'}
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pg-first" className={labelClass}>First Name</label>
              <input id="pg-first" type="text" value={form.firstName} onChange={set('firstName')}
                className={inputClass} placeholder="First" autoFocus required maxLength={20} autoComplete="given-name" />
            </div>
            <div>
              <label htmlFor="pg-last" className={labelClass}>Last Name</label>
              <input id="pg-last" type="text" value={form.lastName} onChange={set('lastName')}
                className={inputClass} placeholder="Last" required maxLength={20} autoComplete="family-name" />
            </div>
          </div>
          {isNew && codeRequired !== false && (
            <div>
              <label htmlFor="pg-code" className={labelClass}>Invite Code</label>
              <input id="pg-code" type="text" value={form.inviteCode} onChange={set('inviteCode')}
                className={inputClass} placeholder="Ask the pool admin" required={codeRequired === true} autoComplete="off" />
            </div>
          )}
          {error && <p role="alert" className={errorClass}>{error}</p>}
          <button type="submit" disabled={saving || !ready} className={primaryBtn}>
            {saving ? 'Saving...' : isNew ? 'Join the Pool →' : 'Continue →'}
          </button>
        </form>
        <button onClick={signOut} className="w-full mt-3 text-xs text-white/60 hover:text-white">
          Signed in as {user.email} · Use a different account
        </button>
      </AuthCard>
    </FullScreen>
  )
}

// ── Verify Page (email-link landing) ──────────────────────────────────────────
export const VerifyPage = () => {
  const { completeSignIn, isSignInWithEmailLink, loading } = useAuth()
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const started = useRef(false) // sign-in links are single-use — never run twice

  const doSignIn = async (emailAddr) => {
    if (!emailAddr?.trim()) { setError('Please enter your email address.'); setStatus('needEmail'); return }
    setStatus('verifying')
    const { error: err } = await completeSignIn(emailAddr.trim(), window.location.href)
    if (err) {
      console.error('Sign in error:', err)
      setError(friendlyError(err, 'Invalid or expired link. Please request a new one.'))
      setStatus('error')
    } else {
      setStatus('done')
      setTimeout(() => navigate('/'), 800)
    }
  }

  useEffect(() => {
    if (loading || started.current) return
    started.current = true
    if (!isSignInWithEmailLink(window.location.href)) { navigate('/login', { replace: true }); return }
    const savedEmail = localStorage.getItem('emailForSignIn')
    if (savedEmail) doSignIn(savedEmail)
    else setStatus('needEmail')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  return (
    <FullScreen>
      <AuthCard>
        <div className="text-center py-4" aria-live="polite">
          {(status === 'checking' || status === 'verifying') && (
            <><Loader size={32} className="animate-spin text-masters-gold mx-auto mb-3" /><p className="text-white/70">Signing you in...</p></>
          )}
          {status === 'done' && (
            <>
              <div className="w-14 h-14 bg-masters-gold/20 rounded-full flex items-center justify-center mx-auto mb-3">
                <CheckCircle size={28} className="text-masters-gold" />
              </div>
              <p className="font-display text-lg text-white">You're in!</p>
              <p className="text-white/60 text-sm mt-1">Redirecting...</p>
            </>
          )}
          {status === 'error' && (
            <>
              <p className="text-red-300 font-medium mb-2">Couldn't sign you in</p>
              <p className="text-white/60 text-sm mb-4">{error}</p>
              <button onClick={() => navigate('/login')} className="text-masters-gold font-semibold text-sm hover:underline">Back to Sign In</button>
            </>
          )}
          {status === 'needEmail' && (
            <>
              <Mail size={28} className="text-masters-gold mx-auto mb-3" />
              <h2 className="font-display text-lg text-white mb-2">Confirm Your Email</h2>
              <p className="text-white/60 text-sm mb-4">Looks like you opened this link on a different device. Enter the email you used.</p>
              <label htmlFor="verify-email" className="sr-only">Email address</label>
              <input id="verify-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                className={`${inputClass} mb-3`} placeholder="your@email.com" autoFocus autoComplete="email" />
              {error && <p role="alert" className={`${errorClass} mb-3`}>{error}</p>}
              <button onClick={() => doSignIn(email)} disabled={!email} className={primaryBtn}>
                Verify & Sign In
              </button>
            </>
          )}
        </div>
      </AuthCard>
    </FullScreen>
  )
}

// ── Login / Join Page ─────────────────────────────────────────────────────────
// One flow for new and returning members. New members land on ProfileGate after
// signing in, where they enter their name and (if required) the invite code.
const RESEND_SECONDS = 30

export const LoginPage = () => {
  const [step, setStep] = useState('main')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const { sendLink, signInWithGoogle } = useAuth()

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const handleGoogle = async () => {
    setError(''); setLoading(true)
    const { error: err } = await signInWithGoogle()
    setLoading(false)
    if (err) setError(friendlyError(err))
    // On success the auth listener swaps the page — nothing to navigate to here.
  }

  const send = async () => {
    setError(''); setLoading(true)
    const { error: err } = await sendLink({ email: email.trim() })
    setLoading(false)
    if (err) setError(friendlyError(err))
    else { setStep('sent'); setCooldown(RESEND_SECONDS) }
  }

  const handleEmail = (e) => { e.preventDefault(); send() }

  return (
    <FullScreen>
      <AuthCard>
        {step === 'main' ? (
          <>
            <h2 className="font-display text-xl text-white mb-1 text-center">Sign In or Join</h2>
            <p className="text-white/60 text-xs text-center mb-5">New or returning — use the same options below</p>
            <button onClick={handleGoogle} disabled={loading}
              className="w-full flex items-center justify-center gap-3 bg-white rounded-xl py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all shadow-sm disabled:opacity-60">
              <GoogleIcon /> Continue with Google
            </button>
            <Divider />
            <form onSubmit={handleEmail} className="space-y-3">
              <div>
                <label htmlFor="login-email" className={labelClass}>Email Address</label>
                <input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                  className={inputClass} placeholder="your@email.com" required autoComplete="email" />
              </div>
              {error && <p role="alert" className={errorClass}>{error}</p>}
              <button type="submit" disabled={loading} className={`${primaryBtn} uppercase tracking-wider`}>
                {loading ? 'Sending...' : <><Mail size={15} /><span>Email Me a Sign-In Link</span></>}
              </button>
            </form>
          </>
        ) : (
          <div className="text-center py-4" aria-live="polite">
            <Mail size={32} className="text-masters-gold mx-auto mb-4" />
            <h2 className="font-display text-xl text-white mb-2">Check Your Inbox</h2>
            <p className="text-white/70 text-sm mb-1">Sign-in link sent to</p>
            <p className="font-semibold text-masters-gold text-sm mb-4 break-all">{email}</p>
            <p className="text-white/60 text-xs mb-1">Tap the link in the email to sign in. It expires in 1 hour.</p>
            <p className="text-white/60 text-xs mb-5">Can't find it? Check your spam or promotions folder.</p>
            {error && <p role="alert" className={`${errorClass} mb-3`}>{error}</p>}
            <button onClick={send} disabled={loading || cooldown > 0}
              className="text-masters-gold text-sm font-semibold hover:underline disabled:opacity-50 disabled:no-underline mb-3 block mx-auto">
              {cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend link'}
            </button>
            <button onClick={() => { setStep('main'); setEmail(''); setError('') }}
              className="text-white/70 text-sm font-semibold flex items-center gap-1.5 mx-auto hover:text-white">
              <ArrowLeft size={14} /> Use a different email
            </button>
          </div>
        )}
      </AuthCard>
    </FullScreen>
  )
}
