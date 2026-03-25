import { createContext, useContext, useEffect, useState } from 'react'
import {
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
} from 'firebase/auth'
import { auth, db, doc, getDoc, setDoc, serverTimestamp, onSnapshot } from '../lib/firebase'

const AuthContext = createContext({})

const actionCodeSettings = {
  url: `${window.location.origin}/verify`,
  handleCodeInApp: true,
}
// Note: add your domain to Firebase Console → Authentication → Settings →
// Authorized domains AND make sure /verify path is reachable

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  // For social sign-ins that need name collection after
  const [pendingSocialUser, setPendingSocialUser] = useState(null)

  useEffect(() => {
    let profileUnsub = null
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser)
      // Clean up previous profile listener
      if (profileUnsub) { profileUnsub(); profileUnsub = null }
      if (firebaseUser) {
        // Real-time profile listener — updates instantly when admin changes payment status etc.
        const ref = doc(db, 'profiles', firebaseUser.uid)
        profileUnsub = onSnapshot(ref, snap => {
          if (snap.exists()) setProfile({ id: snap.id, ...snap.data() })
          else setProfile(null)
        })
      } else {
        setProfile(null)
      }
      setLoading(false)
    })
    return () => { unsub(); if (profileUnsub) profileUnsub() }
  }, [])

  const loadProfile = async (firebaseUser) => {
    const ref = doc(db, 'profiles', firebaseUser.uid)
    const snap = await getDoc(ref)
    if (snap.exists()) {
      setProfile({ id: snap.id, ...snap.data() })
    } else {
      setProfile(null)
    }
    return snap.exists() ? snap.data() : null
  }

  const createProfile = async (firebaseUser, firstName, lastName) => {
    const ref = doc(db, 'profiles', firebaseUser.uid)
    await setDoc(ref, {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      firstName,
      lastName,
      isAdmin: false,
      hasPaid: false,
      paidAt: null,
      createdAt: serverTimestamp(),
    })
    await loadProfile(firebaseUser)
  }

  // ── Email magic link ──────────────────────────────────────────────────────
  const sendLink = async ({ email, firstName, lastName }) => {
    try {
      if (firstName) {
        localStorage.setItem('pendingFirstName', firstName)
        localStorage.setItem('pendingLastName', lastName)
      }
      localStorage.setItem('emailForSignIn', email)
      await sendSignInLinkToEmail(auth, email, actionCodeSettings)
      return { error: null }
    } catch (err) {
      return { error: err }
    }
  }

  const completeSignIn = async (email, link) => {
    try {
      const result = await signInWithEmailLink(auth, email, link)
      const firebaseUser = result.user
      const firstName = localStorage.getItem('pendingFirstName') || ''
      const lastName = localStorage.getItem('pendingLastName') || ''
      const ref = doc(db, 'profiles', firebaseUser.uid)
      const snap = await getDoc(ref)
      if (!snap.exists()) {
        await createProfile(firebaseUser, firstName, lastName)
        // No name collected (plain login flow) — prompt for it
        if (!firstName) setPendingSocialUser(firebaseUser)
      } else {
        await loadProfile(firebaseUser)
        // Existing profile missing name — prompt to fill it in
        const profileData = snap.data()
        if (!profileData.firstName) setPendingSocialUser(firebaseUser)
      }
      localStorage.removeItem('emailForSignIn')
      localStorage.removeItem('pendingFirstName')
      localStorage.removeItem('pendingLastName')
      return { error: null }
    } catch (err) {
      return { error: err }
    }
  }

  // ── Google sign-in ────────────────────────────────────────────────────────
  const signInWithGoogle = async () => {
    try {
      const provider = new GoogleAuthProvider()
      const result = await signInWithPopup(auth, provider)
      const firebaseUser = result.user
      const ref = doc(db, 'profiles', firebaseUser.uid)
      const snap = await getDoc(ref)
      if (!snap.exists()) {
        // Google gives us name — split it
        const displayName = firebaseUser.displayName || ''
        const parts = displayName.trim().split(' ')
        const firstName = parts[0] || ''
        const lastName = parts.slice(1).join(' ') || ''
        // If we got a name from Google, create profile immediately
        if (firstName) {
          await createProfile(firebaseUser, firstName, lastName)
          return { error: null, needsName: false }
        } else {
          // Rare: Google account has no display name — collect it
          setPendingSocialUser(firebaseUser)
          return { error: null, needsName: true }
        }
      } else {
        await loadProfile(firebaseUser)
        return { error: null, needsName: false }
      }
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user') return { error: null, needsName: false }
      return { error: err }
    }
  }

  // ── Apple sign-in ─────────────────────────────────────────────────────────
  const signInWithApple = async () => {
    try {
      const provider = new OAuthProvider('apple.com')
      provider.addScope('email')
      provider.addScope('name')
      const result = await signInWithPopup(auth, provider)
      const firebaseUser = result.user
      // Apple only shares name on first sign-in
      const credential = OAuthProvider.credentialFromResult(result)
      const ref = doc(db, 'profiles', firebaseUser.uid)
      const snap = await getDoc(ref)
      if (!snap.exists()) {
        const displayName = firebaseUser.displayName || ''
        const parts = displayName.trim().split(' ')
        const firstName = parts[0] || ''
        const lastName = parts.slice(1).join(' ') || ''
        if (firstName) {
          await createProfile(firebaseUser, firstName, lastName)
          return { error: null, needsName: false }
        } else {
          setPendingSocialUser(firebaseUser)
          return { error: null, needsName: true }
        }
      } else {
        await loadProfile(firebaseUser)
        return { error: null, needsName: false }
      }
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user') return { error: null, needsName: false }
      return { error: err }
    }
  }

  // Complete profile for social sign-ins that didn't return a name
  const completeSocialProfile = async (firstName, lastName) => {
    if (!pendingSocialUser) return
    await createProfile(pendingSocialUser, firstName, lastName)
    setPendingSocialUser(null)
  }

  const signOut = async () => {
    await firebaseSignOut(auth)
    setUser(null)
    setProfile(null)
  }

  const refreshProfile = async () => { if (user) await loadProfile(user) }

  return (
    <AuthContext.Provider value={{
      user, profile, loading, pendingSocialUser,
      sendLink, completeSignIn,
      signInWithGoogle, signInWithApple, completeSocialProfile,
      signOut, refreshProfile, isSignInWithEmailLink,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
