const functions = require('firebase-functions/v1')
const { initializeApp, getApp } = require('firebase-admin/app')
const { getFirestore, FieldValue } = require('firebase-admin/firestore')
const { computeEventScores, withProgress, fetchLive, normalizeName } = require('./scoring')
const { HEADERS } = require('./espn')
const { authorize, cors } = require('./auth')
const golfData = require('./golfdata')

initializeApp()
const db = getFirestore()

// Shared golf data service (same one SFGL and Fantasy Hackers use). Proxies ESPN's leaderboard JSON unmodified.
const GOLF_DATA_URL = golfData.GOLF_DATA_URL
const ESPN_LEADERBOARD = `${GOLF_DATA_URL}/api/v1/leaderboard`

function handleOptions(res) { res.set(cors).status(204).send('') }

// Wraps an HTTP handler: CORS + OPTIONS + auth + uniform error handling.
// Internal error details are logged, never returned to the caller.
function secured(options, handler) {
  return async (req, res) => {
    res.set(cors)
    if (req.method === 'OPTIONS') return handleOptions(res)
    try {
      const caller = await authorize(req, res, options)
      if (!caller) return
      await handler(req, res, caller)
    } catch (err) {
      console.error(`${req.path} error:`, err)
      res.status(500).json({ success: false, error: 'Internal error' })
    }
  }
}

// ESPN event IDs used for headshot lookups — large-field events. Override by
// setting `headshotEventIds` (array of strings) on settings/tournament.
const DEFAULT_HEADSHOT_EVENT_IDS = [
  '401811938', '401811934', '401811932', '401811930', '401811928',
]

// ── Auto-discover current ESPN event ID ───────────────────────────────────────
async function getCurrentEventId() {
  for (let offset = 0; offset <= 5; offset++) {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
    try {
      const resp = await fetch(`${ESPN_LEADERBOARD}?dates=${dateStr}`, { headers: HEADERS })
      if (!resp.ok) continue
      const data = await resp.json()
      const pga = (data?.events || []).filter(e => e.league?.slug === 'pga' || !e.league)
      if (pga.length > 0) return (pga.find(e => e.status?.type?.state !== 'post') || pga[0]).id
    } catch { continue }
  }
  return null
}

// Prefer the admin-configured event; fall back to auto-discovery.
async function resolveEventId(requested) {
  if (requested) return String(requested)
  const snap = await db.collection('settings').doc('tournament').get()
  const configured = snap.exists ? snap.data().espnEventId : ''
  return configured ? String(configured) : getCurrentEventId()
}

async function fetchCompetitors(eventId) {
  const response = await fetch(`${ESPN_LEADERBOARD}?event=${encodeURIComponent(eventId)}&_=${Date.now()}`, { headers: HEADERS })
  if (!response.ok) throw new Error(`ESPN API error: ${response.status}`)
  const json = await response.json()
  return {
    competitors: json.events?.[0]?.competitions?.[0]?.competitors || [],
    tournamentName: json.events?.[0]?.name || '',
  }
}

// ── The one sync implementation (HTTP + scheduled both call this) ─────────────
// Score math lives in scoring.js and runs on the shared golf-data /live feed (audited against 92 recorded
// tournaments: scripts/audit-scoring.js). A /live failure throws before anything is written.
async function syncScoresForEvent(eventId) {
  const live = await fetchLive(GOLF_DATA_URL, eventId)
  if (live.players.length === 0) return { updated: 0 }

  const { docs: scored, meta } = computeEventScores(live.players)
  const docs = withProgress(scored, live.players)
  const stamp = FieldValue.serverTimestamp()

  // Firestore batches max out at 500 writes
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch()
    docs.slice(i, i + 400).forEach(({ docId, data }) => {
      batch.set(db.collection('golferScores').doc(docId), { ...data, updatedAt: stamp }, { merge: true })
    })
    await batch.commit()
  }
  await db.collection('settings').doc('syncMeta').set({ ...meta, lastSync: stamp, eventId, lastError: FieldValue.delete() }, { merge: true })
  return { updated: docs.length }
}

