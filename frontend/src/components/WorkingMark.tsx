// A small "working" mark for long jobs (the avalanche path check): the
// brand's lime mountain on a graphite tile, turning and twisting into a
// snowflake and back. Pure SVG and CSS
// (.working-mark in index.css); it holds still on the mountain for anyone
// who prefers reduced motion.

// The same mountain as the top bar's mark (Icon's 'mark').
const MOUNTAIN = 'M1.5 20.5L9 7.5l4 6 3-4 6.5 11z'

// A six-armed flake around (12, 12): each arm a spoke with a small V.
const ARMS = [0, 60, 120, 180, 240, 300]

export default function WorkingMark({ size = 30, label }: { size?: number; label?: string }) {
  return (
    <span className="working-mark" style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg viewBox="0 0 24 24" width={size * 0.72} height={size * 0.72}>
        <g className="wm-mountain">
          {/* The mark's shape runs from y 7.5 to 20.5; lifted 2 so it centres on the tile. */}
          <path d={MOUNTAIN} transform="translate(0 -2)" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </g>
        <g className="wm-flake" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          {ARMS.map((a) => (
            <g key={a} transform={`rotate(${a} 12 12)`}>
              <path d="M12 12V3" />
              <path d="M9.6 5.4L12 7.6l2.4-2.2" />
            </g>
          ))}
        </g>
      </svg>
    </span>
  )
}
