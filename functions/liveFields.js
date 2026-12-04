// Position / thru for a golferScores doc, taken from the shared golf-data /live feed
// (https://golf-data-chi.vercel.app/api/v1/live). Scoring math (rd1-rd4, totals, cut penalties) is NOT
// done here: it stays on the raw ESPN leaderboard in index.js. Every field falls back to the value the
// local rules already computed, so a missing /live (or a player it lacks) changes nothing.
// A copy of this logic lives in src/pages/AdminPanel.jsx (client manual sync): keep the two in step.

// live: one player from /live, or undefined. fallback: { position, thru } from the local rules.
function liveFields(live, { isCut, isWD }, fallback, formatTeeTime) {
  const position = isCut ? 'CUT' : (live && live.position && !isWD ? live.position : fallback.position)
  let thru = fallback.thru
  if (isCut) thru = 'CUT'
  else if (live && live.thru) thru = live.thru                       // 'F' or a hole number
  else if (live && live.teeTime) thru = formatTeeTime(live.teeTime)  // not started: next tee time
  return { position, thru }
}

// Map of ESPN athlete id -> /live player. Empty when the service is unreachable.
async function fetchLiveMap(baseUrl, eventId, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${baseUrl}/api/v1/live?event=${eventId}`, { headers: { Accept: 'application/json' } })
    if (!r.ok) return new Map()
    const j = await r.json()
    return new Map((j.players || []).filter(p => p.id).map(p => [String(p.id), p]))
  } catch { return new Map() }
}

module.exports = { liveFields, fetchLiveMap }
