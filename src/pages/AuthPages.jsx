import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { ChevronRight, ArrowLeft, Mail, CheckCircle, Loader } from 'lucide-react'

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" xmlns="http://www.w3.org/2000/svg">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
  </svg>
)

const MastersFlag = ({ size = 48 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="24" cy="24" r="24" fill="#1a5c38" />
    <rect x="22" y="8" width="2.5" height="32" fill="#f0c040" rx="1"/>
    <path d="M24.5 10 L36 16 L24.5 22 Z" fill="#f0c040"/>
  </svg>
)

const Divider = () => (
  <div className="flex items-center gap-3 my-4">
    <div className="flex-1 h-px bg-white/20" />
    <span className="text-xs text-white/50 font-medium uppercase tracking-wider">or</span>
    <div className="flex-1 h-px bg-white/20" />
  </div>
)

const AuthCard = ({ children }) => (
  <div className="w-full max-w-sm mx-auto flex flex-col items-center">
    <div className="flex flex-col items-center mb-6 px-4 text-center">
      <img src="/favicon.svg" alt="The Green Jacket Pool" className="w-20 h-auto" />
      <h1 className="font-masters-script text-2xl text-white mt-3 tracking-widest text-center whitespace-nowrap">
        THE GREEN JACKET POOL
      </h1>
      <p className="text-masters-gold text-xs tracking-[0.25em] uppercase mt-1.5" style={{fontWeight:200}}>
        THE 2026 EDITION
      </p>
    </div>
    <div className="w-full bg-masters-dark/80 backdrop-blur-md rounded-2xl border border-white/10 shadow-2xl p-6">
      {children}
    </div>
    <p className="text-center text-xs text-white/30 mt-5">Members Only</p>
  </div>
)

const inputClass = "w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-masters-gold focus:border-transparent text-sm"
const labelClass = "block text-xs font-semibold text-white/60 tracking-wider mb-1.5"

function SocialButtons({ onGoogle, loading }) {
  return (
    <button onClick={onGoogle} disabled={loading}
      className="w-full flex items-center justify-center gap-3 bg-white rounded-xl py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all shadow-sm disabled:opacity-60">
      <GoogleIcon />
      Continue with Google
    </button>
  )
}

function NameCollectionModal({ onSubmit }) {
  const [form, setForm] = useState({ firstName: '', lastName: '' })
  const [saving, setSaving] = useState(false)
  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    await onSubmit(form.firstName, form.lastName)
    setSaving(false)
  }
  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-masters-dark border border-white/10 rounded-2xl shadow-2xl p-6 w-full max-w-sm">
        <h2 className="font-display text-xl text-white mb-1">One more thing</h2>
        <p className="text-white/50 text-sm mb-5">What's your name for the leaderboard?</p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>First</label>
              <input type="text" value={form.firstName} onChange={e => setForm(p => ({ ...p, firstName: e.target.value }))}
                className={inputClass} placeholder="First" autoFocus required maxLength={15} />
            </div>
            <div>
              <label className={labelClass}>Last</label>
              <input type="text" value={form.lastName} onChange={e => setForm(p => ({ ...p, lastName: e.target.value }))}
                className={inputClass} placeholder="Last" required maxLength={15} />
            </div>
          </div>
          <button type="submit" disabled={saving}
            className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm hover:bg-masters-gold-dark transition-colors disabled:opacity-60">
            {saving ? 'Saving...' : 'Join the Pool →'}
          </button>
        </form>
      </div>
    </div>
  )
}

