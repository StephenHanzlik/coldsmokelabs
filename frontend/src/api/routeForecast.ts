import type { RouteForecastPoint, RouteForecastRole, RouteGeoJSON } from './types'
import { FT_PER_M, haversine } from './routeFile'

// The points a planned route is forecast at, placed as the backend places
// them (internal/httpapi/route_forecast.go): the trailhead (the first
// position with an elevation), the summit (the highest), and mid-route
// (halfway between them in elevation, where the route first reaches it,
// between the two positions either side). Distances count only along the
// lines, in file order, as routeProfile measures them. Mock mode uses this
// for its sample forecast; the real one comes from the backend.

export const ROUTE_POINT_LABEL: Record<RouteForecastRole, string> = {
  high_point: 'Summit',
  mid_route: 'Mid-route',
  trailhead: 'Trailhead',
}

export interface RouteSample {
  lon: number
  lat: number
  eleM: number
  distM: number
}

type Placed = Omit<RouteForecastPoint, 'forecast'>

export function routeSamples(geojson: RouteGeoJSON): RouteSample[] {
  const samples: RouteSample[] = []
  let distM = 0
  for (const f of geojson.features) {
    if (f.geometry.type !== 'LineString') continue
    const cs = f.geometry.coordinates
    const hasEle = cs.every((c) => c[2] !== undefined)
    for (let i = 0; i < cs.length; i++) {
      if (i > 0) distM += haversine(cs[i - 1], cs[i])
      if (hasEle) samples.push({ lon: cs[i][0], lat: cs[i][1], eleM: cs[i][2] as number, distM })
    }
  }
  return samples
}

const place = (role: RouteForecastRole, lat: number, lon: number, ft: number, distM: number | null): Placed => ({
  role,
  latitude: lat,
  longitude: lon,
  elevation_ft: Math.round(ft),
  distance_m: distM == null ? null : Math.round(distM),
})

/** The trailhead and the summit (the first of equals). */
export function routeEnds(samples: RouteSample[]): [Placed, Placed] {
  let hi = 0
  samples.forEach((s, i) => {
    if (s.eleM > samples[hi].eleM) hi = i
  })
  const th = samples[0]
  const top = samples[hi]
  return [
    place('trailhead', th.lat, th.lon, th.eleM * FT_PER_M, th.distM),
    place('high_point', top.lat, top.lon, top.eleM * FT_PER_M, top.distM),
  ]
}

/** Halfway between the trailhead's and summit's elevations, where the route first reaches it. */
export function midPoint(samples: RouteSample[], trailhead: Placed, high: Placed): Placed {
  const ft = (trailhead.elevation_ft + high.elevation_ft) / 2
  const m = ft / FT_PER_M
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    if (i === 0) {
      if (s.eleM >= m) return place('mid_route', s.lat, s.lon, ft, s.distM)
      continue
    }
    const a = samples[i - 1]
    if (a.eleM < m && s.eleM >= m) {
      const t = (m - a.eleM) / (s.eleM - a.eleM)
      const lerp = (x: number, y: number) => x + (y - x) * t
      return place('mid_route', lerp(a.lat, s.lat), lerp(a.lon, s.lon), ft, lerp(a.distM, s.distM))
    }
  }
  return place('mid_route', high.latitude, high.longitude, ft, high.distance_m)
}

/** The trailhead, mid-route, and summit, in that order, or null for a route with no elevations. */
export function placeRoutePoints(geojson: RouteGeoJSON): [Placed, Placed, Placed] | null {
  const samples = routeSamples(geojson)
  if (samples.length === 0) return null
  const [th, top] = routeEnds(samples)
  return [th, midPoint(samples, th, top), top]
}

/**
 * The Route planner's forecast request (GET /api/conditions/route-forecast):
 * the day, and each point under its role as "lat,lon,elevation_m", which the
 * backend's parseRoutePoints reads.
 */
export function plannerForecastQuery(placed: Placed[], date: string): string {
  const points = placed.map(
    (p) => `${p.role}=${p.latitude.toFixed(5)},${p.longitude.toFixed(5)},${(p.elevation_ft / FT_PER_M).toFixed(1)}`,
  )
  return [`date=${date}`, ...points].join('&')
}
