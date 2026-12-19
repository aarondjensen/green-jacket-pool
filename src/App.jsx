import { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { FeedbackProvider } from './components/Feedback'
import { LoginPage, VerifyPage, ProfileGate, FullScreen } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import { Trophy, Users, BarChart2, Shield, LogOut, Clock, MoreHorizontal, X, ListOrdered, WifiOff, AlertTriangle } from 'lucide-react'
import { db, doc, onSnapshot, DATA_ERROR_EVENT } from './lib/firebase'
import { editionYear } from './lib/edition'

// Heavier / less-visited pages load on demand
const AdminPanel = lazy(() => import('./pages/AdminPanel'))
const Stats = lazy(() => import('./pages/Stats'))
const History = lazy(() => import('./pages/History'))
const Scores = lazy(() => import('./pages/Scores'))

const Spinner = ({ className = 'h-64' }) => (
  <div className={`flex items-center justify-center ${className}`} role="status" aria-label="Loading">
    <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin motion-reduce:animate-none" />
  </div>
)

function ProtectedRoute({ children }) {
  const { user, profile, loading, profileError, retryProfile } = useAuth()
  if (loading) return <FullScreen><Spinner className="" /></FullScreen>
  if (!user) return <Navigate to="/login" replace />
  // Could not read the profile: ask to retry rather than showing the join form to an existing member.
  if (profileError && !profile) {
    return (
      <FullScreen>
        <div className="text-center px-6 max-w-sm">
          <p className="text-white font-semibold mb-1">Couldn't load your account</p>
          <p className="text-white/60 text-sm mb-4">Check your connection and try again.</p>
          <button onClick={retryProfile} className="px-5 py-2.5 rounded-xl bg-masters-gold text-masters-dark font-bold text-sm">Try again</button>
        </div>
      </FullScreen>
    )
  }
  if (!profile?.firstName || !profile?.lastName) return <ProfileGate user={user} profile={profile} />
  return children
}

// Banners for connection / data problems. Every Firestore listener reports
// failures through firebase.js, so a broken subscription is never silent.
function StatusBanners() {
  const [online, setOnline] = useState(navigator.onLine)
  const [dataError, setDataError] = useState(false)

  useEffect(() => {
    const up = () => { setOnline(true); setDataError(false) }
    const down = () => setOnline(false)
    const err = () => setDataError(true)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    window.addEventListener(DATA_ERROR_EVENT, err)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      window.removeEventListener(DATA_ERROR_EVENT, err)
    }
  }, [])

  if (!online) return (
    <div role="alert" className="flex-shrink-0 bg-amber-500 text-masters-dark text-xs font-semibold px-4 py-2 flex items-center justify-center gap-2">
      <WifiOff size={14} /> You're offline — scores will update when you reconnect.
    </div>
  )
  if (dataError) return (
    <div role="alert" className="flex-shrink-0 bg-red-700 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center gap-3">
      <AlertTriangle size={14} />
      <span>Some data couldn't be loaded.</span>
      <button onClick={() => window.location.reload()} className="underline">Reload</button>
      <button onClick={() => setDataError(false)} aria-label="Dismiss" className="opacity-80 hover:opacity-100"><X size={14} /></button>
    </div>
  )
  return null
}

