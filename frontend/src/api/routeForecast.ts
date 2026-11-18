import type { RouteForecastPoint, RouteForecastRole, RouteGeoJSON } from './types'
import { FT_PER_M, haversine } from './routeFile'

// The bands a planned route is forecast in, placed as the backend places them
// (internal/httpapi/route_forecast.go): the trailhead (the first position
// with an elevation), the summit (the highest), and the freezing level where
// the route first crosses it, between the two positions either side. A
// freezing level above or below the whole route sits at the route's highest
// or lowest position, with no distance. Distances count only along the
// lines, in file order, as routeProfile measures them. Mock mode uses this
// for its sample forecast; the real one comes from the backend.

export const ROUTE_POINT_LABEL: Record<RouteForecastRole, string> = {
  trailhead: 'Trailhead',
  freezing_level: 'Freezing level',
  high_point: 'Summit',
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

/** The freezing level on the route, and whether the route reaches it. */
export function freezingPoint(samples: RouteSample[], flFt: number): { point: Placed; onRoute: boolean } {
  const flM = flFt / FT_PER_M
  let lo = 0
  let hi = 0
  samples.forEach((s, i) => {
    if (s.eleM < samples[lo].eleM) lo = i
    if (s.eleM > samples[hi].eleM) hi = i
  })
  if (flM > samples[hi].eleM || flM < samples[lo].eleM) {
    const end = flM > samples[hi].eleM ? samples[hi] : samples[lo]
    return { point: place('freezing_level', end.lat, end.lon, flFt, null), onRoute: false }
  }
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    if (s.eleM === flM) return { point: place('freezing_level', s.lat, s.lon, flFt, s.distM), onRoute: true }
    if (i === 0) continue
    const a = samples[i - 1]
    if (a.eleM < flM !== s.eleM < flM) {
      const t = (flM - a.eleM) / (s.eleM - a.eleM)
      const lerp = (x: number, y: number) => x + (y - x) * t
      return { point: place('freezing_level', lerp(a.lat, s.lat), lerp(a.lon, s.lon), flFt, lerp(a.distM, s.distM)), onRoute: true }
    }
  }
  return { point: place('freezing_level', samples[hi].lat, samples[hi].lon, flFt, null), onRoute: false }
}
