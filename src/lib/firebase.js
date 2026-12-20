import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  collection, doc, getDoc, getDocs, setDoc,
  updateDoc, deleteDoc, onSnapshot as firestoreOnSnapshot, query, where, orderBy,
  serverTimestamp, writeBatch, addDoc, deleteField
} from 'firebase/firestore'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
// Keep the last-seen data in IndexedDB so the leaderboard still opens on bad course Wi-Fi.
// Falls back to memory-only where IndexedDB is unavailable (private windows, some webviews).
function createDb() {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  } catch {
    return initializeFirestore(app, { localCache: memoryLocalCache() })
  }
}
export const db = createDb()

// Re-export Firestore utilities for use across the app
export {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, serverTimestamp, writeBatch, addDoc, deleteField
}

// Every listener in the app goes through this wrapper so a failed subscription
// (permission denied, network) is never silent: it is logged and broadcast as a
// `gjp:data-error` event, which the Layout turns into a visible banner. Pages may
// still pass their own error callback (e.g. to stop a loading spinner).
export const DATA_ERROR_EVENT = 'gjp:data-error'
export function onSnapshot(ref, onNext, onError) {
  return firestoreOnSnapshot(ref, onNext, (err) => {
    console.error('Firestore listener error:', err)
    window.dispatchEvent(new CustomEvent(DATA_ERROR_EVENT, { detail: err }))
    if (onError) onError(err)
  })
}

// Fresh ID token for authenticated calls to the Cloud Functions
export const getIdToken = () => auth.currentUser?.getIdToken() ?? Promise.resolve(null)
