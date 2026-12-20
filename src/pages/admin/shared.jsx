// Initials avatar for players without headshots
export const InitialsAvatar = ({ name, size = 'sm' }) => {
  const parts = (name || '').trim().split(' ')
  const initials = parts.length >= 2
    ? `${parts[0][0]}${parts[parts.length-1][0]}`
    : (parts[0]?.[0] || '?')
  const colors = ['#1a5c38','#2d6a4f','#1b4332','#40916c','#52b788']
  const color = colors[(name?.charCodeAt(0) || 0) % colors.length]
  const sz = size === 'sm' ? 'w-10 h-10 text-xs' : 'w-7 h-7 text-xs'
  return (
    <div className={`${sz} rounded-full flex items-center justify-center flex-shrink-0 font-bold text-white uppercase border-2 border-white shadow-sm`}
      style={{ backgroundColor: color }}>
      {initials.toUpperCase()}
    </div>
  )
}
