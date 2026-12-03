// Turns Firebase auth / Firestore errors into sentences a pool member can act on.
const MESSAGES = {
  'auth/invalid-email': "That email address doesn't look right. Check it and try again.",
  'auth/missing-email': 'Please enter your email address.',
  'auth/expired-action-code': 'That sign-in link has expired. Request a new one.',
  'auth/invalid-action-code': 'That sign-in link is invalid or was already used. Request a new one.',
  'auth/user-disabled': 'This account has been disabled. Contact the pool admin.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/network-request-failed': "Can't reach the server. Check your connection and try again.",
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups or use the email link.',
  'auth/account-exists-with-different-credential': 'That email is already registered with a different sign-in method.',
  'auth/unauthorized-domain': 'This site is not authorized for sign-in yet. Contact the pool admin.',
  'permission-denied': "You don't have permission to do that.",
}

export function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  if (!err) return fallback
  return MESSAGES[err.code] || MESSAGES[String(err.code || '').replace('firestore/', '')] || fallback
}
