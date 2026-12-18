// The edition ("year") shown in headers. After the April tournament the app is
// really waiting for NEXT year's pool, so from May onward we roll forward.
// An admin can pin it with settings/tournament.editionYear.
export function editionYear(settings, now = new Date()) {
  const pinned = parseInt(settings?.editionYear, 10)
  if (pinned) return pinned
  return now.getMonth() >= 4 ? now.getFullYear() + 1 : now.getFullYear()
}
