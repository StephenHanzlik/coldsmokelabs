import type { Position } from 'geojson'
import type { ForecastZones, MapArea, MapPoint, RouteGeoJSON, RouteLineFeature } from './types'
import { AVALANCHE_CENTERS, AvalancheCenter, CENTER_BOUNDS, avalancheCenter, defaultCenter } from './avalancheCenters'
import { isMapPoint } from './planForm'
import { demoKey } from './demo'

// The Route planner's work, kept in this browser until it becomes a trip
// (Start a trip) or is cleared: one route, the slopes to avoid, the
// turnaround, and the check-ins, as Plan keeps them. Nothing goes to the
// server until then. Versioned by key, as the Plan drafts are: bump the key
// rather than reading an older shape.

export const PLANNER_KEY = demoKey('coldsmokelabs.route-planner.v1')

/** The turnaround point, with the name and time that become Plan's turnaround point and time. */
export interface PlannerTurnaround {
  at: [number, number]
  title: string
  time: string
}

export interface PlannerDraft {
  /** The route, with elevations once they've been looked up, or null. A drawn line carries drawn_points. */
  geojson: RouteGeoJSON | null
  /** The imported file's name, or DRAWN_ROUTE_NAME. */
  file_name: string
  /** The day forecast, YYYY-MM-DD. */
  day: string
  /** Slopes to avoid. */
  areas: MapArea[]
  turnaround: PlannerTurnaround | null
  check_ins: MapPoint[]
  saved_at: string
}

/** A date as YYYY-MM-DD in this browser's own time zone. */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Tomorrow, where the planner's day starts: most tours are planned the evening before. */
export function tomorrow(now = new Date()): string {
  const d = new Date(now)
  d.setDate(d.getDate() + 1)
  return localDay(d)
}

export const emptyPlannerDraft = (now = new Date()): PlannerDraft => ({
  geojson: null,
  file_name: '',
  day: tomorrow(now),
  areas: [],
  turnaround: null,
  check_ins: [],
  saved_at: '',
})

/** Whether the planner holds anything worth keeping. */
export const hasPlannerWork = (d: PlannerDraft) => !!d.geojson || d.areas.length > 0 || !!d.turnaround || d.check_ins.length > 0

const DAY = /^\d{4}-\d{2}-\d{2}$/

const isLonLat = (a: unknown): a is [number, number] =>
  Array.isArray(a) && a.length === 2 && a.every((n) => typeof n === 'number' && Number.isFinite(n))

const isArea = (a: unknown): a is MapArea => {
  const q = a as Partial<MapArea> | null
  return !!q && typeof q.id === 'string' && typeof q.title === 'string' && Array.isArray(q.rings)
}

/**
 * What the planner has kept, or an empty draft (also for one this version
 * can't read). A day that has passed moves on to tomorrow.
 */
export function loadPlannerDraft(now = new Date()): PlannerDraft {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(PLANNER_KEY)
  } catch {
    return emptyPlannerDraft(now)
  }
  if (!raw) return emptyPlannerDraft(now)
  try {
    const r = JSON.parse(raw) as Partial<PlannerDraft>
    const g = r.geojson
    const geojson = g && g.type === 'FeatureCollection' && Array.isArray(g.features) ? g : null
    const t = r.turnaround
    return {
      geojson,
      file_name: geojson && typeof r.file_name === 'string' ? r.file_name : '',
      day: typeof r.day === 'string' && DAY.test(r.day) && r.day >= localDay(now) ? r.day : tomorrow(now),
      areas: Array.isArray(r.areas) ? r.areas.filter(isArea) : [],
      turnaround:
        t && isLonLat(t.at) ? { at: t.at, title: typeof t.title === 'string' ? t.title : '', time: typeof t.time === 'string' ? t.time : '' } : null,
      check_ins: Array.isArray(r.check_ins) ? r.check_ins.filter(isMapPoint) : [],
      saved_at: typeof r.saved_at === 'string' ? r.saved_at : '',
    }
  } catch {
    return emptyPlannerDraft(now)
  }
}

