import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import AdminPanel from './pages/AdminPanel'
import Stats from './pages/Stats'
import History from './pages/History'
import Players from './pages/Players'
import { Trophy, Users, BarChart2, Shield, LogOut, Clock, MoreHorizontal, X, ListOrdered } from 'lucide-react'
import { db, doc, onSnapshot } from './lib/firebase'

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return (
    <div className="min-h-screen augusta-bg flex items-center justify-center">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )
  if (!user) return <Navigate to="/login" replace />
  return children
}

function Layout({ children }) {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [showMore, setShowMore] = useState(false)

  const navItems = [
    { to: '/my-teams',    label: 'My Teams',    icon: Users },
    { to: '/stats',       label: 'Stats',       icon: BarChart2 },
    { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    { to: '/players',     label: 'Scores',      icon: ListOrdered },
  ]

  return (
    <div className="min-h-screen augusta-bg pb-20" style={{paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))', paddingTop: 'env(safe-area-inset-top)'}}>
      {/* Header */}
      <div className="sticky top-0 z-40 bg-masters-dark/90 backdrop-blur-md border-b border-white/10 shadow-xl">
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

      {/* Page content */}
      <div className="max-w-2xl mx-auto px-4 py-5">
        {children}
      </div>

      {/* More popup backdrop */}
      {showMore && (
        <div className="fixed inset-0 z-40" onClick={() => setShowMore(false)} />
      )}

      {/* Bottom nav */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-masters-dark/95 backdrop-blur-md border-t border-white/10 shadow-lg" style={{paddingBottom: 'max(env(safe-area-inset-bottom), 8px)'}}>
        <div className="max-w-2xl mx-auto flex">
          {navItems.map(({ to, label, icon: Icon }) => {
            const isActive = location.pathname.startsWith(to)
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
      <Route path="/players" element={<ProtectedRoute><Layout><Players /></Layout></ProtectedRoute>} />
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
