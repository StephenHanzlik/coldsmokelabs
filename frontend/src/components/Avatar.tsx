import { useState } from 'react'
import { apiUrl } from '../api/client'
import type { Profile } from '../api/types'
import { PROBLEM_COLORS } from './Rose'

// A profile photo, or, without one, a monogram: the username's first letter
// in graphite on one of the forecast roses' problem colors. The color comes
// from the account ID, so it stays put when the username changes.

// FNV-1a: a small, stable string hash.
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

export function monogram(user: Pick<Profile, 'id' | 'username'>): { letter: string; color: string } {
  const letter = (user.username.match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase()
  return { letter, color: PROBLEM_COLORS[hash(user.id) % PROBLEM_COLORS.length] }
}

export default function Avatar({
  user,
  size = 32,
  className,
}: {
  user: Pick<Profile, 'id' | 'username' | 'avatar_url'>
  size?: number
  className?: string
}) {
  // Falls back to the monogram if the photo fails to load.
  const [failed, setFailed] = useState<string | null>(null)
  const photo = user.avatar_url && failed !== user.avatar_url ? user.avatar_url : null
  if (photo) {
    return (
      <span className={`avatar ${className ?? ''}`} style={{ width: size, height: size }}>
        <img src={apiUrl(photo)} alt="" width={size} height={size} onError={() => setFailed(photo)} />
      </span>
    )
  }
  const { letter, color } = monogram(user)
  return (
    <span
      className={`avatar avatar-monogram ${className ?? ''}`}
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.46) }}
      aria-hidden="true"
    >
      {letter}
    </span>
  )
}
