/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth'
import { auth, db, doc, setDoc, updateDoc, deleteField, serverTimestamp, onSnapshot } from '../lib/firebase'

const AuthContext = createContext({})

const actionCodeSettings = {
  url: `${window.location.origin}/verify`,
  handleCodeInApp: true,
}
// Note: add your domain to Firebase Console → Authentication → Settings →
// Authorized domains AND make sure the /verify path is reachable.

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  // `profile` is null when the signed-in user has no profile doc yet (→ join step).
  const [profile, setProfile] = useState(null)
  // `loading` stays true until we know BOTH who the user is and whether they have
  // a profile — otherwise returning users briefly see the "name" form.
  const [loading, setLoading] = useState(true)
  // True when the profile listener failed — we must not mistake that for "no profile".
  const [profileError, setProfileError] = useState(false)

  const migratedEmail = useRef(false)

  useEffect(() => {
    let profileUnsub = null
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (profileUnsub) { profileUnsub(); profileUnsub = null }
      setUser(firebaseUser)
      setProfileError(false)
      if (!firebaseUser) {
        setProfile(null)
        setLoading(false)
        return
      }
      setLoading(true)
      // Real-time listener — updates instantly when an admin changes payment status etc.
      profileUnsub = onSnapshot(
        doc(db, 'profiles', firebaseUser.uid),
        snap => {
          setProfile(snap.exists() ? { id: snap.id, ...snap.data() } : null)
          setProfileError(false)
          // Legacy profiles stored the email on the member-readable profile doc.
          // Move it to the private contacts/{uid} doc, once per session.
          const legacyEmail = snap.exists() && snap.data().email
          if (legacyEmail && !migratedEmail.current) {
            migratedEmail.current = true
            setDoc(doc(db, 'contacts', firebaseUser.uid), { email: legacyEmail, updatedAt: serverTimestamp() })
              .then(() => updateDoc(doc(db, 'profiles', firebaseUser.uid), { email: deleteField() }))
              .catch(err => { migratedEmail.current = false; console.error('Email migration failed', err) })
          }
          setLoading(false)
        },
        () => { setProfileError(true); setLoading(false) },
      )
    })
    return () => { unsub(); if (profileUnsub) profileUnsub() }
  }, [])

  // ── Email magic link ──────────────────────────────────────────────────────
  // firstName/lastName are remembered on this device so the join step can prefill.
  const sendLink = async ({ email, firstName, lastName }) => {
    try {
      if (firstName) {
        localStorage.setItem('pendingFirstName', firstName)
        localStorage.setItem('pendingLastName', lastName || '')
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
      await signInWithEmailLink(auth, email, link)
      localStorage.removeItem('emailForSignIn')
      return { error: null }
    } catch (err) {
      return { error: err }
    }
  }

  // ── Google sign-in ────────────────────────────────────────────────────────
  // Popups are unreliable in installed (home-screen) PWAs, so fall back to a redirect.
  const signInWithGoogle = async () => {
    const provider = new GoogleAuthProvider()
    try {
      await signInWithPopup(auth, provider)
      return { error: null }
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return { error: null }
      if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
        try { await signInWithRedirect(auth, provider); return { error: null } } catch (e) { return { error: e } }
      }
      return { error: err }
    }
  }

  // ── Profile creation (the "join the pool" step) ───────────────────────────
  // Firestore rules verify the invite code (settings/signup) on create.
  const createProfile = async ({ firstName, lastName, inviteCode }) => {
    if (!user) return { error: new Error('Not signed in') }
    try {
      await setDoc(doc(db, 'profiles', user.uid), {
        uid: user.uid,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        isAdmin: false,
        hasPaid: false,
        paidAt: null,
        inviteCode: (inviteCode || '').trim(),
        createdAt: serverTimestamp(),
      })
      // Private contact record (profiles are visible to every member)
      await setDoc(doc(db, 'contacts', user.uid), { email: user.email, updatedAt: serverTimestamp() })
        .catch(err => console.error('Could not save contact email', err))
      localStorage.removeItem('pendingFirstName')
      localStorage.removeItem('pendingLastName')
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

  return (
    <AuthContext.Provider value={{
      user, profile, loading, profileError,
      sendLink, completeSignIn, signInWithGoogle, createProfile,
      signOut, isSignInWithEmailLink,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
