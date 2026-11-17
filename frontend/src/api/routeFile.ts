import type { RouteGeoJSON, RouteLineFeature, RoutePosition, RouteWaypointFeature } from './types'

// Reads a route drawn in a mapping tool (CalTopo, Gaia GPS, onX, and so on)
// from a GPX, KML, or GeoJSON file, into the one shape the API stores: a
// FeatureCollection of LineStrings (the route) and named Points (waypoints).
// Other geometry, such as polygons, is skipped.

export class RouteFileError extends Error {}

// The API refuses bodies over 10 MB; stay under it with room for the wrapper.
const MAX_GEOJSON_CHARS = 9_500_000

export const ROUTE_FILE_ACCEPT = '.gpx,.kml,.geojson,.json'

type Format = 'gpx' | 'kml' | 'geojson'

function detectFormat(fileName: string, text: string): Format {
  const ext = fileName.toLowerCase().split('.').pop()
  if (ext === 'gpx') return 'gpx'
  if (ext === 'kml') return 'kml'
  if (ext === 'geojson' || ext === 'json') return 'geojson'
  const head = text.trimStart().slice(0, 2000)
  if (head.startsWith('{')) return 'geojson'
  if (/<gpx[\s>]/.test(head)) return 'gpx'
  if (/<kml[\s>]/.test(head)) return 'kml'
  throw new RouteFileError('Choose a GPX, KML, or GeoJSON file.')
}

export function parseRouteFile(fileName: string, text: string): RouteGeoJSON {
  const format = detectFormat(fileName, text)
  const features = format === 'geojson' ? fromGeoJSON(text) : fromXml(text, format)
  const lines = features.filter((f): f is RouteLineFeature => f.geometry.type === 'LineString')
  if (lines.length === 0) {
    throw new RouteFileError('This file has no route line in it. Export the route or track, not only its waypoints.')
  }
  const geojson: RouteGeoJSON = { type: 'FeatureCollection', features }
  if (JSON.stringify(geojson).length > MAX_GEOJSON_CHARS) {
    throw new RouteFileError('This route is too detailed to save. Simplify it in your mapping tool and export it again.')
  }
  return geojson
}

// --- Positions ----------------------------------------------------------------

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places

function position(lon: number, lat: number, ele?: number): RoutePosition | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null
  const p: RoutePosition = [round(lon, 6), round(lat, 6)]
  return ele !== undefined && Number.isFinite(ele) ? [p[0], p[1], round(ele, 1)] : p
}

// KML often writes 0 for every altitude when a line is clamped to the ground.
// Treat a line whose elevations are all zero as having none.
function dropZeroElevations(coords: RoutePosition[]): RoutePosition[] {
  const allZero = coords.length > 0 && coords.every((c) => c.length === 3 && c[2] === 0)
  return allZero ? coords.map((c) => [c[0], c[1]] as RoutePosition) : coords
}

// A timestamp from a file, as ISO 8601, or null. Numbers are epoch time:
// milliseconds (CalTopo writes these as a fourth coordinate) or seconds.
function toIso(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    const d = new Date(v > 1e11 ? v : v * 1000)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  if (typeof v === 'string' && v.trim() !== '') {
    const d = new Date(v.trim())
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  return null
}

// times, when given, line up with coords. They're kept (as the line's
// coordTimes) only if at least two points have one, which is what recorded
// tracks look like; routes drawn in a mapping tool have none.
function line(coords: (RoutePosition | null)[], name?: string, times?: unknown[]): RouteLineFeature | null {
  const kept = coords.map((c, i) => ({ c, t: times ? toIso(times[i]) : null })).filter((k) => k.c !== null)
  const clean = dropZeroElevations(kept.map((k) => k.c as RoutePosition))
  if (clean.length < 2) return null
  const coordTimes = kept.map((k) => k.t)
  const properties: RouteLineFeature['properties'] = name ? { name } : {}
  if (coordTimes.filter((t) => t !== null).length >= 2) properties.coordTimes = coordTimes
  return { type: 'Feature', properties, geometry: { type: 'LineString', coordinates: clean } }
}

function waypoint(pos: RoutePosition | null, name: string): RouteWaypointFeature | null {
  if (!pos) return null
  return { type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: pos } }
}

const present = <T,>(x: T | null): x is T => x !== null

// --- GPX and KML ---------------------------------------------------------------

function fromXml(text: string, format: 'gpx' | 'kml'): (RouteLineFeature | RouteWaypointFeature)[] {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new RouteFileError(`This ${format.toUpperCase()} file couldn’t be read. Try exporting it again.`)
  }
  return format === 'gpx' ? fromGpx(doc) : fromKml(doc)
}

// Matches elements by local name, so prefixed (gpx:trkpt) and default
// namespaces both work.
const all = (root: Document | Element, tag: string) => Array.from(root.getElementsByTagNameNS('*', tag))

