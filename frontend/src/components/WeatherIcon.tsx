import type { Sky } from '../api/types'

// Weather glyphs for the point forecast, drawn like the app's own icon set
// (Icon.tsx): strokes on a 24-unit grid at 1.75, round caps, inheriting the
// text colour. Snow and mixed are tinted the snow blue the SNOTEL stations
// use, so the snow line reads down a column of bands at a glance.

const CLOUD = 'M7 18h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.2A3.4 3.4 0 0 0 7 18z'
// A cloud raised to leave room for what falls from it.
const HIGH_CLOUD = 'M7 14h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.2A3.4 3.4 0 0 0 7 14z'
const SUN_RAYS = 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4'
const DROPS = 'M8.5 17l-1 3M12.5 17l-1 3M16.5 17l-1 3'
// Six-armed flakes, big enough to tell from a raindrop at 18 px.
const flake = (x: number, y: number, r = 2.6) => {
  const dx = +(r * 0.866).toFixed(2)
  const dy = +(r / 2).toFixed(2)
  return `M${x} ${y - r}v${2 * r}M${x - dx} ${y - dy}l${2 * dx} ${2 * dy}M${x - dx} ${y + dy}l${2 * dx} ${-2 * dy}`
}

const PATHS: Record<Sky, string[]> = {
  clear: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', SUN_RAYS],
  partly: [
    'M9 4.5v1.3M3.8 9.7h1.3M5.3 6l.9.9M12.7 6l-.9.9',
    'M6.3 12.2a3.6 3.6 0 0 1 5.9-3.6',
    'M9 20h8.8a3.4 3.4 0 0 0 .3-6.8 4.7 4.7 0 0 0-9 1A2.9 2.9 0 0 0 9 20z',
  ],
  cloudy: [CLOUD],
  fog: ['M4 9h16M6 13h12M4 17h16'],
  rain: [HIGH_CLOUD, DROPS],
  snow: [HIGH_CLOUD, flake(8, 19), flake(16, 19)],
  mixed: [HIGH_CLOUD, 'M8.5 16.5l-1.2 4', flake(15.5, 19)],
  thunder: [HIGH_CLOUD, 'M12.5 14.5l-2 3.5h3l-2 3.5'],
}

export const SKY_LABELS: Record<Sky, string> = {
  clear: 'Clear',
  partly: 'Partly cloudy',
  cloudy: 'Cloudy',
  fog: 'Fog',
  rain: 'Rain',
  snow: 'Snow',
  mixed: 'Rain and snow',
  thunder: 'Thunderstorms',
}

export default function WeatherIcon({ sky, size = 20 }: { sky: Sky; size?: number }) {
  const snowy = sky === 'snow' || sky === 'mixed'
  return (
    <svg
      className={`wx-icon${snowy ? ' is-snow' : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={SKY_LABELS[sky]}
    >
      <title>{SKY_LABELS[sky]}</title>
      {PATHS[sky].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

/** The small glyphs beside an amount: a flake for snow, a drop for rain. */
export function AmountGlyph({ kind }: { kind: 'snow' | 'rain' }) {
  return (
    <svg
      className={`pf-glyph is-${kind}`}
      width={11}
      height={11}
      viewBox="0 0 24 24"
      fill={kind === 'rain' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={kind === 'snow' ? 2.6 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={kind === 'snow' ? flake(12, 12, 9) : 'M12 3.5c3.6 4.6 6 8 6 10.8a6 6 0 0 1-12 0c0-2.8 2.4-6.2 6-10.8z'} />
    </svg>
  )
}

/** An arrow pointing where the wind blows to, from the direction it blows from. */
export function WindArrow({ fromDeg, size = 14 }: { fromDeg: number; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ transform: `rotate(${(fromDeg + 180) % 360}deg)` }}
    >
      <path d="M12 20V4M6.5 9.5 12 4l5.5 5.5" />
    </svg>
  )
}
