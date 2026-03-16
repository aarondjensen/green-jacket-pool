import { BrowserRouter, Routes, Route, Navigate, NavLink, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage, RegisterPage, VerifyPage } from './pages/AuthPages'
import Leaderboard from './pages/Leaderboard'
import MyTeams from './pages/MyTeams'
import AdminPanel from './pages/AdminPanel'
import { Trophy, Users, Shield, Flag, LogOut } from 'lucide-react'

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="min-h-screen bg-masters-cream flex items-center justify-center"><div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>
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
    <div className="min-h-screen bg-masters-cream pb-24">
      <div className="bg-masters-green text-white sticky top-0 z-40 shadow-lg">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-masters-gold flex items-center justify-center"><Flag size={14} className="text-masters-dark" /></div>
            <span className="font-display text-lg font-bold tracking-wide">Augusta Fantasy</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/70 hidden sm:block">{profile?.firstName} {profile?.lastName}</span>
            <button onClick={signOut} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors" title="Sign Out"><LogOut size={16} className="text-white/80" /></button>
          </div>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 py-5">{children}</div>
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 shadow-lg z-40">
        <div className="max-w-2xl mx-auto flex">
          {navItems.map(({ to, label, icon: Icon }) => {
            const isActive = to === '/' ? location.pathname === '/' : location.pathname.startsWith(to)
            return (
              <NavLink key={to} to={to} className={`flex-1 flex flex-col items-center gap-0.5 py-3 transition-colors ${isActive ? 'text-masters-green' : 'text-gray-400 hover:text-gray-600'}`}>
                <Icon size={20} />
                <span className="text-xs font-medium">{label}</span>
                {isActive && <div className="w-4 h-0.5 bg-masters-green rounded-full" />}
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
  if (loading) return <div className="min-h-screen bg-masters-cream flex items-center justify-center"><div className="w-10 h-10 border-4 border-masters-green border-t-transparent rounded-full animate-spin" /></div>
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
