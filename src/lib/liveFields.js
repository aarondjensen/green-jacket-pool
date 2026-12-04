// Client copy of functions/liveFields.js (the manual "Sync" in the Admin panel writes the same
// golferScores docs as the Cloud Functions, so it must pick position/thru the same way). Keep in step.
// Position / thru come from the shared golf-data /live feed; each falls back to the local value.
export function liveFields(live, { isCut, isWD }, fallback, formatTeeTime) {
  const position = isCut ? 'CUT' : (live && live.position && !isWD ? live.position : fallback.position)
  let thru = fallback.thru
  if (isCut) thru = 'CUT'
  else if (live && live.thru) thru = live.thru
  else if (live && live.teeTime) thru = formatTeeTime(live.teeTime)
  return { position, thru }
}

export async function fetchLiveMap(baseUrl, eventId) {
  try {
    const r = await fetch(`${baseUrl}/api/v1/live?event=${eventId}`, { headers: { Accept: 'application/json' } })
    if (!r.ok) return new Map()
    const j = await r.json()
    return new Map((j.players || []).filter(p => p.id).map(p => [String(p.id), p]))
  } catch { return new Map() }
}