// ── Headshot helpers (field import) ───────────────────────────────────────────
async function buildHeadshotMap(eventIds) {
  const map = new Map()
  const results = await Promise.allSettled(
    eventIds.map(id =>
      fetch(`${ESPN_LEADERBOARD}?event=${id}`, { headers: HEADERS })
        .then(r => r.ok ? r.json() : null).catch(() => null)
    )
  )
  for (const result of results) {
    if (result.status !== 'fulfilled' || !result.value) continue
    for (const c of result.value?.events?.[0]?.competitions?.[0]?.competitors || []) {
      const name = c.athlete?.displayName
      const espnId = c.athlete?.id
      const headshot = c.athlete?.headshot?.href ||
        (espnId ? `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${espnId}.png&w=96&h=70` : '')
      if (name && espnId && !map.has(normalizeName(name))) map.set(normalizeName(name), { espnId, name, headshot })
    }
  }
  return map
}

function findInHeadshotMap(map, name) {
  const norm = normalizeName(name)
  if (map.has(norm)) return map.get(norm)
  const parts = norm.split(' ')
  const lastName = parts[parts.length - 1]
  const firstInitial = parts[0]?.[0]
  const lastNameMatches = [...map.entries()].filter(([key]) => key.split(' ').pop() === lastName)
  if (lastNameMatches.length === 1) return lastNameMatches[0][1]
  if (lastNameMatches.length > 1 && firstInitial) {
    const match = lastNameMatches.find(([key]) => key.startsWith(firstInitial))
    if (match) return match[1] // [key, value] → value
  }
  return null
}

async function headshotEventIds() {
  const snap = await db.collection('settings').doc('tournament').get()
  const custom = snap.exists ? snap.data().headshotEventIds : null
  return Array.isArray(custom) && custom.length ? custom.map(String) : DEFAULT_HEADSHOT_EVENT_IDS
}

// ── SYNC SCORES (admin) ───────────────────────────────────────────────────────
// invoker:'public' lets the browser reach the function; secured() enforces the sign-in + admin check.
exports.syncScores = functions.runWith({ invoker: 'public' }).https.onRequest(secured({ adminOnly: true }, async (req, res) => {
  const eventId = await resolveEventId(req.query.eventId)
  if (!eventId) return res.json({ success: false, error: 'Could not determine current event ID' })
  const { updated } = await syncScoresForEvent(eventId)
  if (updated === 0) {
    return res.json({ success: true, updated: 0, message: 'No scores yet — tournament may not have started', eventId })
  }
  res.json({ success: true, updated, eventId, timestamp: new Date().toISOString() })
}))

// ── GET FIELD (admin) ─────────────────────────────────────────────────────────
exports.getField = functions.https.onRequest(secured({ adminOnly: true }, async (req, res) => {
  const eventId = await resolveEventId(req.query.eventId)
  if (!eventId) return res.json({ success: false, error: 'Could not find current event' })

  const { competitors, tournamentName } = await fetchCompetitors(eventId)
  const headshotMap = await buildHeadshotMap(await headshotEventIds())

  if (competitors.length > 0) {
    const players = competitors.map(p => {
      const name = p.athlete?.displayName || ''
      const espnId = p.athlete?.id || ''
      const direct = p.athlete?.headshot?.href
      const mapped = !direct ? findInHeadshotMap(headshotMap, name) : null
      const headshot = direct || mapped?.headshot ||
        (espnId ? `https://a.espncdn.com/combiner/i?img=/i/headshots/golf/players/full/${espnId}.png&w=96&h=70` : '')
      return { name, espnId, headshot }
    }).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))
    return res.json({ success: true, source: 'espn', players, tournament: tournamentName, eventId })
  }

  // Fallback: DataGolf
  const dgViaService = await golfData.fetchDatagolfField()
  if (dgViaService) {
    // ESPN has not posted this field yet, so most names have no ESPN headshot: fill the gaps from
    // pgatour.com's own field-page photos (via golf-data), matched by normalized name.
    const photos = await golfData.fetchFieldPhotos(normalizeName)
    const players = dgViaService.map(p => {
      const mapped = findInHeadshotMap(headshotMap, p.name)
      return { name: p.name, espnId: mapped?.espnId || `dg_${p.datagolfId}`, headshot: mapped?.headshot || photos?.get(normalizeName(p.name)) || '' }
    })
    return res.json({ success: true, source: 'datagolf', players, eventId })
  }
  const dgResp = await fetch('https://feeds.datagolf.com/field-updates?tour=pga&file_format=json', { headers: HEADERS })
  if (dgResp.ok) {
    const field = (await dgResp.json())?.field || []
    if (field.length > 0) {
      const players = field.map(p => {
        let name = (p.player_name || '').trim()
        if (name.includes(',')) {
          const [last, first] = name.split(',')
          name = `${first?.trim()} ${last?.trim()}`.trim()
        }
        const mapped = findInHeadshotMap(headshotMap, name)
        return { name, espnId: mapped?.espnId || `dg_${p.dg_id}`, headshot: mapped?.headshot || '' }
      }).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name))
      return res.json({ success: true, source: 'datagolf', players, eventId })
    }
  }
  res.json({ success: false, error: 'No field data available yet. Try again when the field is posted.' })
}))

