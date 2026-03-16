import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc,
  updateDoc, deleteDoc, onSnapshot, query, where, orderBy,
  serverTimestamp, writeBatch, addDoc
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
export const db = getFirestore(app)

// Re-export Firestore utilities for use across the app
export {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, serverTimestamp, writeBatch, addDoc
}

// ─── GOLFER GROUPS ───────────────────────────────────────────────────────────
// Replace these with your actual 2025 Masters field before the tournament!
export const GOLFER_GROUPS = [
  {
    id: 1,
    name: "Group 1 — The Elite",
    golfers: [
      { id: 'g1', name: "Scottie Scheffler" },
      { id: 'g2', name: "Rory McIlroy" },
      { id: 'g3', name: "Xander Schauffele" },
      { id: 'g4', name: "Collin Morikawa" },
      { id: 'g5', name: "Ludvig Åberg" },
    ]
  },
  {
    id: 2,
    name: "Group 2 — Contenders",
    golfers: [
      { id: 'g6', name: "Brooks Koepka" },
      { id: 'g7', name: "Viktor Hovland" },
      { id: 'g8', name: "Tommy Fleetwood" },
      { id: 'g9', name: "Shane Lowry" },
      { id: 'g10', name: "Joaquín Niemann" },
    ]
  },
  {
    id: 3,
    name: "Group 3 — Dark Horses",
    golfers: [
      { id: 'g11', name: "Jon Rahm" },
      { id: 'g12', name: "Patrick Cantlay" },
      { id: 'g13', name: "Tony Finau" },
      { id: 'g14', name: "Hideki Matsuyama" },
      { id: 'g15', name: "Max Homa" },
      { id: 'g16', name: "Will Zalatoris" },
    ]
  },
  {
    id: 4,
    name: "Group 4 — Veterans",
    golfers: [
      { id: 'g17', name: "Dustin Johnson" },
      { id: 'g18', name: "Jordan Spieth" },
      { id: 'g19', name: "Justin Thomas" },
      { id: 'g20', name: "Adam Scott" },
      { id: 'g21', name: "Phil Mickelson" },
      { id: 'g22', name: "Tiger Woods" },
    ]
  },
  {
    id: 5,
    name: "Group 5 — Rising Stars",
    golfers: [
      { id: 'g23', name: "Nick Dunlap" },
      { id: 'g24', name: "Akshay Bhatia" },
      { id: 'g25', name: "Tom Kim" },
      { id: 'g26', name: "Jake Knapp" },
      { id: 'g27', name: "Austin Eckroat" },
    ]
  },
  {
    id: 6,
    name: "Group 6 — International Field",
    golfers: [
      { id: 'g28', name: "Min Woo Lee" },
      { id: 'g29', name: "Sepp Straka" },
      { id: 'g30', name: "Matthieu Pavon" },
      { id: 'g31', name: "Adrian Meronk" },
      { id: 'g32', name: "Byeong Hun An" },
      { id: 'g33', name: "Thriston Lawrence" },
    ]
  },
  {
    id: 7,
    name: "Group 7 — Wild Cards",
    golfers: [
      { id: 'g34', name: "Fred Couples" },
      { id: 'g35', name: "Larry Mize" },
      { id: 'g36', name: "José María Olazábal" },
      { id: 'g37', name: "Vijay Singh" },
      { id: 'g38', name: "Ben Crenshaw" },
      { id: 'g39', name: "Sandy Lyle" },
      { id: 'g40', name: "Mike Weir" },
    ]
  }
]

export const ALL_GOLFERS = GOLFER_GROUPS.flatMap(g => g.golfers)
export const GOLFER_MAP = Object.fromEntries(ALL_GOLFERS.map(g => [g.id, g.name]))

// Admin UIDs — set these after you create admin accounts
// Find UIDs in Firebase Console → Authentication → Users
export const ADMIN_UIDS = [
  // 'uid_of_admin_1',
  // 'uid_of_admin_2',
]

// ─── SCORE HELPERS ───────────────────────────────────────────────────────────
export const scoreDisplay = (score) => {
  if (score === null || score === undefined || score === 0) return 'E'
  return score > 0 ? `+${score}` : `${score}`
}

export const scoreColor = (score) => {
  if (!score) return 'text-gray-600'
  if (score < 0) return 'text-red-600'
  if (score > 0) return 'text-blue-700'
  return 'text-gray-600'
}

export const computeEntryScore = (golferIds, golferScores) => {
  if (!golferIds || golferIds.length === 0) return 0
  const scores = golferIds.map(id => golferScores[id]?.totalScore ?? 0).sort((a, b) => a - b)
  return scores.slice(0, 6).reduce((sum, s) => sum + s, 0)
}

// ─── FIRESTORE SEED ──────────────────────────────────────────────────────────
// Call this once from the admin panel to initialize golfer score docs
export const seedGolferScores = async () => {
  const batch = writeBatch(db)
  for (const group of GOLFER_GROUPS) {
    for (const golfer of group.golfers) {
      const ref = doc(db, 'golferScores', golfer.id)
      batch.set(ref, {
        golferId: golfer.id,
        golferName: golfer.name,
        totalScore: 0,
        position: '',
        thru: '',
        round1: null,
        round2: null,
        round3: null,
        round4: null,
        isCut: false,
        isWD: false,
        updatedAt: serverTimestamp(),
      }, { merge: true })
    }
  }
  await batch.commit()
}
