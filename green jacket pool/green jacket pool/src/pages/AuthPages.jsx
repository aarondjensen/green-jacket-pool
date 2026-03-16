import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { Flag, ChevronRight, ArrowLeft, Mail, CheckCircle, Loader } from 'lucide-react'

const MastersLogo = () => (
  <div className="flex flex-col items-center mb-8">
    <div className="w-16 h-16 rounded-full bg-masters-green flex items-center justify-center mb-3 shadow-lg">
      <Flag className="text-masters-gold" size={28} />
    </div>
    <h1 className="font-display text-3xl text-masters-dark font-bold tracking-wide">Augusta Fantasy</h1>
    <p className="text-masters-green text-sm font-medium tracking-widest uppercase mt-1">The Masters 2025</p>
  </div>
)

// ─── VERIFY PAGE (handles incoming magic link) ────────────────────────────────
export const VerifyPage = () => {
  const { completeSignIn, isSignInWithEmailLink } = useAuth()
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking') // checking | needEmail | verifying | done | error
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const link = window.location.href
    if (!isSignInWithEmailLink(link)) {
      navigate('/login')
      return
    }
    // Try email from localStorage first (same device)
    const savedEmail = localStorage.getItem('emailForSignIn')
    if (savedEmail) {
      doSignIn(savedEmail, link)
    } else {
      // Different device — ask for email
      setStatus('needEmail')
    }
  }, [])

  const doSignIn = async (emailAddr, link) => {
    setStatus('verifying')
    const { error } = await completeSignIn(emailAddr, link || window.location.href)
    if (error) {
      setError(error.message || 'Invalid or expired link. Please try again.')
      setStatus('error')
    } else {
      setStatus('done')
      setTimeout(() => navigate('/'), 1200)
    }
  }

  return (
    <div className="min-h-screen bg-masters-cream flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <MastersLogo />
        <div className="bg-white rounded-2xl shadow-xl p-8 border border-masters-light text-center">
          {status === 'checking' && (
            <><Loader size={32} className="animate-spin text-masters-green mx-auto mb-3" /><p className="text-gray-500">Verifying your link...</p></>
          )}
          {status === 'verifying' && (
            <><Loader size={32} className="animate-spin text-masters-green mx-auto mb-3" /><p className="text-gray-500">Signing you in...</p></>
          )}
          {status === 'done' && (
            <>
              <div className="w-14 h-14 bg-green-50 rounded-full flex items-center justify-center mx-auto mb-3">
                <CheckCircle size={28} className="text-masters-green" />
              </div>
              <p className="font-display text-lg text-masters-dark">You're in!</p>
              <p className="text-gray-400 text-sm mt-1">Redirecting to the pool...</p>
            </>
          )}
          {status === 'error' && (
            <>
              <p className="text-red-500 font-medium mb-2">Link invalid or expired</p>
              <p className="text-gray-400 text-sm mb-4">{error}</p>
              <button onClick={() => navigate('/login')} className="text-masters-green font-semibold text-sm hover:underline">
                Back to Sign In
              </button>
            </>
          )}
          {status === 'needEmail' && (
            <>
              <div className="w-14 h-14 bg-masters-green/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Mail size={24} className="text-masters-green" />
              </div>
              <h2 className="font-display text-lg text-masters-dark mb-2">Confirm Your Email</h2>
              <p className="text-gray-400 text-sm mb-4">Looks like you opened this on a different device. Enter your email to continue.</p>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50 mb-3"
                placeholder="your@email.com"
                autoFocus
              />
              {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
              <button
                onClick={() => doSignIn(email, null)}
                disabled={!email}
                className="w-full bg-masters-green text-white py-3 rounded-xl font-semibold text-sm hover:bg-masters-dark transition-colors disabled:opacity-50"
              >
                Verify & Sign In
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── LOGIN PAGE ───────────────────────────────────────────────────────────────
export const LoginPage = () => {
  const [step, setStep] = useState('email') // email | sent
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { sendLink } = useAuth()
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    const { error } = await sendLink({ email })
    setLoading(false)
    if (error) setError(error.message)
    else setStep('sent')
  }

  return (
    <div className="min-h-screen bg-masters-cream flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <MastersLogo />
        <div className="bg-white rounded-2xl shadow-xl p-6 border border-masters-light">
          {step === 'email' ? (
            <>
              <h2 className="font-display text-xl text-masters-dark mb-1 text-center">Welcome Back</h2>
              <p className="text-gray-400 text-xs text-center mb-5">We'll send a secure sign-in link to your email</p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-masters-dark uppercase tracking-wider mb-1.5">Email Address</label>
                  <input
                    type="email" value={email} onChange={e => setEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50"
                    placeholder="your@email.com" autoFocus required
                  />
                </div>
                {error && <p className="text-red-500 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}
                <button type="submit" disabled={loading}
                  className="w-full bg-masters-green text-white py-3.5 rounded-xl font-semibold text-sm uppercase tracking-wider hover:bg-masters-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                  {loading ? 'Sending...' : <><span>Send Sign-In Link</span><ChevronRight size={16} /></>}
                </button>
              </form>
              <div className="mt-5 text-center">
                <p className="text-sm text-gray-500">New to the pool?{' '}
                  <button onClick={() => navigate('/register')} className="text-masters-green font-semibold hover:underline">Create Account</button>
                </p>
              </div>
            </>
          ) : (
            <div className="text-center py-4">
              <div className="w-16 h-16 bg-masters-green/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Mail size={28} className="text-masters-green" />
              </div>
              <h2 className="font-display text-xl text-masters-dark mb-2">Check Your Inbox</h2>
              <p className="text-gray-500 text-sm mb-1">We sent a sign-in link to</p>
              <p className="font-semibold text-masters-dark text-sm mb-4">{email}</p>
              <p className="text-gray-400 text-xs mb-5">Tap the link in the email to sign in. The link expires in 1 hour.</p>
              <button
                onClick={() => { setStep('email'); setEmail(''); setError('') }}
                className="text-masters-green text-sm font-semibold flex items-center gap-1.5 mx-auto hover:underline"
              >
                <ArrowLeft size={14} /> Use a different email
              </button>
            </div>
          )}
        </div>
        <p className="text-center text-xs text-gray-400 mt-6">Augusta Fantasy Pool • Members Only</p>
      </div>
    </div>
  )
}

// ─── REGISTER PAGE ────────────────────────────────────────────────────────────
export const RegisterPage = () => {
  const [step, setStep] = useState('info') // info | sent
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { sendLink } = useAuth()
  const navigate = useNavigate()

  const handleChange = (field) => (e) => setForm(prev => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    const { error } = await sendLink({ email: form.email, firstName: form.firstName, lastName: form.lastName })
    setLoading(false)
    if (error) setError(error.message)
    else setStep('sent')
  }

  return (
    <div className="min-h-screen bg-masters-cream flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <MastersLogo />
        <div className="bg-white rounded-2xl shadow-xl p-6 border border-masters-light">
          {step === 'info' ? (
            <>
              <h2 className="font-display text-xl text-masters-dark mb-1 text-center">Join the Pool</h2>
              <p className="text-gray-400 text-xs text-center mb-5">We'll email you a secure link to activate your account</p>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-masters-dark uppercase tracking-wider mb-1.5">First Name</label>
                    <input type="text" value={form.firstName} onChange={handleChange('firstName')}
                      className="w-full px-3 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50 text-sm"
                      placeholder="First" autoFocus required />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-masters-dark uppercase tracking-wider mb-1.5">Last Name</label>
                    <input type="text" value={form.lastName} onChange={handleChange('lastName')}
                      className="w-full px-3 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50 text-sm"
                      placeholder="Last" required />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-masters-dark uppercase tracking-wider mb-1.5">Email Address</label>
                  <input type="email" value={form.email} onChange={handleChange('email')}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-masters-green text-gray-800 bg-gray-50"
                    placeholder="your@email.com" required />
                </div>
                {error && <p className="text-red-500 text-sm bg-red-50 rounded-lg px-3 py-2">{error}</p>}
                <button type="submit" disabled={loading}
                  className="w-full bg-masters-green text-white py-3.5 rounded-xl font-semibold text-sm uppercase tracking-wider hover:bg-masters-dark transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                  {loading ? 'Sending Link...' : <><span>Create Account</span><ChevronRight size={16} /></>}
                </button>
              </form>
              <div className="mt-5 text-center">
                <p className="text-sm text-gray-500">Already have an account?{' '}
                  <button onClick={() => navigate('/login')} className="text-masters-green font-semibold hover:underline">Sign In</button>
                </p>
              </div>
            </>
          ) : (
            <div className="text-center py-4">
              <div className="w-16 h-16 bg-masters-green/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <Mail size={28} className="text-masters-green" />
              </div>
              <h2 className="font-display text-xl text-masters-dark mb-2">Check Your Inbox</h2>
              <p className="text-gray-500 text-sm mb-1">Welcome, {form.firstName}! We sent an activation link to</p>
              <p className="font-semibold text-masters-dark text-sm mb-4">{form.email}</p>
              <p className="text-gray-400 text-xs mb-5">Tap the link in the email to activate your account and pick your teams. The link expires in 1 hour.</p>
              <p className="text-xs text-gray-400">Didn't get it? Check your spam folder or{' '}
                <button onClick={() => { setStep('info'); setError('') }} className="text-masters-green font-semibold hover:underline">try again</button>.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
