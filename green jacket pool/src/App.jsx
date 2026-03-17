import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import AdminPanel from './pages/AdminPanel'
import { Trophy, Users, Shield, LogOut } from 'lucide-react'

// Masters-style flag icon for header
const MastersFlag = () => (
  <svg width="28" height="28" viewBox="0 0 48 48" fill="none">
    <circle cx="24" cy="24" r="24" fill="#1a5c38" />
    <rect x="22" y="8" width="2.5" height="32" fill="#f0c040" rx="1"/>
    <path d="M24.5 10 L36 16 L24.5 22 Z" fill="#f0c040"/>
  </svg>
)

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
  const navItems = [
    { to: '/', label: 'Leaderboard', icon: Trophy },
    { to: '/my-teams', label: 'My Teams', icon: Users },
    ...(profile?.isAdmin ? [{ to: '/admin', label: 'Admin', icon: Shield }] : [])
  ]

  return (
    <div className="min-h-screen augusta-bg pb-20">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-masters-dark/90 backdrop-blur-md border-b border-white/10 shadow-xl">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between relative">
          <div className="flex flex-col items-center mx-auto">
            <div className="flex items-center gap-2">
              <MastersFlag />
              <span className="font-masters-script text-base text-white leading-none tracking-widest whitespace-nowrap">THE GREEN JACKET POOL</span>
            </div>
            <p className="text-masters-gold text-xs tracking-[0.2em] uppercase leading-none mt-1" style={{fontWeight:200}}>THE 2026 EDITION</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/40 hidden sm:block">{profile?.firstName} {profile?.lastName}</span>
            <button onClick={signOut} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors" title="Sign Out">
              <LogOut size={16} className="text-white/60" />
            </button>
          </div>
        </div>
      </div>

      {/* Page content */}
      <div className="max-w-2xl mx-auto px-4 py-5">
        {children}
      </div>

      {/* Bottom nav — scoreboard style */}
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
  if (loading) return (
    <div className="min-h-screen augusta-bg flex items-center justify-center">
      <div className="w-10 h-10 border-4 border-masters-gold border-t-transparent rounded-full animate-spin" />
    </div>
  )
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <RegisterPage />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/" element={<ProtectedRoute><Layout><Leaderboard /></Layout></ProtectedRoute>} />
      <Route path="/my-teams" element={<ProtectedRoute><Layout><MyTeams /></Layout></ProtectedRoute>} />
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
