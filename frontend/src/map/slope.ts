// Slope-angle shading, computed in the browser from public elevation tiles.
//
// MapLibre can draw hillshade and colour-by-elevation from a DEM, but not
// colour-by-slope, so this registers a `slope://{z}/{x}/{y}` tile protocol
// that does it: fetch the AWS Terrain Tiles (Terrarium-encoded elevation, free
// and keyless, 10 m USGS data across the US from z12 up), compute each
// pixel's slope, and paint it in the bands an avalanche slope-angle map uses.
//
// Each 256px display tile is drawn as a 512px image from the four DEM tiles
// one zoom deeper, so it stays crisp on high-density screens. The DEM stops
// at z13 (about 15 m a pixel in the Lower 48, near the 10 m source data):
// deeper tiles are upsampled from that data, and their stair-stepped
// elevations read as false steep bands. Closer in, the z12 slope tiles are
// simply enlarged.

/** Slope bands, low to high: a band covers [min, next band's min). */
export const SLOPE_BANDS = [
  { min: 27, label: '27–29°', color: '#f4ea2a' },
  { min: 30, label: '30–31°', color: '#f6b83c' },
  { min: 32, label: '32–34°', color: '#f08326' },
  { min: 35, label: '35–45°', color: '#e5302a' },
  { min: 46, label: '46–50°', color: '#8d3ad6' },
  { min: 51, label: '51–59°', color: '#1d3fe0' },
  { min: 60, label: '60°+', color: '#151515' },
] as const

/** Below this display zoom the DEM is too coarse to measure ski-slope angles honestly. */
export const SLOPE_MIN_ZOOM = 11
/** Display tiles past this zoom are enlarged from it; it reads DEM z13. */
export const SLOPE_MAX_ZOOM = 12

export const SLOPE_PROTOCOL = 'slope'
/** The credit the elevation tiles ask for, on every source drawn from them
 *  (hillshade, contours, slope shading, and 3D). MapLibre shows it once while
 *  any of those is on the map. */
export const TERRAIN_ATTRIBUTION =
  'Terrain: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Mapzen Terrain Tiles</a>'

/** The elevation tiles, as a tile URL template (3D terrain reads them too). */
export const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
/** The deepest DEM zoom worth reading; see the note at the top. */
export const DEM_MAX_ZOOM = SLOPE_MAX_ZOOM + 1

const DEM_URL = (z: number, x: number, y: number) =>
  DEM_TILES.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))

const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 6378137
const DEM_TILE = 256
const OUT = DEM_TILE * 2

// Compare squared gradients against squared tangents, so no per-pixel atan.
const TAN2 = SLOPE_BANDS.map((b) => Math.tan((b.min * Math.PI) / 180) ** 2)
const RGB = SLOPE_BANDS.map((b) => [1, 3, 5].map((i) => parseInt(b.color.slice(i, i + 2), 16)))

/** One DEM tile's RGBA pixels, or null where there is no tile. Route elevations read these too. */
export async function demPixels(z: number, x: number, y: number, signal?: AbortSignal): Promise<Uint8ClampedArray | null> {
  const res = await fetch(DEM_URL(z, x, y), { signal })
  // Open ocean and the poles have no tiles; draw nothing there.
  if (res.status === 404 || res.status === 403) return null
  if (!res.ok) throw new Error(`Elevation tile ${z}/${x}/${y}: ${res.status}`)
  const bitmap = await createImageBitmap(await res.blob())
  const canvas = new OffscreenCanvas(DEM_TILE, DEM_TILE)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return ctx.getImageData(0, 0, DEM_TILE, DEM_TILE).data
}

// Latitude (radians) of a fractional tile row at zoom z, in Web Mercator.
const rowLat = (yFrac: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * yFrac) / 2 ** z)))

/** Renders one slope tile; exported for the protocol handler below. */
export async function renderSlopeTile(z: number, x: number, y: number, signal: AbortSignal): Promise<ImageBitmap> {
  const dz = z + 1
  const quads = await Promise.all(
    [0, 1].flatMap((qy) => [0, 1].map((qx) => demPixels(dz, x * 2 + qx, y * 2 + qy, signal))),
  )

  // Stitch the four DEM tiles into one elevation grid, in metres.
  const elev = new Float32Array(OUT * OUT)
  const known = new Uint8Array(OUT * OUT)
  quads.forEach((px, q) => {
    if (!px) return
    const ox = (q % 2) * DEM_TILE
    const oy = Math.floor(q / 2) * DEM_TILE
    for (let r = 0; r < DEM_TILE; r++) {
      for (let c = 0; c < DEM_TILE; c++) {
        const s = (r * DEM_TILE + c) * 4
        const d = (oy + r) * OUT + ox + c
        elev[d] = px[s] * 256 + px[s + 1] + px[s + 2] / 256 - 32768
        known[d] = 1
      }
    }
  })

  const out = new ImageData(OUT, OUT)
  const o = out.data
  const at = (r: number, c: number) =>
    elev[Math.min(OUT - 1, Math.max(0, r)) * OUT + Math.min(OUT - 1, Math.max(0, c))]

  for (let r = 0; r < OUT; r++) {
    // Ground size of one DEM pixel on this row. Horn's 3x3 kernel spans
    // two pixels each way with weights summing to 4, hence the factor 8.
    const cell = (EARTH_CIRCUMFERENCE_M * Math.cos(rowLat(y * 2 + (r + 0.5) / DEM_TILE, dz))) / (DEM_TILE * 2 ** dz)
    const k = 1 / (8 * cell)
    for (let c = 0; c < OUT; c++) {
      if (!known[r * OUT + c]) continue
      const a = at(r - 1, c - 1), b = at(r - 1, c), cc = at(r - 1, c + 1)
      const d = at(r, c - 1), f = at(r, c + 1)
      const g = at(r + 1, c - 1), h = at(r + 1, c), i = at(r + 1, c + 1)
      const gx = (cc + 2 * f + i - (a + 2 * d + g)) * k
      const gy = (g + 2 * h + i - (a + 2 * b + cc)) * k
      const grad2 = gx * gx + gy * gy

      let band = -1
      for (let n = TAN2.length - 1; n >= 0; n--) {
        if (grad2 >= TAN2[n]) {
          band = n
          break
        }
      }
      if (band < 0) continue
      const p = (r * OUT + c) * 4
      o[p] = RGB[band][0]
      o[p + 1] = RGB[band][1]
      o[p + 2] = RGB[band][2]
      o[p + 3] = 255
    }
  }

  const canvas = new OffscreenCanvas(OUT, OUT)
  canvas.getContext('2d')!.putImageData(out, 0, 0)
  return canvas.transferToImageBitmap()
}

/** Parses `slope://z/x/y` into numbers. */
export function parseSlopeUrl(url: string): [number, number, number] {
  const m = /^slope:\/\/(\d+)\/(\d+)\/(\d+)/.exec(url)
  if (!m) throw new Error(`Bad slope tile URL: ${url}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}