// The text of a direct child, e.g. a track's <name> but not its points' names.
function childText(el: Element, tag: string): string | undefined {
  for (const c of Array.from(el.children)) if (c.localName === tag) return c.textContent?.trim() || undefined
  return undefined
}

function gpxPoint(pt: Element): RoutePosition | null {
  const ele = childText(pt, 'ele')
  return position(Number(pt.getAttribute('lon')), Number(pt.getAttribute('lat')), ele === undefined ? undefined : Number(ele))
}

function fromGpx(doc: Document) {
  const lines: (RouteLineFeature | null)[] = []
  for (const trk of all(doc, 'trk')) {
    const name = childText(trk, 'name')
    for (const seg of all(trk, 'trkseg')) {
      const pts = all(seg, 'trkpt')
      lines.push(line(pts.map(gpxPoint), name, pts.map((pt) => childText(pt, 'time'))))
    }
  }
  for (const rte of all(doc, 'rte')) lines.push(line(all(rte, 'rtept').map(gpxPoint), childText(rte, 'name')))
  const points = all(doc, 'wpt').map((w, i) => waypoint(gpxPoint(w), childText(w, 'name') ?? `Waypoint ${i + 1}`))
  return [...lines.filter(present), ...points.filter(present)]
}

function kmlCoords(text: string | null): (RoutePosition | null)[] {
  return (text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tuple) => {
      const [lon, lat, ele] = tuple.split(',').map(Number)
      return position(lon, lat, ele)
    })
}

function fromKml(doc: Document) {
  const lines: (RouteLineFeature | null)[] = []
  const points: (RouteWaypointFeature | null)[] = []
  all(doc, 'Placemark').forEach((pm, i) => {
    const name = childText(pm, 'name')
    for (const ls of all(pm, 'LineString')) lines.push(line(kmlCoords(all(ls, 'coordinates')[0]?.textContent ?? null), name))
    // Google Earth tracks: <gx:Track> with "lon lat alt" in each <gx:coord>
    // and the matching times in <when>.
    for (const tr of all(pm, 'Track')) {
      const coords = all(tr, 'coord').map((c) => {
        const [lon, lat, ele] = (c.textContent ?? '').trim().split(/\s+/).map(Number)
        return position(lon, lat, ele)
      })
      lines.push(line(coords, name, all(tr, 'when').map((w) => w.textContent)))
    }
    for (const pt of all(pm, 'Point')) {
      points.push(waypoint(kmlCoords(all(pt, 'coordinates')[0]?.textContent ?? null)[0] ?? null, name ?? `Waypoint ${i + 1}`))
    }
  })
  return [...lines.filter(present), ...points.filter(present)]
}

// --- GeoJSON -------------------------------------------------------------------

type AnyJson = Record<string, unknown>

function fromGeoJSON(text: string) {
  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    throw new RouteFileError('This GeoJSON file couldn’t be read. Try exporting it again.')
  }
  const lines: (RouteLineFeature | null)[] = []
  const points: (RouteWaypointFeature | null)[] = []
  const toPos = (c: unknown) => (Array.isArray(c) ? position(Number(c[0]), Number(c[1]), c.length > 2 ? Number(c[2]) : undefined) : null)
  // Times come from a fourth coordinate value or, failing that, a
  // properties.coordTimes array (the convention togeojson writes).
  const toLine = (cs: unknown, name?: string, propTimes?: unknown) => {
    if (!Array.isArray(cs)) return null
    const fourth = cs.map((c) => (Array.isArray(c) && c.length > 3 ? c[3] : undefined))
    const times = fourth.some((t) => t !== undefined) ? fourth : Array.isArray(propTimes) ? propTimes : undefined
    return line(cs.map(toPos), name, times)
  }

  function visit(node: unknown, name?: string, propTimes?: unknown) {
    if (!node || typeof node !== 'object') return
    const n = node as AnyJson
    switch (n.type) {
      case 'FeatureCollection':
        if (Array.isArray(n.features)) n.features.forEach((f) => visit(f))
        break
      case 'Feature': {
        const props = (n.properties ?? {}) as AnyJson
        const label = [props.name, props.title].find((v): v is string => typeof v === 'string' && v.trim() !== '')
        visit(n.geometry, label?.trim(), props.coordTimes)
        break
      }
      case 'GeometryCollection':
        if (Array.isArray(n.geometries)) n.geometries.forEach((g) => visit(g, name))
        break
      case 'LineString':
        lines.push(toLine(n.coordinates, name, propTimes))
        break
      case 'MultiLineString':
        if (Array.isArray(n.coordinates)) {
          n.coordinates.forEach((cs, i) => lines.push(toLine(cs, name, Array.isArray(propTimes) ? propTimes[i] : undefined)))
        }
        break
      case 'Point':
        points.push(waypoint(toPos(n.coordinates), name ?? `Waypoint ${points.length + 1}`))
        break
    }
  }
  visit(root)
  return [...lines.filter(present), ...points.filter(present)]
}

