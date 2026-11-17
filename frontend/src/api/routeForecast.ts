import type { RouteForecastPoint, RouteForecastRole, RouteGeoJSON } from './types'
import { FT_PER_M, haversine } from './routeFile'

// The three points a planned route is forecast at, picked as the backend
// picks them (internal/httpapi/route_forecast.go): the trailhead (the first
// position with an elevation), the first point that reaches the route's
// median elevation, and the high point. Distances count only along the
// lines, in file order, as routeProfile measures them. Mock mode uses this
// for its sample forecast; the real one comes from the backend.

export const ROUTE_POINT_LABEL: Record<RouteForecastRole, string> = {
  trailhead: 'Trailhead',
  middle: 'Middle',
  high_point: 'High point',
}

export function routeForecastPoints(geojson: RouteGeoJSON): Omit<RouteForecastPoint, 'forecast'>[] | null {
  const samples: { lon: number; lat: number; eleM: number; distM: number }[] = []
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
  if (samples.length === 0) return null
  let high = 0
  samples.forEach((s, i) => {
    if (s.eleM > samples[high].eleM) high = i
  })
  const eles = samples.map((s) => s.eleM).sort((a, b) => a - b)
  const n = eles.length
  const median = n % 2 ? eles[(n - 1) / 2] : (eles[n / 2 - 1] + eles[n / 2]) / 2
  const middle = Math.max(0, samples.findIndex((s) => s.eleM >= median))
  const at = (role: RouteForecastRole, i: number) => ({
    role,
    latitude: samples[i].lat,
    longitude: samples[i].lon,
    elevation_ft: Math.round(samples[i].eleM * FT_PER_M),
    distance_m: Math.round(samples[i].distM),
  })
  return [at('trailhead', 0), at('middle', middle), at('high_point', high)]
}