// ── SCHEDULED SYNC — every minute, Thu–Sun 7:30am–8pm ET, only if enabled ─────
exports.syncScoresScheduled = functions.pubsub
  .schedule('every 1 minutes')
  .timeZone('America/New_York')
  .onRun(async () => {
    // Master switch — fails CLOSED (no ESPN fetch, no writes) unless liveScoring === true.
    const settingsSnap = await db.collection('settings').doc('tournament').get()
    if (!settingsSnap.exists || settingsSnap.data().liveScoring !== true) return null

    // Current time in ET (new Date().getHours() would be UTC)
    const etDate = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }))
    const hour = etDate.getHours()
    const minute = etDate.getMinutes()
    const isTournamentDay = [0, 4, 5, 6].includes(etDate.getDay()) // Sun, Thu–Sat
    const afterStart = hour > 7 || (hour === 7 && minute >= 30)
    if (!isTournamentDay || !afterStart || hour >= 20) return null

    try {
      const eventId = await resolveEventId()
      if (eventId) await syncScoresForEvent(eventId)
    } catch (err) {
      console.error('Scheduled sync error:', err)
      // Surface the failure to admins (Admin → Scores shows it) instead of silently going stale.
      await db.collection('settings').doc('syncMeta').set({
        lastError: { message: String(err?.message || err).slice(0, 300), at: FieldValue.serverTimestamp() },
      }, { merge: true }).catch(e => console.error('Could not record sync error:', e))
    }
    return null
  })

// ── GET SCORECARD (any signed-in user) ────────────────────────────────────────
exports.getScorecard = functions.https.onRequest(secured({}, async (req, res) => {
  const { espnId, eventId } = req.query
  if (!/^\d+$/.test(String(espnId || '')) || !/^\d+$/.test(String(eventId || ''))) {
    return res.status(400).json({ error: 'numeric espnId and eventId required' })
  }
  // Shared golf-data service first (same rounds payload); direct ESPN stays as the fallback.
  const viaService = await golfData.fetchScorecard(eventId, espnId)
  if (viaService) {
    res.set('Cache-Control', 'private, max-age=30')
    return res.json(viaService)
  }
  const url = `https://site.web.api.espn.com/apis/site/v2/sports/golf/pga/leaderboard/${eventId}/competitorsummary/${espnId}?region=us&lang=en`
  const response = await fetch(url, { headers: HEADERS })
  if (!response.ok) throw new Error(`ESPN ${response.status}`)
  const json = await response.json()
  const rounds = (json.rounds || [])
    .filter(r => r.linescores && r.linescores.length > 0)
    .map(r => ({
      number: r.period,
      displayValue: r.displayValue,
      outScore: r.outScore,
      inScore: r.inScore,
      totalStrokes: r.value,
      holes: r.linescores.map((h, i) => ({
        number: i + 1, par: h.par, score: h.value, scoreType: h.scoreType?.name || 'PAR',
      })),
    }))
  res.set('Cache-Control', 'private, max-age=30')
  res.json({ rounds })
}))

