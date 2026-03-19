import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import AdminPanel from './pages/AdminPanel'
import Stats from './pages/Stats'
import History from './pages/History'
import { Trophy, Users, BarChart2, Shield, LogOut, Clock } from 'lucide-react'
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

  const navItems = [
    { to: '/', label: 'My Teams', icon: Users },
    { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    { to: '/stats', label: 'Stats', icon: BarChart2 },
    { to: '/history', label: 'History', icon: Clock },
  ]

  return (
    <div className="min-h-screen augusta-bg pb-20">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-masters-dark/90 backdrop-blur-md border-b border-white/10 shadow-xl">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          {/* Left — admin icon (admins only) or spacer */}
          <div className="w-9 flex items-center justify-start">
            {profile?.isAdmin && (
              <button onClick={() => navigate('/admin')}
                className={`p-1.5 rounded-lg transition-colors ${location.pathname === '/admin' ? 'bg-masters-gold/20 text-masters-gold' : 'hover:bg-white/10 text-white/50'}`}
                title="Admin Panel">
                <Shield size={16} />
              </button>
            )}
          </div>

          {/* Center — logo */}
          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2">
              <img src="/favicon.svg" alt="logo" className="w-7 h-7" />
              <span className="font-masters-script text-base text-white leading-none tracking-widest whitespace-nowrap">THE GREEN JACKET POOL</span>
            </div>
            <p className="text-masters-gold text-xs tracking-[0.2em] uppercase leading-none mt-1" style={{fontWeight:200}}>THE 2026 EDITION</p>
          </div>

          {/* Right — logout */}
          <div className="w-9 flex items-center justify-end">
            <button onClick={signOut} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors" title="Sign Out">
              <LogOut size={16} className="text-white/50" />
            </button>
          </div>
        </div>
      </div>

      {/* Page content */}
      <div className="max-w-2xl mx-auto px-4 py-5">
        {children}
      </div>

      {/* Bottom nav */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-masters-dark/95 backdrop-blur-md border-t border-white/10">
        <div className="max-w-2xl mx-auto flex">
          {navItems.map(({ to, label, icon: Icon }) => {
            const isActive = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)
            return (
              <NavLink key={to} to={to}
                className={`flex-1 flex flex-col items-center gap-0.5 py-3 transition-colors
                  ${isActive ? 'text-masters-gold' : 'text-white/40 hover:text-white/70'}`}>
                <Icon size={20} />
                <span className="text-xs font-medium">{label}</span>
                {isActive && <div className="w-4 h-0.5 bg-masters-gold rounded-full" />}
              </NavLink>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function AppRoutes() {
  const { user, loading } = useAuth()
  const [tournamentActive, setTournamentActive] = useState(false)

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'tournament'), snap => {
      if (snap.exists()) setTournamentActive(!!snap.data().isActive)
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
      <Route path="/" element={<ProtectedRoute><Layout>{home}</Layout></ProtectedRoute>} />
      <Route path="/leaderboard" element={<ProtectedRoute><Layout><Leaderboard /></Layout></ProtectedRoute>} />
      <Route path="/my-teams" element={<ProtectedRoute><Layout><MyTeams /></Layout></ProtectedRoute>} />
      <Route path="/stats" element={<ProtectedRoute><Layout><Stats /></Layout></ProtectedRoute>} />
      <Route path="/history" element={<ProtectedRoute><Layout><History /></Layout></ProtectedRoute>} />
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
