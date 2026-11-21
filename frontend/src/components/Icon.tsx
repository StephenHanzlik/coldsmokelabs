// One small stroked icon set, 24-unit grid, drawn at 1.75 stroke.

export type IconName =
  | 'check'
  | 'plus'
  | 'arrow-right'
  | 'arrow-left'
  | 'x'
  | 'chevron-down'
  | 'search'
  | 'link'
  | 'pin'
  | 'mark'
  | 'route'
  | 'external'
  | 'mail'
  | 'more'
  | 'phase-plan'
  | 'phase-tour'
  | 'phase-reflect'

// The mark and the dots draw heavier than the rest.
const strokeWidth = (name: IconName) => (name === 'mark' ? 2 : name === 'more' ? 3 : 1.75)

const PATHS: Record<IconName, string> = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  'arrow-left': 'M19 12H5M11 6l-6 6 6 6',
  x: 'M6 6l12 12M18 6L6 18',
  'chevron-down': 'M6 9l6 6 6-6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  pin: 'M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  mark: 'M1.5 20.5L9 7.5l4 6 3-4 6.5 11z',
  route: 'M4 19.5l5.5-7 4 3 6.5-9',
  external: 'M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4',
  mail: 'M3.5 6.5h17v11h-17zM3.5 6.5l8.5 6.5 8.5-6.5',
  // Three dots, drawn as round caps on zero-length strokes (wider, below).
  more: 'M5.5 12h0M12 12h0M18.5 12h0',
  // The three trip phases: a folded map, a slope with a skin track, and a field notebook.
  'phase-plan': 'M9 4.5L3.5 6.5v13l5.5-2 6 2 5.5-2v-13l-5.5 2-6-2zM9 4.5v13M15 6.5v13',
  'phase-tour': 'M2.5 17.5L9.5 4.5l3.6 6.4 2.4-3.4 6 10zM6.5 16l3-1.6-1.4-1.4 2.6-1.4',
  'phase-reflect': 'M6.5 3.5h11v17h-11zM4.5 7.5h4M4.5 12h4M4.5 16.5h4M11 8.5h4M11 12h4',
}

export default function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth(name)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/** The same icon as a DOM element, for content built outside React (map popups). */
export function iconElement(name: IconName, size = 16): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  for (const [k, v] of Object.entries({
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': strokeWidth(name),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  })) {
    svg.setAttribute(k, String(v))
  }
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}
