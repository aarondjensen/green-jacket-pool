// ─── auth.js ──────────────────────────────────────────────────────────────────
// Bearer-token auth for the HTTP functions. Clients send a Firebase ID token:
//   Authorization: Bearer <await auth.currentUser.getIdToken()>

const { getAuth } = require('firebase-admin/auth')
const { getFirestore } = require('firebase-admin/firestore')

const cors = {
  'Access-Control-Allow-Origin': '*', // safe: auth is a bearer token, never cookies
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

// Returns the decoded token if the caller is signed in (and an admin if
// `adminOnly`). Otherwise sends 401/403 and returns null.
async function authorize(req, res, { adminOnly = false } = {}) {
  const header = req.get('Authorization') || ''
  const match = header.match(/^Bearer (.+)$/i)
  if (!match) { res.status(401).json({ success: false, error: 'Sign-in required' }); return null }
  let decoded
  try {
    decoded = await getAuth().verifyIdToken(match[1], true) // true: reject revoked tokens
  } catch {
    res.status(401).json({ success: false, error: 'Invalid or expired token' })
    return null
  }
  if (adminOnly) {
    const snap = await getFirestore().collection('profiles').doc(decoded.uid).get()
    if (!snap.exists || snap.data().isAdmin !== true) {
      res.status(403).json({ success: false, error: 'Admin access required' })
      return null
    }
  }
  return decoded
}

module.exports = { authorize, cors }
