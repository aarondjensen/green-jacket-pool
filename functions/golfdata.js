// Clients for the shared golf-data service (same one SFGL and Fantasy Hackers use).
// Each returns null when the service is unreachable or has nothing usable, so the caller keeps its
// own direct fetch as the fallback. Pure: the fetch is injectable for tests. No firebase imports.

const GOLF_DATA_URL = process.env.GOLF_DATA_URL || 'https://golf-data-chi.vercel.app'
const TIMEOUT_MS = 12000

async function getJson(path, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${GOLF_DATA_URL}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    return r.ok ? await r.json() : null
  } catch { return null }
}

// -> { rounds: [...] } in the shape getScorecard has always returned, or null.
async function fetchScorecard(eventId, athleteId, fetchImpl) {
  const j = await getJson(`/api/v1/scorecard?event=${encodeURIComponent(eventId)}&athlete=${encodeURIComponent(athleteId)}`, fetchImpl)
  return Array.isArray(j?.rounds) ? { rounds: j.rounds } : null
}

// -> [{ name, datagolfId }] sorted by name, or null. Names are already "First Last".
async function fetchDatagolfField(fetchImpl) {
  const j = await getJson('/api/v1/datagolf-field', fetchImpl)
  return Array.isArray(j?.players) && j.players.length ? j.players : null
}

// pgatour.com's own headshots for the current/next PGA Tour field, keyed by the caller's name normalizer.
// -> Map(normalizedName -> https URL), or null. Used to fill gaps when ESPN has no field posted yet.
async function fetchFieldPhotos(normalize, fetchImpl) {
  const j = await getJson('/api/v1/field-details', fetchImpl)
  if (!j?.photos || typeof j.photos !== 'object') return null
  const map = new Map()
  for (const [name, url] of Object.entries(j.photos)) {
    if (typeof url === 'string' && url.startsWith('https://')) map.set(normalize(name), url)
  }
  return map.size ? map : null
}

// Headshot for a golfer we only know by ESPN id: golf-data redirects to the image, so only golf-data knows the host.
const headshotFor = espnId => (espnId ? `${GOLF_DATA_URL}/api/v1/headshot?id=${encodeURIComponent(espnId)}` : '')

module.exports = { headshotFor, GOLF_DATA_URL, fetchScorecard, fetchDatagolfField, fetchFieldPhotos }
