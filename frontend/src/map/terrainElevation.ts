import type { RouteGeoJSON, RouteLineFeature, RoutePosition } from '../api/types'
import { DEM_MAX_ZOOM, demPixels } from './slope'

// Elevations for route lines that have none, read from the AWS Terrain Tiles
// (the same tiles as slope shading and 3D terrain).
//
// Routes drawn in a mapping tool (CalTopo, for example) are often exported
// with positions but no elevations, which leaves them with no climb, high
// point, or profile. When a file is parsed, each such line is filled in here
// before it's shown or saved, and marked "elevation_source": "terrain". If
// that fails (offline, a tile error), the route is saved without them and the
// backend fills them in by the same method.
//
// This is one method written twice; the Go copy is
// backend/internal/terrain/terrain.go, and the two must agree. Its tests
// compare against golden files the Go tests write.
//
//   - Tiles are read at z13 only (DEM_MAX_ZOOM): deeper tiles are upsampled
//     and stair-stepped (CLAUDE.md, gotcha 5).
//   - Each pixel is Terrarium-encoded: elevation_m = R*256 + G + B/256 - 32768.
//     A point's elevation is interpolated bilinearly between the four pixel
//     centers around it, in Web Mercator pixel coordinates at z13.
//   - Each segment longer than STEP_M gets points added along it, evenly
//     spaced no more than STEP_M apart, so a sparse plan picks up the terrain
//     between its points. The added points lie on the segment as the map
//     draws it (straight in Web Mercator), and the original points stay put.
//   - Longitudes and latitudes are rounded to 6 places and elevations to
//     0.1 m, as the file parser rounds them.

export const TERRAIN_SOURCE = 'terrain'

const ZOOM = DEM_MAX_ZOOM
const TILE = 256
const WORLD_PX = TILE * 2 ** ZOOM
/** The most distance left between neighboring points of a filled line, in meters. */
export const STEP_M = 20
/** A filled route's most points, counting the added ones. */
export const MAX_POINTS = 100_000

/** A tile's elevations in meters (TILE * TILE, row by row), or null where there is no tile. */
export type TileReader = (z: number, x: number, y: number) => Promise<Float64Array | null>

/** Decodes Terrarium RGBA pixels into elevations in meters. */
export function decodeTerrarium(px: ArrayLike<number>, channels = 4): Float64Array {
  const out = new Float64Array(TILE * TILE)
  for (let i = 0; i < out.length; i++) {
    const s = i * channels
    out[i] = px[s] * 256 + px[s + 1] + px[s + 2] / 256 - 32768
  }
  return out
}

/** Reads the AWS Terrain Tiles in the browser. */
export const browserTiles: TileReader = async (z, x, y) => {
  const px = await demPixels(z, x, y)
  return px ? decodeTerrarium(px) : null
}

/** Rounds half up, as Go's terrain.Round does. */
export const round = (v: number, places: number) => {
  const f = 10 ** places
  return Math.floor(v * f + 0.5) / f
}

export function pixel(lon: number, lat: number): [number, number] {
  const x = ((lon + 180) / 360) * WORLD_PX
  const s = Math.sin((lat * Math.PI) / 180)
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD_PX
  return [x, y]
}

export function lonLat(x: number, y: number): [number, number] {
  const lon = (x / WORLD_PX) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD_PX))) * 180) / Math.PI
  return [lon, lat]
}

const EARTH_RADIUS_M = 6371008.8