// ── Verify Page ───────────────────────────────────────────────────────────────
export const VerifyPage = () => {
  const { completeSignIn, isSignInWithEmailLink, loading, pendingSocialUser, completeSocialProfile } = useAuth()
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (loading) return
    const link = window.location.href
    // Check if this is a valid sign-in link (must have oobCode param)
    const urlParams = new URLSearchParams(window.location.search)
    const oobCode = urlParams.get('oobCode')
    if (!oobCode) { navigate('/login'); return }

    let isEmailLink = false
    try {
      isEmailLink = isSignInWithEmailLink && isSignInWithEmailLink(link)
    } catch (err) {
      isEmailLink = true // if check fails but oobCode present, try anyway
    }
    if (!isEmailLink) { navigate('/login'); return }
    // Try to get email from localStorage
    const savedEmail = localStorage.getItem('emailForSignIn')
    if (savedEmail) {
      doSignIn(savedEmail, link)
    } else {
      // No email in storage - ask the user
      setStatus('needEmail')
    }
  }, [loading])

  const doSignIn = async (emailAddr, link) => {
    if (!emailAddr || !emailAddr.trim()) {
      setError('Please enter your email address.')
      setStatus('needEmail')
      return
    }
    setStatus('verifying')
    try {
      const { error } = await completeSignIn(emailAddr.trim(), link || window.location.href)
      if (error) {
        console.error('Sign in error:', error)
        setError(error.message || 'Invalid or expired link. Please request a new one.')
        setStatus('error')
      } else {
        setStatus('done')
        setTimeout(() => navigate('/'), 1200)
      }
    } catch (err) {
      console.error('completeSignIn error:', err)
      setError(err.message || 'Something went wrong. Please try again.')
      setStatus('error')
    }
  }

  return (
    <div className="min-h-screen augusta-bg flex flex-col items-center justify-center p-4">
      {pendingSocialUser && <NameCollectionModal onSubmit={async (f, l) => { await completeSocialProfile(f, l); navigate('/') }} />}
      <AuthCard>
        <div className="text-center py-4">
          {(status === 'checking' || status === 'verifying') && (
            <><Loader size={32} className="animate-spin text-masters-gold mx-auto mb-3" /><p className="text-white/60">Signing you in...</p></>
          )}
          {status === 'done' && (
            <>
              <div className="w-14 h-14 bg-masters-gold/20 rounded-full flex items-center justify-center mx-auto mb-3">
                <CheckCircle size={28} className="text-masters-gold" />
              </div>
              <p className="font-display text-lg text-white">You're in!</p>
              <p className="text-white/40 text-sm mt-1">Redirecting...</p>
            </>
          )}
          {status === 'error' && (
            <>
              <p className="text-red-400 font-medium mb-2">Link invalid or expired</p>
              <p className="text-white/40 text-sm mb-4">{error}</p>
              <button onClick={() => navigate('/login')} className="text-masters-gold font-semibold text-sm hover:underline">Back to Sign In</button>
            </>
          )}
          {status === 'needEmail' && (
            <>
              <Mail size={28} className="text-masters-gold mx-auto mb-3" />
              <h2 className="font-display text-lg text-white mb-2">Confirm Your Email</h2>
              <p className="text-white/40 text-sm mb-4">Looks like you opened this on a different device.</p>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                className={`${inputClass} mb-3`} placeholder="your@email.com" autoFocus />
              {error && <p className="text-red-400 text-sm mb-3">{error}</p>}
              <button onClick={() => doSignIn(email, null)} disabled={!email}
                className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm disabled:opacity-50">
                Verify & Sign In
              </button>
            </>
          )}
        </div>
      </AuthCard>
    </div>
  )
}

// ── Login Page ────────────────────────────────────────────────────────────────
export const LoginPage = () => {
  const [step, setStep] = useState('main')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { sendLink, signInWithGoogle, pendingSocialUser, completeSocialProfile } = useAuth()
  const navigate = useNavigate()

  const handleGoogle = async () => {
    setError(''); setLoading(true)
    const { error, needsName } = await signInWithGoogle()
    setLoading(false)
    if (error) setError(error.message)
    else if (!needsName) navigate('/')
  }

  const handleEmail = async (e) => {
    e.preventDefault(); setError(''); setLoading(true)
    const { error } = await sendLink({ email })
    setLoading(false)
    if (error) setError(error.message)
    else setStep('sent')
  }

  return (
    <div className="min-h-screen augusta-bg flex flex-col items-center justify-center p-4">
      {pendingSocialUser && <NameCollectionModal onSubmit={async (f, l) => { await completeSocialProfile(f, l); navigate('/') }} />}
      <AuthCard>
        {step === 'main' ? (
          <>
            <h2 className="font-display text-xl text-white mb-1 text-center">Sign In</h2>
            <p className="text-white/40 text-xs text-center mb-5">New or returning — sign in the same way</p>
            <SocialButtons onGoogle={handleGoogle} loading={loading} />
            <Divider />
            <form onSubmit={handleEmail} className="space-y-3">
              <div>
                <label className={labelClass}>Email Address</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                  className={inputClass} placeholder="your@email.com" required />
              </div>
              {error && <p className="text-red-400 text-sm bg-red-400/10 rounded-lg px-3 py-2">{error}</p>}
              <button type="submit" disabled={loading}
                className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm uppercase tracking-wider hover:bg-masters-gold-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                {loading ? 'Sending...' : <><Mail size={15} /><span>Send Sign-In Link</span></>}
              </button>
            </form>

          </>
        ) : (
          <div className="text-center py-4">
            <Mail size={32} className="text-masters-gold mx-auto mb-4" />
            <h2 className="font-display text-xl text-white mb-2">Check Your Inbox</h2>
            <p className="text-white/50 text-sm mb-1">Sign-in link sent to</p>
            <p className="font-semibold text-masters-gold text-sm mb-4">{email}</p>
            <p className="text-white/30 text-xs mb-5">Tap the link in the email to sign in. Expires in 1 hour.</p>
            <button onClick={() => { setStep('main'); setEmail(''); setError('') }}
              className="text-masters-gold text-sm font-semibold flex items-center gap-1.5 mx-auto hover:underline">
              <ArrowLeft size={14} /> Use a different email
            </button>
          </div>
        )}
      </AuthCard>
    </div>
  )
}

