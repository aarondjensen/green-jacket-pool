import { createContext, useContext, useEffect, useState } from 'react'
import {
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut as firebaseSignOut,
  onAuthStateChanged,
} from 'firebase/auth'
import { auth, db, doc, getDoc, setDoc, serverTimestamp } from '../lib/firebase'

const AuthContext = createContext({})

// Firebase email link config — must match your authorized domains in Firebase Console
const actionCodeSettings = {
  url: `${window.location.origin}/verify`,
  handleCodeInApp: true,
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser)
      if (firebaseUser) {
        await loadProfile(firebaseUser)
      } else {
        setProfile(null)
      }
      setLoading(false)
    })
    return unsub
  }, [])

  const loadProfile = async (firebaseUser) => {
    const ref = doc(db, 'profiles', firebaseUser.uid)
    const snap = await getDoc(ref)
    if (snap.exists()) {
      setProfile({ id: snap.id, ...snap.data() })
    } else {
      setProfile(null)
    }
  }

  // Step 1: Send magic link email
  const sendLink = async ({ email, firstName, lastName }) => {
    try {
      // Store pending registration info in localStorage (survives email redirect)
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

  // Step 2: Complete sign-in from the email link (called on /verify page)
  const completeSignIn = async (email, link) => {
    try {
      const result = await signInWithEmailLink(auth, email, link)
      const firebaseUser = result.user
      const firstName = localStorage.getItem('pendingFirstName') || ''
      const lastName = localStorage.getItem('pendingLastName') || ''

      // Create or update profile doc
      const ref = doc(db, 'profiles', firebaseUser.uid)
      const snap = await getDoc(ref)
      if (!snap.exists()) {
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
      }

      // Clean up localStorage
      localStorage.removeItem('emailForSignIn')
      localStorage.removeItem('pendingFirstName')
      localStorage.removeItem('pendingLastName')

      await loadProfile(firebaseUser)
      return { error: null }
    } catch (err) {
      return { error: err }
    }
  }

  const signOut = async () => {
    await firebaseSignOut(auth)
    setUser(null)
    setProfile(null)
  }

  const refreshProfile = async () => {
    if (user) await loadProfile(user)
  }

  return (
    <AuthContext.Provider value={{
      user, profile, loading,
      sendLink, completeSignIn,
      signOut, refreshProfile,
      isSignInWithEmailLink,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