export function distanceM(a: RoutePosition, b: RoutePosition): number {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLon = (b[0] - a[0]) * rad
  const sLat = Math.sin(dLat / 2)
  const sLon = Math.sin(dLon / 2)
  const h = sLat * sLat + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * sLon * sLon
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

interface Dense {
  coords: [number, number][]
  // For each position, the original segment it's on and how far along it
  // (0 at its start, 1 at its end); originals are 0 (the first) or 1.
  seg: number[]
  frac: number[]
}

/** A line's positions with points added along each segment longer than STEP_M. */
export function densify(coords: RoutePosition[]): Dense {
  const out: Dense = { coords: [], seg: [], frac: [] }
  coords.forEach((c, i) => {
    if (i > 0) {
      const a = coords[i - 1]
      const n = Math.ceil(distanceM(a, c) / STEP_M)
      if (n > 1) {
        const [ax, ay] = pixel(a[0], a[1])
        const [bx, by] = pixel(c[0], c[1])
        for (let k = 1; k < n; k++) {
          const f = k / n
          const [lon, lat] = lonLat(ax + (bx - ax) * f, ay + (by - ay) * f)
          out.coords.push([round(lon, 6), round(lat, 6)])
          out.seg.push(i - 1)
          out.frac.push(f)
        }
      }
    }
    out.coords.push([c[0], c[1]])
    out.seg.push(Math.max(i - 1, 0))
    out.frac.push(i === 0 ? 0 : 1)
  })
  return out
}

/** Looks up elevations, reading each tile once. Use one per route. */
export class Sampler {
  private tiles = new Map<string, Promise<Float64Array>>()
  constructor(private read: TileReader) {}

  // The four pixels around a position, as [px, py] pairs, and its weights.
  private around(lon: number, lat: number) {
    const [x, y] = pixel(lon, lat)
    // Pixel values sit at pixel centers.
    const fx = x - 0.5
    const fy = y - 0.5
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const pts = [
      [x0, y0],
      [x0 + 1, y0],
      [x0, y0 + 1],
      [x0 + 1, y0 + 1],
    ].map(([px, py]) => [(((px % WORLD_PX) + WORLD_PX) % WORLD_PX), Math.min(Math.max(py, 0), WORLD_PX - 1)])
    return { pts, tx: fx - x0, ty: fy - y0 }
  }

  private tile(px: number, py: number) {
    const tx = Math.floor(px / TILE)
    const ty = Math.floor(py / TILE)
    const key = `${tx}/${ty}`
    let t = this.tiles.get(key)
    if (!t) {
      t = this.read(ZOOM, tx, ty).then((ele) => {
        if (!ele) throw new Error(`No elevation tile at ${ZOOM}/${tx}/${ty}`)
        if (ele.length !== TILE * TILE) throw new Error(`Elevation tile ${ZOOM}/${tx}/${ty} has ${ele.length} values`)
        return ele
      })
      this.tiles.set(key, t)
    }
    return t
  }

  /** Fetches, in parallel, every tile these positions need. */
  async prefetch(positions: [number, number][]): Promise<void> {
    for (const [lon, lat] of positions) for (const [px, py] of this.around(lon, lat).pts) void this.tile(px, py).catch(() => {})
    await Promise.all(this.tiles.values())
  }

  /** The ground elevation at a position, in meters, rounded to 0.1 m. */
  async elevation(lon: number, lat: number): Promise<number> {
    const { pts, tx, ty } = this.around(lon, lat)
    const e = await Promise.all(pts.map(async ([px, py]) => (await this.tile(px, py))[(py % TILE) * TILE + (px % TILE)]))
    return round((e[0] * (1 - tx) + e[1] * tx) * (1 - ty) + (e[2] * (1 - tx) + e[3] * tx) * ty, 1)
  }
}

// Lines a line's coordTimes up with its densified positions. An added point
// gets a time between its segment's ends, when both have one.
function interpolateTimes(times: (string | null)[], d: Dense): (string | null)[] {
  return d.seg.map((s, i) => {
    const f = d.frac[i]
    if (f === 0) return times[s]
    if (f === 1) return times[s + 1]
    const a = times[s] ? Date.parse(times[s] as string) : NaN
    const b = times[s + 1] ? Date.parse(times[s + 1] as string) : NaN
    if (Number.isNaN(a) || Number.isNaN(b)) return null
    return new Date(Math.floor(a + (b - a) * f + 0.5)).toISOString()
  })
}

const hasNoElevations = (f: RouteLineFeature) => f.geometry.coordinates.every((c) => c.length < 3)

/** Whether some line in the route has no elevations at all. */
export function needsElevations(geojson: RouteGeoJSON): boolean {
  return geojson.features.some((f) => f.geometry.type === 'LineString' && hasNoElevations(f as RouteLineFeature))
}

/**
 * Fills in every line that has no elevations, densifying it first, and marks
 * it "elevation_source": "terrain". Lines with elevations from the file, and
 * waypoints, are left alone. Throws if any line can't be filled.
 */
export async function fillRouteElevations(geojson: RouteGeoJSON, read: TileReader): Promise<RouteGeoJSON> {
  const plans = new Map<number, Dense>()
  let total = 0
  geojson.features.forEach((f, i) => {
    if (f.geometry.type !== 'LineString') return
    const line = f as RouteLineFeature
    if (hasNoElevations(line) && line.geometry.coordinates.length >= 2) {
      const d = densify(line.geometry.coordinates)
      plans.set(i, d)
      total += d.coords.length
    } else {
      total += line.geometry.coordinates.length
    }
  })
  if (plans.size === 0) return geojson
  if (total > MAX_POINTS) throw new Error('This route has too many points to fill in elevations.')

  const sampler = new Sampler(read)
  await sampler.prefetch([...plans.values()].flatMap((d) => d.coords))
  const features = await Promise.all(
    geojson.features.map(async (f, i) => {
      const d = plans.get(i)
      if (!d) return f
      const line = f as RouteLineFeature
      const coordinates: RoutePosition[] = await Promise.all(
        d.coords.map(async ([lon, lat]) => [lon, lat, await sampler.elevation(lon, lat)] as RoutePosition),
      )
      const properties: RouteLineFeature['properties'] = { ...line.properties, elevation_source: TERRAIN_SOURCE }
      const times = line.properties.coordTimes
      if (times && times.length === line.geometry.coordinates.length) properties.coordTimes = interpolateTimes(times, d)
      return { ...line, properties, geometry: { type: 'LineString' as const, coordinates } }
    }),
  )
  return { ...geojson, features }
}

/**
 * The route with terrain elevations filled in where the file had none, or the
 * route as it was if that didn't work; then the backend fills them in.
 */
export async function withTerrainElevations(geojson: RouteGeoJSON, read: TileReader = browserTiles): Promise<RouteGeoJSON> {
  if (!needsElevations(geojson)) return geojson
  try {
    return await fillRouteElevations(geojson, read)
  } catch (err) {
    console.warn('Couldn’t fill in route elevations from terrain tiles:', err)
    return geojson
  }
}

/**
 * The ground elevation at one point, in metres, from the same z13 terrain
 * tiles (the Conditions page sends it with a clicked point's forecast). Null
 * when a tile can't be read.
 */
export async function pointElevation(lon: number, lat: number, read: TileReader = browserTiles): Promise<number | null> {
  try {
    return await new Sampler(read).elevation(lon, lat)
  } catch {
    return null
  }
}