// --- Stats ---------------------------------------------------------------------

export interface RouteStats {
  distanceM: number
  // null when the file has no elevations for the route line.
  gainM: number | null
  highM: number | null
  waypoints: number
}

const EARTH_RADIUS_M = 6_371_008.8

export function haversine(a: RoutePosition, b: RoutePosition): number {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLon = (b[0] - a[0]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

// Climb counted only once elevation moves this far from the last turning
// point, so GPS and DEM jitter on flat ground doesn't add up to phantom gain.
const GAIN_THRESHOLD_M = 4

export function routeStats(geojson: RouteGeoJSON): RouteStats {
  let distanceM = 0
  let gainM = 0
  let highM = -Infinity
  let hasElevation = false
  let waypoints = 0
  for (const f of geojson.features) {
    if (f.geometry.type === 'Point') {
      waypoints++
      continue
    }
    const cs = f.geometry.coordinates
    for (let i = 1; i < cs.length; i++) distanceM += haversine(cs[i - 1], cs[i])
    const eles = cs.map((c) => c[2]).filter((e): e is number => e !== undefined)
    if (eles.length !== cs.length) continue
    hasElevation = true
    let anchor = eles[0]
    for (const e of eles) {
      highM = Math.max(highM, e)
      if (e - anchor >= GAIN_THRESHOLD_M) {
        gainM += e - anchor
        anchor = e
      } else if (anchor - e >= GAIN_THRESHOLD_M) {
        anchor = e
      }
    }
  }
  return {
    distanceM,
    gainM: hasElevation ? gainM : null,
    highM: hasElevation ? highM : null,
    waypoints,
  }
}

// --- Profile -------------------------------------------------------------------

export const FT_PER_M = 3.28084

// Time from the first timestamp in the file to the last, or null when the
// file has no times (a route drawn in a mapping tool, for example).
export function routeElapsedMs(geojson: RouteGeoJSON): number | null {
  let first = Infinity
  let last = -Infinity
  for (const f of geojson.features) {
    if (f.geometry.type !== 'LineString') continue
    for (const t of (f as RouteLineFeature).properties.coordTimes ?? []) {
      if (!t) continue
      const ms = Date.parse(t)
      if (Number.isNaN(ms)) continue
      first = Math.min(first, ms)
      last = Math.max(last, ms)
    }
  }
  return last > first ? last - first : null
}

// "4 h 56 m", or "45 m" under an hour.
export function formatElapsed(ms: number): string {
  const mins = Math.round(ms / 60000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} m` : `${m} m`
}

export interface ProfilePoint {
  // Distance along the route, counting only the lines themselves (not any gap
  // between one line's end and the next one's start).
  distM: number
  eleM: number
}

// The elevation profile along every line that has elevations, in file order.
export function routeProfile(geojson: RouteGeoJSON): ProfilePoint[] {
  const points: ProfilePoint[] = []
  let distM = 0
  for (const f of geojson.features) {
    if (f.geometry.type !== 'LineString') continue
    const cs = f.geometry.coordinates
    const hasEle = cs.every((c) => c[2] !== undefined)
    for (let i = 0; i < cs.length; i++) {
      if (i > 0) distM += haversine(cs[i - 1], cs[i])
      if (hasEle) points.push({ distM, eleM: cs[i][2] as number })
    }
  }
  return points
}

// --- Writing GPX -----------------------------------------------------------------

const xmlText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A route as a GPX 1.1 file, for a phone or a watch: each line as a track
 * (what watches load as a course), with its elevations where it has them,
 * and its waypoints as waypoints.
 */
export function routeToGpx(geojson: RouteGeoJSON, name: string): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="ColdSmoke Labs" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${xmlText(name)}</name></metadata>`,
  ]
  const pt = (tag: string, [lon, lat, ele]: RoutePosition, indent: string, inner = '') =>
    `${indent}<${tag} lat="${lat}" lon="${lon}">${ele !== undefined ? `<ele>${ele}</ele>` : ''}${inner}</${tag}>`
  for (const f of geojson.features) {
    if (f.geometry.type === 'Point') {
      out.push(pt('wpt', f.geometry.coordinates, '  ', `<name>${xmlText((f as RouteWaypointFeature).properties.name)}</name>`))
    }
  }
  for (const f of geojson.features) {
    if (f.geometry.type !== 'LineString') continue
    out.push('  <trk>', `    <name>${xmlText((f as RouteLineFeature).properties.name || name)}</name>`, '    <trkseg>')
    for (const c of f.geometry.coordinates) out.push(pt('trkpt', c, '      '))
    out.push('    </trkseg>', '  </trk>')
  }
  out.push('</gpx>', '')
  return out.join('\n')
}
