// Position from the shared golf-data /live feed (ESPN's own position object has displayName, not displayValue,
// so the old local read always produced "-"). thru deliberately stays on the local rule: this UI treats a
// numeric thru (even "18") as on-course and "F" as finished-the-previous-round, which /live's own thru does not.
// Server counterpart: functions/scoring.js.
export function livePosition(live, { isCut, isWD }, fallback) {
  return isCut ? 'CUT' : (live && live.position && !isWD ? live.position : fallback)
}

export async function fetchLiveMap(baseUrl, eventId) {
  try {
    const r = await fetch(`${baseUrl}/api/v1/live?event=${eventId}`, { headers: { Accept: 'application/json' } })
    if (!r.ok) return new Map()
    const j = await r.json()
    return new Map((j.players || []).filter(p => p.id).map(p => [String(p.id), p]))
  } catch { return new Map() }
}
