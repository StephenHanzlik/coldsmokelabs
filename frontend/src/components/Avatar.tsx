import { useState } from 'react'
import { apiUrl } from '../api/client'
import type { Profile } from '../api/types'
import { BAND_TINTS, PROBLEM_COLORS, RADII, sector } from './Rose'

// A profile photo, or, without one, a default avatar drawn as a small
// aspect–elevation rose (the same cells, tints, and problem colors as the
// forecast roses), with a pattern of lit cells and a color picked from the
// user's ID. It's stable for an account, survives a username change, and is
// mirrored east–west so each one reads as a deliberate mark.

// FNV-1a: a small, stable string hash.
function hash(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

const popcount = (n: number) => n.toString(2).replace(/0/g, '').length

// The lit cells: N through S on the east side (5 aspects × 3 bands = 15
// bits), mirrored onto the west. Keyed "aspectIndex:band".
export function roseAvatarPattern(id: string): { color: string; lit: Set<string> } {
  const color = PROBLEM_COLORS[hash(id) % PROBLEM_COLORS.length]
  let bits = hash(id, 0x2b8f6e13) & 0x7fff
  // Keep it from looking empty or solid.
  if (popcount(bits) < 5) bits ^= 0x2d6b
  if (popcount(bits) > 11) bits &= 0x5ad6
  const lit = new Set<string>()
  for (let a = 0; a <= 4; a++) {
    for (let b = 0; b < 3; b++) {
      if (bits & (1 << (a * 3 + b))) {
        lit.add(`${a}:${b}`)
        lit.add(`${(8 - a) % 8}:${b}`)
      }
    }
  }
  return { color, lit }
}

function RoseAvatar({ id }: { id: string }) {
  const { color, lit } = roseAvatarPattern(id)
  return (
    <svg viewBox="-73 -73 146 146" aria-hidden="true" className="avatar-rose">
      {[0, 1, 2].map((b) =>
        Array.from({ length: 8 }, (_, a) => (
          <path
            key={`${a}:${b}`}
            d={sector(RADII[b], RADII[b + 1], a * 45 - 22.5, a * 45 + 22.5)}
            fill={lit.has(`${a}:${b}`) ? color : BAND_TINTS[b]}
            stroke="#1c1f22"
            strokeWidth={0.75}
            vectorEffect="non-scaling-stroke"
          />
        )),
      )}
    </svg>
  )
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
  // Falls back to the rose if the photo fails to load.
  const [failed, setFailed] = useState<string | null>(null)
  const photo = user.avatar_url && failed !== user.avatar_url ? user.avatar_url : null
  return (
    <span className={`avatar ${className ?? ''}`} style={{ width: size, height: size }}>
      {photo ? (
        <img src={apiUrl(photo)} alt="" width={size} height={size} onError={() => setFailed(photo)} />
      ) : (
        <RoseAvatar id={user.id} />
      )}
    </span>
  )
}
