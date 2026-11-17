import { SNOW_BLUE, flakePath } from '../map/snotelMarkers'

// The SNOTEL marker as SVG, for the places that name the layer: the key
// under the map's toggles shows the marker itself (a snow-blue dot with a
// white flake), and the toggle chip shows just the flake, in the chip's own
// colour, like its other glyphs.

/** The map marker, at key size. */
export function SnotelMark({ size = 14 }: { size?: number }) {
  return (
    <svg className="snotel-mark" width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="11" fill="#fff" />
      <circle cx="11" cy="11" r="9" fill={SNOW_BLUE} />
      <path d={flakePath(11, 11, 5.6)} stroke="#fff" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** The flake alone, in the text colour, for the toggle chip. */
export function SnotelFlake({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <path d={flakePath(11, 11, 9.5)} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  )
}