// ── RESET TOURNAMENT (admin) — clears tournament data, keeps profiles/players/history ──
exports.resetTournament = functions.https.onRequest(secured({ adminOnly: true }, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'POST required' })

  const commitInChunks = async (docs, apply) => {
    for (let i = 0; i < docs.length; i += 400) {
      const batch = db.batch()
      docs.slice(i, i + 400).forEach(d => apply(batch, d.ref))
      await batch.commit()
    }
  }
  const deleteCollection = async (name) => {
    const snap = await db.collection(name).get()
    await commitInChunks(snap.docs, (b, ref) => b.delete(ref))
  }

  await deleteCollection('golferScores')
  await deleteCollection('entries')

  await db.collection('settings').doc('groups').set({
    groups: [], allowedIds: [], maxPicks: 0, updatedAt: FieldValue.serverTimestamp(),
  })
  await db.collection('settings').doc('syncMeta').set({ lastSync: null, playerCount: 0, eventId: '', source: '' })
  await db.collection('settings').doc('tournament').set({
    isActive: false, isLocked: false, liveScoring: false, espnEventId: '',
  }, { merge: true })

  const profiles = await db.collection('profiles').get()
  await commitInChunks(profiles.docs, (b, ref) => b.update(ref, { hasPaid: false, paymentType: '', paymentMethod: '', paidAt: null, paymentDate: null }))

  res.json({ success: true })
}))

// ── SCRAPE DATAGOLF FIELD (admin) ─────────────────────────────────────────────
exports.scrapeDatagolfField = functions
  .runWith({ timeoutSeconds: 120, memory: '512MB' })
  .https.onRequest(secured({ adminOnly: true }, async (req, res) => {
    const resp = await fetch('https://datagolf.com/fields/pga-tour', {
      headers: { ...HEADERS, Accept: 'text/html,application/xhtml+xml' },
    })
    if (!resp.ok) throw new Error(`DataGolf returned ${resp.status}`)
    const html = await resp.text()

    const titleMatch = html.match(/<title>([^<]+)<\/title>/)
    const tournamentName = titleMatch ? titleMatch[1].split('|')[0].trim() : ''

    const dedupe = (list) => list
      .filter(p => p.name.length > 3)
      .filter((p, i, arr) => arr.findIndex(x => x.name === p.name) === i)
      .sort((a, b) => a.name.localeCompare(b.name))

    // "Last, First" options in the highlight-player dropdown
    let players = dedupe([...html.matchAll(/<option[^>]*>([^<]+),\s*([^<]+)<\/option>/g)]
      .map(m => ({ name: `${m[2].trim()} ${m[1].trim()}`, espnId: '', headshot: '' })))

    // Fallback: table cells
    if (players.length === 0) {
      players = dedupe([...html.matchAll(/<td[^>]*class="[^"]*player[^"]*"[^>]*>([^<]+)<\/td>/gi)]
        .map(m => ({ name: m[1].trim(), espnId: '', headshot: '' }))
        .filter(p => p.name.includes(' ')))
    }

    if (players.length === 0) {
      return res.json({ success: false, error: 'Could not parse field from DataGolf page. Layout may have changed.' })
    }
    res.json({ success: true, players, tournamentName, count: players.length })
  }))

// ── WEEKLY FIRESTORE BACKUP — fails closed until settings/tournament.backupBucket is set ──
// One-time setup (see SETUP.md): create a Cloud Storage bucket, then grant this project's default
// compute service account the "Cloud Datastore Import Export Admin" role and "Storage Admin" on the bucket.
exports.backupFirestore = functions.pubsub
  .schedule('every sunday 03:00')
  .timeZone('America/New_York')
  .onRun(async () => {
    const snap = await db.collection('settings').doc('tournament').get()
    const bucket = snap.exists ? String(snap.data().backupBucket || '').replace(/^gs:\/\//, '').replace(/\/+$/, '') : ''
    if (!bucket) return null
    const { v1 } = require('@google-cloud/firestore')
    const client = new v1.FirestoreAdminClient()
    const project = process.env.GCLOUD_PROJECT || getApp().options.projectId
    try {
      const [op] = await client.exportDocuments({
        name: client.databasePath(project, '(default)'),
        outputUriPrefix: `gs://${bucket}/firestore-backups/${new Date().toISOString().slice(0, 10)}`,
        collectionIds: [],
      })
      console.log('Backup started:', op.name)
    } catch (err) {
      console.error('Backup failed:', err)
    }
    return null
  })
