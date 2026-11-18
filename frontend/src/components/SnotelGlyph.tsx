import { flakePath } from '../map/snotelMarkers'

// The SNOTEL flake as SVG, for the map's toggle chip: in the chip's own
// colour, like its other glyphs.

/** The flake alone, in the text colour, for the toggle chip. */
export function SnotelFlake({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <path d={flakePath(11, 11, 9.5)} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  )
}
