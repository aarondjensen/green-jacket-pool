// Shared golf data service (same one SFGL and Fantasy Hackers use)
export const GOLF_DATA_URL = import.meta.env.VITE_GOLF_DATA_URL || 'https://golf-data-chi.vercel.app'
export const SYNC_URL = 'https://us-central1-green-jacket-pool.cloudfunctions.net/syncScores'

// Known PGA Tour events — only up to The Masters (our tournament)
export const PGA_EVENTS_2026 = [
  { id: '401811941', name: 'The Masters',                    dates: 'Apr 9–12' },
]