// ── Register Page ─────────────────────────────────────────────────────────────
export const RegisterPage = () => {
  const [step, setStep] = useState('code') // 'code' → 'main' → 'sent'
  const [inviteCode, setInviteCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [codeLoading, setCodeLoading] = useState(false)
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { sendLink, signInWithGoogle, pendingSocialUser, completeSocialProfile } = useAuth()
  const navigate = useNavigate()

  const handleChange = (field) => (e) => setForm(prev => ({ ...prev, [field]: e.target.value }))

  const handleCodeSubmit = async (e) => {
    e.preventDefault()
    setCodeError('')
    setCodeLoading(true)
    try {
      const { getDoc, doc, db } = await import('../lib/firebase')
      const snap = await getDoc(doc(db, 'settings', 'tournament'))
      const storedCode = snap.exists() ? snap.data().inviteCode : null
      if (!storedCode) {
        // No code configured — allow entry
        setStep('main')
      } else if (inviteCode.trim().toLowerCase() === storedCode.trim().toLowerCase()) {
        setStep('main')
      } else {
        setCodeError('Invalid invite code. Ask the pool admin for the code.')
      }
    } catch (err) {
      setCodeError('Unable to verify code. Try again.')
    }
    setCodeLoading(false)
  }

  const handleGoogle = async () => {
    setError(''); setLoading(true)
    const { error, needsName } = await signInWithGoogle()
    setLoading(false)
    if (error) setError(error.message)
    else if (!needsName) navigate('/')
  }

  const handleEmail = async (e) => {
    e.preventDefault(); setError(''); setLoading(true)
    const { error } = await sendLink({ email: form.email, firstName: form.firstName, lastName: form.lastName })
    setLoading(false)
    if (error) setError(error.message)
    else setStep('sent')
  }

  return (
    <div className="min-h-screen augusta-bg flex flex-col items-center justify-center p-4">
      {pendingSocialUser && <NameCollectionModal onSubmit={async (f, l) => { await completeSocialProfile(f, l); navigate('/') }} />}
      <AuthCard>
        {step === 'code' ? (
          <>
            <h2 className="font-display text-xl text-white mb-1 text-center">Join the Pool</h2>
            <p className="text-white/40 text-xs text-center mb-5">Enter the invite code to create your account</p>
            <form onSubmit={handleCodeSubmit} className="space-y-3">
              <div>
                <label className={labelClass}>Invite Code</label>
                <input type="text" value={inviteCode} onChange={e => setInviteCode(e.target.value)}
                  className={inputClass} placeholder="Enter code" required autoFocus autoComplete="off" />
              </div>
              {codeError && <p className="text-red-400 text-sm bg-red-400/10 rounded-lg px-3 py-2">{codeError}</p>}
              <button type="submit" disabled={codeLoading}
                className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm uppercase tracking-wider hover:bg-masters-gold-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                {codeLoading ? 'Verifying...' : <><ChevronRight size={15} /><span>Continue</span></>}
              </button>
            </form>
            <div className="mt-5 text-center">
              <p className="text-sm text-white/40">Already have an account?{' '}
                <button onClick={() => navigate('/login')} className="text-masters-gold font-semibold hover:underline">Sign In</button>
              </p>
            </div>
          </>
        ) : step === 'main' ? (
          <>
            <h2 className="font-display text-xl text-white mb-1 text-center">Join the Pool</h2>
            <p className="text-white/40 text-xs text-center mb-5">Create your account to enter</p>
            <SocialButtons onGoogle={handleGoogle} loading={loading} />
            <Divider />
            <form onSubmit={handleEmail} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>First Name</label>
                  <input type="text" value={form.firstName} onChange={handleChange('firstName')}
                    className={inputClass} placeholder="First" required maxLength={15} />
                </div>
                <div>
                  <label className={labelClass}>Last Name</label>
                  <input type="text" value={form.lastName} onChange={handleChange('lastName')}
                    className={inputClass} placeholder="Last" required maxLength={15} />
                </div>
              </div>
              <div>
                <label className={labelClass}>Email Address</label>
                <input type="email" value={form.email} onChange={handleChange('email')}
                  className={inputClass} placeholder="your@email.com" required />
              </div>
              {error && <p className="text-red-400 text-sm bg-red-400/10 rounded-lg px-3 py-2">{error}</p>}
              <button type="submit" disabled={loading}
                className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm uppercase tracking-wider hover:bg-masters-gold-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                {loading ? 'Sending Link...' : <><Mail size={15} /><span>Create Account</span></>}
              </button>
            </form>
            <div className="mt-5 text-center">
              <p className="text-sm text-white/40">Already have an account?{' '}
                <button onClick={() => navigate('/login')} className="text-masters-gold font-semibold hover:underline">Sign In</button>
              </p>
            </div>
          </>
        ) : (
          <div className="text-center py-4">
            <Mail size={32} className="text-masters-gold mx-auto mb-4" />
            <h2 className="font-display text-xl text-white mb-2">Check Your Inbox</h2>
            <p className="text-white/50 text-sm mb-1">Welcome, {form.firstName}! Activation link sent to</p>
            <p className="font-semibold text-masters-gold text-sm mb-4">{form.email}</p>
            <p className="text-white/30 text-xs mb-5">Tap the link to activate your account and pick your teams.</p>
            <p className="text-xs text-white/30">Didn't get it?{' '}
              <button onClick={() => { setStep('main'); setError('') }} className="text-masters-gold font-semibold hover:underline">Try again</button>
            </p>
          </div>
        )}
      </AuthCard>
    </div>
  )
}
