# Augusta Fantasy Golf — Firebase Setup Guide

---

## 1. CREATE FIREBASE PROJECT (5 min)

1. Go to console.firebase.google.com → Add Project
2. Name it "masters-fantasy" → Continue (disable Google Analytics if you want)
3. Your project is created!

---

## 2. ENABLE SERVICES

### Firestore Database
1. Build → Firestore Database → Create database
2. Choose "Start in production mode"
3. Pick a region (us-central1 recommended)

### Authentication (Magic Link / Passwordless)
1. Build → Authentication → Get started
2. Sign-in method → Email/Password → Enable it
3. ALSO enable "Email link (passwordless sign-in)"
4. Save

### Authorized Domains (critical!)
1. Authentication → Settings → Authorized domains
2. Add your Vercel domain: yourdomain.com (or yourapp.vercel.app)
3. localhost is already there for dev

---

## 3. FIRESTORE SECURITY RULES

1. Firestore → Rules tab
2. Replace all content with contents of firestore.rules
3. Publish

---

## 4. GET YOUR CONFIG KEYS

1. Project Overview → gear icon → Project settings
2. Scroll to "Your apps" → Web → Add app (or use existing)
3. Copy the firebaseConfig object values into your .env.local:

```
VITE_FIREBASE_API_KEY=AIza...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abc123
```

---

## 5. LOCAL DEVELOPMENT

```bash
npm install
cp .env.example .env.local
# Fill in your Firebase config values
npm run dev
```

Visit http://localhost:5173

---

## 6. INITIALIZE GOLFER SCORES

1. Run the app, sign in as admin
2. Go to Admin → Sync tab
3. Click "Seed Golfer Scores" — creates Firestore docs for all golfers
4. Do this once before the tournament

---

## 7. SET UP ADMINS

After you create your account via the app:
1. Firebase Console → Firestore → profiles collection
2. Find your document (the ID is your Firebase UID)
3. Edit → add field: isAdmin (boolean) = true
4. Repeat for your co-admin

To find UIDs: Authentication → Users → copy the UID column

---

## 8. DEPLOY TO VERCEL

### Option A: GitHub + Vercel (Recommended)
1. Push this folder to a GitHub repo
2. vercel.com → New Project → Import
3. Framework: Vite
4. Add all 6 VITE_FIREBASE_* environment variables
5. Deploy

### Connect Custom Domain
Vercel → Project → Settings → Domains → Add your domain

### Important: Add domain to Firebase Auth
Firebase Console → Authentication → Settings → Authorized domains → Add your domain

---

## 9. HOW AUTH WORKS (Magic Link)

- User enters email → Firebase sends a sign-in link to their inbox
- User taps the link → App verifies automatically → Logged in
- Session persists (stored in browser) — no repeated logins
- First-time users: name is captured before sending the link, stored in localStorage, then written to Firestore profile when the link is clicked

---

## 10. LIVE SCORE SYNC (Optional)

For auto-fetching from SportRadar API, a Firebase Cloud Function is needed.
Until set up, use Admin → Scores tab for manual entry (updates push live instantly).

### Cloud Function Setup
```bash
npm install -g firebase-tools
firebase login
firebase init functions  # choose JavaScript
cd functions && npm install node-fetch
firebase deploy --only functions
firebase functions:config:set sportradar.key="YOUR_KEY"
```

The Cloud Function endpoint will be:
https://us-central1-YOUR_PROJECT_ID.cloudfunctions.net/syncScores

---

## 11. ADMIN WORKFLOW

Before tournament:
- Share the URL, entrants register + pick teams
- Admin → Payments: mark who has paid
- Admin → Rosters: edit any lineup

Tournament kickoff:
- Admin → Settings → Lock Rosters ON, Tournament Active ON

During tournament:
- Admin → Sync: hit "Sync Now" or enable auto-sync (with Cloud Function)
- OR Admin → Scores: manually update scores (push live instantly)

---

## 12. WEEKLY BACKUPS (recommended)

`backupFirestore` exports the whole database every Sunday at 3am ET. It does nothing until you set it up:

1. Google Cloud Console → Cloud Storage → create a bucket (e.g. `green-jacket-pool-backups`, any region, Standard).
2. IAM → give the **App Engine default service account** (`green-jacket-pool@appspot.gserviceaccount.com`, which 1st-gen functions run as) the roles
   **Cloud Datastore Import Export Admin** and, on the bucket, **Storage Admin**.
3. Firestore → `settings/tournament` → add a string field `backupBucket` = the bucket name.
4. `npx firebase-tools deploy --only functions`. To test, Cloud Scheduler → `firebase-schedule-backupFirestore-us-central1` → Force run.

Restore with `gcloud firestore import gs://<bucket>/firestore-backups/<date>`.

## SCORING RULES
- Pick 1 golfer from each of 7 groups
- Score = best 6 of 7 relative to par
- Lower score wins
- Top 10% of entries win (configurable in Settings)

---

## COST
- Firebase Spark (free): Firestore 1GB, Auth unlimited, Hosting 10GB/mo
- Vercel: Free with custom domain
- Total: $0 for 75 users / 100 lineups


---

## Security notes (read before going live)

- **Rotate any service-account key that was ever committed.** Google Cloud Console →
  IAM & Admin → Service Accounts → Keys → delete the old key. Removing a file from the
  latest commit does not remove it from git history.
- Deploy `firestore.rules` (`firebase deploy --only firestore:rules`). Roster locking,
  entry limits and payment-field protection live there.
- The invite code is stored in `settings/signup` (set it in Admin → Setup) and is checked
  by the rules when a new member creates their profile.
- Cloud Functions require a Firebase ID token — see README.md.
