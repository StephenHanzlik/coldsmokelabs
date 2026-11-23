// Buddy Check's mark: two buddies, one with an arm over the other's
// shoulder, in the brand's lime on a graphite tile like WorkingMark's, with
// four-pointed sparkles that twinkle around them. `working` runs the full
// effect (the sparkles in turn, and a glow that breathes) while the check
// runs; at rest the sparkles twinkle only on hover of the button holding it
// (.buddy-mark in index.css). Pure SVG and CSS; it holds still for anyone
// who prefers reduced motion.

import type { CSSProperties } from 'react'

// A four-pointed sparkle of radius 1 around (0, 0), scaled and placed below.
const SPARKLE = 'M0-1C.12-.12.12-.12 1 0 .12.12.12.12 0 1-.12.12-.12.12-1 0-.12-.12-.12-.12 0-1Z'

// Where each sparkle sits on the 24-unit grid, and how large. They reach
// past the tile's corners and edges; the SVG doesn't clip them.
const SPARKLES: { x: number; y: number; r: number }[] = [
  { x: 23.6, y: 0.2, r: 4.4 },
  { x: 0.2, y: 1, r: 3 },
  { x: 25.6, y: 10.4, r: 2.4 },
  { x: -1.4, y: 12.6, r: 2 },
]

export default function BuddyMark({ size = 30, working = false, label }: { size?: number; working?: boolean; label?: string }) {
  return (
    <span
      className={`buddy-mark${working ? ' is-working' : ''}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 24 24" width={size * 0.74} height={size * 0.74}>
        <g className="bm-buddies" fill="currentColor">
          {/* The right buddy first; the left one, its arm draped over the
              right one's shoulder, goes over it with a graphite outline that
              keeps the two apart. The short graphite lines mark each
              buddy's outer arm. */}
          <circle cx="15.7" cy="6.3" r="3.3" />
          <path d="M10.4 22l.4-6.4c.2-2.7 2.1-4.4 4.8-4.4h.8c2.7 0 4.6 1.7 4.8 4.4l.4 6.4z" />
          <g className="bm-front">
            <circle cx="8.3" cy="6.3" r="3.3" />
            <path d="M2.4 22l.4-6.4c.2-2.7 2.1-4.4 4.8-4.4h10.3c2 0 3.5 1 3.5 2.2 0 .9-.8 1.5-1.8 1.3l-3.3-.5c-1.2-.2-2.2.6-2.3 1.8L13.6 22z" />
          </g>
          <path className="bm-arm-line" d="M5.6 16.6V22M18.6 16.6V22" />
        </g>
        <g className="bm-sparkles" fill="currentColor">
          {/* The group places each sparkle; the path inside it twinkles, so
              the animation's transform never replaces the placement. */}
          {SPARKLES.map((s, i) => (
            <g key={i} transform={`translate(${s.x} ${s.y}) scale(${s.r})`}>
              <path className="bm-sparkle" d={SPARKLE} style={{ '--i': i } as CSSProperties} />
            </g>
          ))}
        </g>
      </svg>
    </span>
  )
}