function Layout({ children, settings, wentLive, onDismissLive }) {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [showMore, setShowMore] = useState(false)
  const contentRef = useRef(null)

  // Each page starts at the top of the scrolling area
  useEffect(() => { contentRef.current?.scrollTo({ top: 0 }) }, [location.pathname])

  const navItems = [
    { to: '/my-teams', label: 'My Teams', icon: Users },
    { to: '/stats', label: 'Stats', icon: BarChart2 },
    { to: '/leaderboard', label: 'Leaderboard', icon: Trophy, isCenter: true },
    { to: '/scores', label: 'Scores', icon: ListOrdered },
  ]

  return (
    <div className="h-[100dvh] flex flex-col augusta-bg"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>

      <header className="flex-shrink-0 bg-masters-dark border-b border-white/10 shadow-xl z-40">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-center"
          style={{ paddingLeft: 'max(1rem, env(safe-area-inset-left))', paddingRight: 'max(1rem, env(safe-area-inset-right))' }}>
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2">
              <img src="/favicon-96x96.png" alt="" className="w-7 h-7" />
              <span className="font-masters-script text-base text-white leading-none tracking-widest whitespace-nowrap">THE GREEN JACKET POOL</span>
            </div>
            <p className="text-masters-gold text-xs tracking-[0.2em] uppercase leading-none mt-1" style={{ fontWeight: 300 }}>{editionYear(settings)} EDITION</p>
          </div>
        </div>
      </header>

      <StatusBanners />

      {wentLive && (
        <div role="status" className="flex-shrink-0 bg-masters-gold text-masters-dark text-sm font-semibold px-4 py-2.5 flex items-center justify-center gap-3">
          <Trophy size={16} />
          <span>The tournament is live!</span>
          {location.pathname !== '/leaderboard' && (
            <button onClick={() => { navigate('/leaderboard'); onDismissLive() }} className="underline">View leaderboard</button>
          )}
          <button onClick={onDismissLive} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><X size={14} /></button>
        </div>
      )}

      <main ref={contentRef} className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="max-w-2xl mx-auto px-4 py-2">{children}</div>
      </main>

      {showMore && <div className="fixed inset-0 z-40" onClick={() => setShowMore(false)} aria-hidden="true" />}

      <nav aria-label="Primary" className="flex-shrink-0 bg-masters-dark border-t border-white/10 shadow-lg z-50 relative">
        <div className="max-w-2xl mx-auto flex items-end">
          {navItems.map(({ to, label, icon: Icon, isCenter }) => {
            const isActive = !showMore && location.pathname.startsWith(to)
            if (isCenter) {
              return (
                <NavLink key={to} to={to} onClick={() => setShowMore(false)} aria-label={label}
                  className="flex-1 flex flex-col items-center relative pb-3">
                  <div className={`w-14 h-14 -mt-5 rounded-full flex items-center justify-center shadow-lg transition-all ${isActive ? 'bg-masters-green ring-2 ring-masters-gold/50' : 'bg-masters-dark border-2 border-white/20'}`}>
                    <img src="/favicon-96x96.png" alt="" className="w-8 h-8" />
                  </div>
                  <span className={`text-xs font-medium mt-1 ${isActive ? 'text-masters-gold' : 'text-white/60'}`}>{label}</span>
                </NavLink>
              )
            }
            return (
              <NavLink key={to} to={to} onClick={() => setShowMore(false)}
                className={`flex-1 flex flex-col items-center gap-0.5 py-3 transition-colors ${isActive ? 'text-masters-gold' : 'text-white/60 hover:text-white/90'}`}>
                <Icon size={20} aria-hidden="true" />
                <span className="text-xs font-medium">{label}</span>
                {isActive && <div className="w-4 h-0.5 bg-masters-gold rounded-full" />}
              </NavLink>
            )
          })}
          <div className="flex-1 relative">
            {showMore && (
              <div role="menu" className="absolute bottom-full right-0 z-50 w-48 mb-2">
                <div className="bg-masters-dark rounded-2xl border border-white/10 shadow-2xl overflow-hidden">
                  <button role="menuitem" onClick={() => { navigate('/history'); setShowMore(false) }}
                    className={`w-full flex items-center gap-3 px-4 py-3.5 border-b border-white/10 hover:bg-white/5 transition-colors ${location.pathname === '/history' ? 'text-masters-gold' : 'text-white/80'}`}>
                    <Clock size={16} /><span className="font-semibold text-sm">History</span>
                  </button>
                  {profile?.isAdmin && (
                    <button role="menuitem" onClick={() => { navigate('/admin'); setShowMore(false) }}
                      className={`w-full flex items-center gap-3 px-4 py-3.5 border-b border-white/10 hover:bg-white/5 transition-colors ${location.pathname === '/admin' ? 'text-masters-gold' : 'text-white/80'}`}>
                      <Shield size={16} /><span className="font-semibold text-sm">Admin Panel</span>
                    </button>
                  )}
                  <button role="menuitem" onClick={() => { signOut(); setShowMore(false) }}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-white/80 hover:bg-white/5 transition-colors">
                    <LogOut size={16} /><span className="font-semibold text-sm">Sign Out</span>
                  </button>
                </div>
              </div>
            )}
            <button onClick={() => setShowMore(s => !s)} aria-haspopup="menu" aria-expanded={showMore}
              className={`w-full flex flex-col items-center gap-0.5 py-3 transition-colors ${showMore ? 'text-masters-gold' : 'text-white/60 hover:text-white/90'}`}>
              {showMore ? <X size={20} aria-hidden="true" /> : <MoreHorizontal size={20} aria-hidden="true" />}
              <span className="text-xs font-medium">More</span>
              {showMore && <div className="w-4 h-0.5 bg-masters-gold rounded-full" />}
            </button>
          </div>
        </div>
      </nav>
    </div>
  )
}

function AppRoutes() {
  const { user, profile, loading } = useAuth()
  const [settings, setSettings] = useState(null) // null until first snapshot
  const [wentLive, setWentLive] = useState(false)
  const wasActive = useRef(null)

  // Subscribe only once signed in (rules require auth — a pre-login listener would
  // be rejected and never retried). A false→true flip of isActive announces the
  // tournament start without yanking people off whatever they're doing.
  // Rules also require a profile (joining) to read pool data, so wait for one.
  const uid = user && profile ? user.uid : null
  useEffect(() => {
    if (!uid) { wasActive.current = null; return }
    return onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      const data = snap.exists() ? snap.data() : {}
      const active = !!data.isActive
      if (wasActive.current === false && active) setWentLive(true)
      wasActive.current = active
      setSettings(data)
    }, () => setSettings({}))
  }, [uid])

  if (loading || (uid && settings === null)) return <FullScreen><Spinner className="" /></FullScreen>

  const tournamentActive = !!settings?.isActive
  const wrap = (page) => (
    <ProtectedRoute>
      <Layout settings={settings} wentLive={wentLive} onDismissLive={() => setWentLive(false)}>
        <Suspense fallback={<Spinner />}>{page}</Suspense>
      </Layout>
    </ProtectedRoute>
  )

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/register" element={<Navigate to="/login" replace />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/" element={<Navigate to={user && tournamentActive ? '/leaderboard' : '/my-teams'} replace />} />
      <Route path="/leaderboard" element={wrap(<Leaderboard />)} />
      <Route path="/my-teams" element={wrap(<MyTeams />)} />
      <Route path="/stats" element={wrap(<Stats />)} />
      <Route path="/history" element={wrap(<History />)} />
      <Route path="/scores" element={wrap(<Scores />)} />
      <Route path="/admin" element={wrap(<AdminPanel />)} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <FeedbackProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </FeedbackProvider>
    </BrowserRouter>
  )
}
