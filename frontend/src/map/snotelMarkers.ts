import type { Map as MapLibreMap } from 'maplibre-gl'

// The SNOTEL station marker on the Conditions map: an 18 px snow-blue dot
// with a 2 px white ring and a white snowflake inside. It's drawn on a
// canvas at twice its size and added to the map as an image; the key and
// the toggle chip draw the same flake as SVG (SnotelGlyph.tsx), from the
// same path.

export const SNOW_BLUE = '#24507a'
const RATIO = 2

/**
 * A six-armed snowflake centred at (cx, cy) with arms of length r, as an SVG
 * path: straight arms with a small V near each tip, so it reads as a flake
 * at 10 px and not as an asterisk. Canvas draws it through Path2D.
 */
export function flakePath(cx: number, cy: number, r: number): string {
  const n = (v: number) => +v.toFixed(2)
  let d = ''
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2
    const [dx, dy] = [Math.cos(a), Math.sin(a)]
    d += `M${n(cx)} ${n(cy)}L${n(cx + dx * r)} ${n(cy + dy * r)}`
    // The V, branching back from 60% of the way out.
    const bx = cx + dx * r * 0.6
    const by = cy + dy * r * 0.6
    for (const side of [-1, 1]) {
      const b = a + side * (Math.PI / 4)
      d += `M${n(bx)} ${n(by)}L${n(bx + Math.cos(b) * r * 0.32)} ${n(by + Math.sin(b) * r * 0.32)}`
    }
  }
  return d
}

/** The marker image: 22 px across, the ring included. */
function markerImage(): ImageData {
  const size = 22
  const c = size / 2
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * RATIO
  const ctx = canvas.getContext('2d')!
  ctx.scale(RATIO, RATIO)
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(c, c, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = SNOW_BLUE
  ctx.beginPath()
  ctx.arc(c, c, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.3
  ctx.lineCap = 'round'
  ctx.stroke(new Path2D(flakePath(c, c, 5.6)))
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export const SNOTEL_MARKER_IMAGE = 'cx-snotel-marker'
/** How far right of the marker its label starts, in ems of the label's text. */
export const SNOTEL_LABEL_OFFSET_EM = 1.15

/** Adds the marker image, once per map. */
export function addSnotelImage(map: MapLibreMap) {
  if (!map.hasImage(SNOTEL_MARKER_IMAGE)) map.addImage(SNOTEL_MARKER_IMAGE, markerImage(), { pixelRatio: RATIO })
}
