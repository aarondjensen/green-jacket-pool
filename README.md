# The Green Jacket Pool

A mobile-first web app for running a Masters pick'em pool: members pick golfers from
seven groups, and a live leaderboard ranks teams by the combined score of their best N
golfers (with a configurable penalty for missed cuts / withdrawals).

**Stack:** React 19 + Vite + Tailwind · Firebase Auth (Google + email link) ·
Firestore (realtime) · Cloud Functions (ESPN score sync) · deployed on Vercel/Firebase Hosting.

## Getting started

```bash
cp .env.example .env        # fill in your Firebase web config
npm install
npm --prefix functions install
npm run dev
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Production build into `dist/` |
| `npm run lint` | ESLint (app + Cloud Functions) |
| `npm test` | Unit tests for scoring/ranking/payout logic (`src/lib/golfUtils.js`) |
| `npm run test:functions` | Function tests: audited scoring (92 recorded tournaments), WD/DQ round rules, auth helpers |
| `npm run test:rules` | Firestore rules against the emulator (needs Java; first run downloads it) |
| `npm run check` | Lint + all tests + build (what CI runs) |

First-time Firebase setup is in [SETUP.md](SETUP.md).

## How it fits together

- `src/lib/golfUtils.js` — **single source of truth** for name matching, MC/WD penalty
  scoring, team scoring, ranking, and payouts. Every page uses it; change scoring here.
- `functions/scoring.js` — the one score engine: golf-data `/live` feed → `golferScores`,
  audited against 92 recorded tournaments (`npm run test:functions`). The Admin **Sync Now**
  button and the scheduled sync (`syncScoresScheduled`, every minute Thu–Sun, only when
  **Score Sync** is switched on in Admin → Setup) both run it. WD/DQ rule (league): a golfer
  who withdraws or is disqualified is treated like a missed cut for every round not completed
  in full; completed rounds keep their real score.
- `firestore.rules` — enforces roster locking, two-entries-per-user, payment/admin
  field protection and the invite code on the server, not just in the UI.
- `src/lib/firebase.js` — Firestore re-exports. `onSnapshot` here is wrapped so any
  listener failure surfaces as a banner instead of a silent blank screen.

## Deploying

```bash
firebase deploy --only firestore:rules
firebase deploy --only functions
```

**Deploy the rules and functions together with the web app** — the app now expects
`settings/signup` (invite code) and authenticated Cloud Function calls.

### Cloud Functions are authenticated

`syncScores`, `getField`, `scrapeDatagolfField` and `resetTournament` require an
**admin** Firebase ID token; `getScorecard` requires any signed-in user:

```bash
curl -H "Authorization: Bearer $ID_TOKEN" "https://us-central1-<project>.cloudfunctions.net/syncScores"
```

### Admin scripts (`functions/*.js`)

The one-off import/merge scripts use Application Default Credentials. **Never commit a
service-account key.** Use `gcloud auth application-default login` or point
`GOOGLE_APPLICATION_CREDENTIALS` at a key stored outside the repo.

## Season rollover checklist

1. Admin → Setup: **Archive to History**, then **Reset for New Tournament**.
2. Set the ESPN event ID, edition year (or leave blank to auto-roll in May), entry fee,
   payout splits, lock time, and payment instructions.
3. Change the invite code.
4. Build the groups (Admin → Groups), then open registration.
5. Turn on **Lock Rosters** (or **Go Live**) when picks close, and **Score Sync** when play begins.