/** Keeps the draft in this browser, or clears it once there's nothing in it. */
export function savePlannerDraft(d: Omit<PlannerDraft, 'saved_at'>): PlannerDraft {
  const saved = { ...d, saved_at: new Date().toISOString() }
  try {
    if (hasPlannerWork(saved)) localStorage.setItem(PLANNER_KEY, JSON.stringify(saved))
    else localStorage.removeItem(PLANNER_KEY)
  } catch {
    // Storage is full or blocked: the work still holds until the page closes.
  }
  return saved
}

export function clearPlannerDraft() {
  try {
    localStorage.removeItem(PLANNER_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Where the route starts: the first position of its first line. */
export function routeStart(geojson: RouteGeoJSON): [number, number] | null {
  const line = geojson.features.find((f): f is RouteLineFeature => f.geometry.type === 'LineString')
  const c = line?.geometry.coordinates[0]
  return c ? [c[0], c[1]] : null
}

/** A trip's name from an imported file's: "Red Lady Bowl.gpx" is "Red Lady Bowl". */
export function titleFromFile(fileName: string): string {
  return fileName.replace(/\.(gpx|kml|geojson|json)$/i, '').replace(/[_]+/g, ' ').trim()
}

// Ray casting, on one ring of [lon, lat] positions.
function inRing([x, y]: [number, number], ring: Position[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export const inPolygon = (pt: [number, number], rings: Position[][]) =>
  rings.length > 0 && inRing(pt, rings[0]) && !rings.slice(1).some((hole) => inRing(pt, hole))

/** The centers whose forecast zones hold the point, from Avalanche.org's zone polygons. */
function centersByZone(pt: [number, number], zones: ForecastZones): AvalancheCenter[] {
  const found: AvalancheCenter[] = []
  for (const f of zones.features) {
    const g = f.geometry
    const hit = g.type === 'Polygon' ? inPolygon(pt, g.coordinates) : g.coordinates.some((p) => inPolygon(pt, p))
    const c = hit ? avalancheCenter(f.properties.center_id.toLowerCase()) : null
    if (c && !found.includes(c)) found.push(c)
  }
  return found
}

type Box = [number, number, number, number]

const holds = (b: Box, [lon, lat]: [number, number]) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]
const inside = (a: Box, b: Box) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]

/** Without the zones, the centers whose zones' box holds the point: coarse, so only one answer counts. */
function centersByBox(pt: [number, number]): AvalancheCenter[] {
  return AVALANCHE_CENTERS.filter((c) => CENTER_BOUNDS[c.id] && holds(CENTER_BOUNDS[c.id], pt))
}

/**
 * The one center the boxes point to: the only box that holds the point, or
 * a box inside every other one that does (Crested Butte's inside Colorado's,
 * where the local center is the likelier one). Otherwise none.
 */
function oneByBox(centers: AvalancheCenter[]): AvalancheCenter | null {
  if (centers.length === 1) return centers[0]
  const nested = centers.filter((c) => centers.every((o) => o === c || inside(CENTER_BOUNDS[c.id], CENTER_BOUNDS[o.id])))
  return nested.length === 1 ? nested[0] : null
}

/**
 * The state and avalanche center a trip on this route most likely has, from
 * where the route starts, or '' where that can't be told. The zone polygons
 * decide when they're loaded; otherwise the centers' boxes do, and only when
 * they point to one center (oneByBox). A center offered in several states (NWAC in
 * Washington and Oregon) leaves the state to the profile's, when that's one
 * of them. Everything stays editable in New trip.
 */
export function placeOfRoute(
  geojson: RouteGeoJSON,
  zones: ForecastZones | null,
  profileState: string | null,
): { state: string; center: string } {
  const start = routeStart(geojson)
  if (!start) return { state: '', center: '' }
  const byZone = zones ? centersByZone(start, zones) : []
  const byBox = byZone.length ? [] : centersByBox(start)
  const centers = byZone.length ? byZone : byBox
  const center = byZone.length ? byZone[0] : oneByBox(byBox)
  const states = [...new Set(centers.flatMap((c) => c.states))]
  const state =
    states.length === 1 ? states[0] : profileState && states.includes(profileState) ? profileState : ''
  if (!state) return { state: '', center: '' }
  const id = center && center.states.includes(state) ? center.id : (defaultCenter(state) ?? '')
  return { state, center: id }
}
