import { useState, useEffect, useRef } from 'react'
import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import AdminPanel from './pages/AdminPanel'
import Stats from './pages/Stats'
import History from './pages/History'
import Scores from './pages/Scores'
import { Trophy, Users, BarChart2, Shield, LogOut, Clock, MoreHorizontal, X, ListOrdered } from 'lucide-react'
import { db, doc, onSnapshot, setDoc } from './lib/firebase'

// Blocking name collection screen — shown when a user is authenticated
// but has no first/last name on their profile
function NameGate({ user }) {
  const [form, setForm] = useState({ firstName: '', lastName: '' })
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    const first = form.firstName.trim()
    const last = form.lastName.trim()
    if (!first || !last) return
    setSaving(true)
    await setDoc(doc(db, 'profiles', user.uid), {
      firstName: first,
      lastName: last,
    }, { merge: true })
    setSaving(false)
  }

  return (
    <div className="min-h-screen augusta-bg flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm mx-auto flex flex-col items-center">
        <div className="flex flex-col items-center mb-6 px-4 text-center">
          <img src="/favicon.svg" alt="The Green Jacket Pool" className="w-20 h-auto" />
          <h1 className="font-masters-script text-2xl text-white mt-3 tracking-widest text-center whitespace-nowrap">
            THE GREEN JACKET POOL
          </h1>
        </div>
        <div className="w-full bg-masters-dark/80 backdrop-blur-md rounded-2xl border border-white/10 shadow-2xl p-6">
          <h2 className="font-display text-xl text-white mb-1 text-center">Almost there</h2>
          <p className="text-white/50 text-sm mb-5 text-center">We need your name for the leaderboard and payments.</p>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-white/60 tracking-wider mb-1.5">First Name</label>
                <input type="text" value={form.firstName}
                  onChange={e => setForm(p => ({ ...p, firstName: e.target.value }))}
                  className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-masters-gold focus:border-transparent text-sm"
                  placeholder="First" autoFocus required maxLength={20} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-white/60 tracking-wider mb-1.5">Last Name</label>
                <input type="text" value={form.lastName}
                  onChange={e => setForm(p => ({ ...p, lastName: e.target.value }))}
                  className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:ring-2 focus:ring-masters-gold focus:border-transparent text-sm"
                  placeholder="Last" required maxLength={20} />
              </div>
            </div>
            <button type="submit" disabled={saving || !form.firstName.trim() || !form.lastName.trim()}
              className="w-full bg-masters-gold text-masters-dark py-3 rounded-xl font-bold text-sm hover:bg-masters-gold-dark transition-colors disabled:opacity-60">
              {saving ? 'Saving...' : 'Continue →'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

function ProtectedRoute({ children }) {
  const { user, profile, loading } = useAuth()
  if (loading) return (
    <div className="min-h-screen augusta-bg flex items-center justify-center">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (!user) return <Navigate to="/login" replace />
  if (!profile?.firstName || !profile?.lastName) return <NameGate user={user} />
  return children
}

function Layout({ children }) {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [showMore, setShowMore] = useState(false)

  // ── Pull-to-refresh ──────────────────────────────────────────────────────
  const [pullY, setPullY] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const touchRef = useRef(null)
  const contentRef = useRef(null)
  const pullThreshold = 80

  const handleTouchStart = (e) => {
    // Only activate when content is scrolled to top
    const scrollTop = contentRef.current ? contentRef.current.scrollTop : 0
    if (scrollTop <= 0) {
      touchRef.current = e.touches[0].clientY
    } else {
      touchRef.current = null
    }
  }

  const handleTouchMove = (e) => {
    if (touchRef.current === null || refreshing) return
    const scrollTop = contentRef.current ? contentRef.current.scrollTop : 0
    const diff = e.touches[0].clientY - touchRef.current
    if (diff > 0 && scrollTop <= 0) {
      // Dampen the pull — move at 40% of finger distance
      setPullY(Math.min(diff * 0.4, pullThreshold * 1.5))
    }
  }

  const handleTouchEnd = () => {
    if (touchRef.current === null) return
    if (pullY >= pullThreshold && !refreshing) {
      setRefreshing(true)
      setPullY(pullThreshold * 0.6)
      // Short delay then reload to pick up any fresh data
      setTimeout(() => window.location.reload(), 400)
    } else {
      setPullY(0)
    }
    touchRef.current = null
  }

  const navItems = [
    { to: '/my-teams',    label: 'My Teams',    icon: Users },
    { to: '/stats',       label: 'Stats',       icon: BarChart2 },
    { to: '/leaderboard', label: 'Leaderboard', icon: Trophy, isCenter: true },
    { to: '/scores',      label: 'Scores',      icon: ListOrdered },
  ]

  return (
    <div className="h-[100dvh] flex flex-col augusta-bg"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)"
      }}>

      {/* Header — part of flex layout, never scrolls */}
      <div className="flex-shrink-0 bg-masters-dark border-b border-white/10 shadow-xl z-40">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-center" style={{paddingLeft: 'max(1rem, env(safe-area-inset-left))', paddingRight: 'max(1rem, env(safe-area-inset-right))'}}>
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2">
              <img src="/favicon.svg" alt="logo" className="w-7 h-7" />
              <span className="font-masters-script text-base text-white leading-none tracking-widest whitespace-nowrap">THE GREEN JACKET POOL</span>
            </div>
            <p className="text-masters-gold text-xs tracking-[0.2em] uppercase leading-none mt-1" style={{fontWeight:200}}>2026 EDITION</p>
          </div>
        </div>
      </div>

      {/* Scrollable content area — only this part scrolls */}
      <div
        ref={contentRef}
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Pull-to-refresh indicator */}
        <div className="overflow-hidden transition-all duration-200 ease-out flex items-end justify-center"
          style={{ height: pullY > 0 ? `${pullY}px` : '0px' }}>
          <div className={`mb-2 transition-all duration-200 ${pullY >= pullThreshold ? 'scale-110' : ''}`}>
            <div className={`w-6 h-6 border-2 border-masters-gold rounded-full
              ${refreshing ? 'border-t-transparent animate-spin' : ''}`}
              style={{ opacity: Math.min(pullY / pullThreshold, 1),
                transform: `rotate(${pullY * 3}deg)` }} />
          </div>
        </div>

        {/* Page content */}
        <div className="max-w-2xl mx-auto px-4 py-2">
          {children}
        </div>
      </div>

      {/* More popup backdrop */}
      {showMore && (
        <div className="fixed inset-0 z-40" onClick={() => setShowMore(false)} />
      )}

      {/* Bottom nav — part of flex layout, never scrolls */}
      <div className="flex-shrink-0 bg-masters-dark border-t border-white/10 shadow-lg z-50 relative">
        <div className="max-w-2xl mx-auto flex items-end">
          {navItems.map(({ to, label, icon: Icon, isCenter }) => {
            const isActive = !showMore && location.pathname.startsWith(to)
            if (isCenter) {
              return (
                <NavLink key={to} to={to}
                  onClick={() => setShowMore(false)}
                  className="flex-1 flex flex-col items-center relative pb-3">
                  <div className={`w-14 h-14 -mt-5 rounded-full flex items-center justify-center shadow-lg transition-all ${isActive ? 'bg-masters-green ring-2 ring-masters-gold/50' : 'bg-masters-dark border-2 border-white/20'}`}>
                    <img src="/favicon-96x96.png" alt="Leaderboard" className="w-8 h-8" />
                  </div>
                  <span className={`text-xs font-medium mt-1 ${isActive ? 'text-masters-gold' : 'text-white/40'}`}>{label}</span>
                </NavLink>
              )
            }
            return (
              <NavLink key={to} to={to}
                onClick={() => setShowMore(false)}
                className={`flex-1 flex flex-col items-center gap-0.5 py-3 transition-colors
                  ${isActive ? 'text-masters-gold' : 'text-white/40 hover:text-white/70'}`}>
                <Icon size={20} />
                <span className="text-xs font-medium">{label}</span>
                {isActive && <div className="w-4 h-0.5 bg-masters-gold rounded-full" />}
              </NavLink>
            )
          })}
          {/* More button — popup positioned relative to this */}
          <div className="flex-1 relative">
            {showMore && (
              <div className="absolute bottom-full right-0 z-50 w-48 mb-2">
                <div className="bg-masters-dark rounded-2xl border border-white/10 shadow-2xl overflow-hidden">
                  <button
                    onClick={() => { navigate('/history'); setShowMore(false) }}
                    className={`w-full flex items-center gap-3 px-4 py-3.5 border-b border-white/10 hover:bg-white/5 transition-colors ${location.pathname === '/history' ? 'text-masters-gold' : 'text-white/80'}`}>
                    <Clock size={16} />
                    <span className="font-semibold text-sm">History</span>
                  </button>
                  {profile?.isAdmin && (
                    <button
                      onClick={() => { navigate('/admin'); setShowMore(false) }}
                      className={`w-full flex items-center gap-3 px-4 py-3.5 border-b border-white/10 hover:bg-white/5 transition-colors ${location.pathname === '/admin' ? 'text-masters-gold' : 'text-white/80'}`}>
                      <Shield size={16} />
                      <span className="font-semibold text-sm">Admin Panel</span>
                    </button>
                  )}
                  <button
                    onClick={() => { signOut(); setShowMore(false) }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-white/80 hover:bg-white/5 transition-colors">
                    <LogOut size={16} />
                    <span className="font-semibold text-sm">Sign Out</span>
                  </button>
                </div>
              </div>
            )}
            <button
              onClick={() => setShowMore(s => !s)}
              className={`w-full flex flex-col items-center gap-0.5 py-3 transition-colors
                ${showMore ? 'text-masters-gold' : 'text-white/40 hover:text-white/70'}`}>
              {showMore ? <X size={20} /> : <MoreHorizontal size={20} />}
              <span className="text-xs font-medium">More</span>
              {showMore && <div className="w-4 h-0.5 bg-masters-gold rounded-full" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function AppRoutes() {
  const { user, loading } = useAuth()
  const [tournamentActive, setTournamentActive] = useState(false)

  const navigate = useNavigate()

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) {
        const active = !!snap.data().isActive
        setTournamentActive(active)
        // When tournament goes live, redirect everyone to leaderboard
        if (active) navigate('/leaderboard', { replace: true })
      }
    })
    return unsub
  }, [])

  if (loading) return (
    <div className="min-h-screen augusta-bg flex items-center justify-center">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const home = tournamentActive ? <Leaderboard /> : <MyTeams />

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <RegisterPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/" element={<Navigate to={tournamentActive ? '/leaderboard' : '/my-teams'} replace />} />
      <Route path="/leaderboard" element={<ProtectedRoute><Layout><Leaderboard /></Layout></ProtectedRoute>} />
      <Route path="/my-teams" element={<ProtectedRoute><Layout><MyTeams /></Layout></ProtectedRoute>} />
      <Route path="/stats" element={<ProtectedRoute><Layout><Stats /></Layout></ProtectedRoute>} />
      <Route path="/history" element={<ProtectedRoute><Layout><History /></Layout></ProtectedRoute>} />
      <Route path="/scores" element={<ProtectedRoute><Layout><Scores /></Layout></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute><Layout><AdminPanel /></Layout></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}
