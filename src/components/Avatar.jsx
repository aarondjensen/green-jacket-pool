import { useState } from 'react'

const COLORS = ['#1a5c38', '#2d6a4f', '#1b4332', '#40916c', '#52b788']

const initialsOf = (name) =>
  (name || '').trim().split(/\s+/).filter(Boolean).map(p => p[0]).join('').slice(0, 2).toUpperCase() || '?'

// Golfer headshot with an initials fallback — if the image is missing or fails
// to load the circle never collapses into a blank gap.
export default function Avatar({ name, src, className = 'w-12 h-12', ring = 'border-2 border-masters-green/30', textClass = 'text-xs', style }) {
  const [failed, setFailed] = useState(false)
  const base = `rounded-full flex-shrink-0 ${className} ${ring}`
  if (src && !failed) {
    return <img src={src} alt={name || ''} loading="lazy" onError={() => setFailed(true)}
      className={`${base} object-cover`} style={style} />
  }
  return (
    <div role="img" aria-label={name || 'Player'} style={{ backgroundColor: COLORS[(name?.charCodeAt(0) || 0) % COLORS.length], ...style }}
      className={`${base} flex items-center justify-center font-bold text-white ${textClass}`}>
      {initialsOf(name)}
    </div>
  )
}
