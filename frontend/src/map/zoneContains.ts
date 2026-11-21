import type { ForecastZoneProperties, RouteGeoJSON } from '../api/types'
import type { Feature, MultiPolygon, Polygon } from 'geojson'

// Whether a planned route's points lie inside a forecast zone. The zone is
// the polygon the center's feed draws; holes are not used by the feed, so
// only each polygon's outer ring counts.

type Zone = Feature<Polygon | MultiPolygon, ForecastZoneProperties>

// Ray casting: a point is inside when a ray to the east crosses the ring an odd number of times.
function inRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function zoneContains(zone: Zone, lon: number, lat: number): boolean {
  const polys = zone.geometry.type === 'MultiPolygon' ? zone.geometry.coordinates : [zone.geometry.coordinates]
  return polys.some((poly) => inRing(lon, lat, poly[0]))
}

/** How many of a route's points lie outside the zone. Zero means the whole route is inside. */
export function routePointsOutside(route: RouteGeoJSON, zone: Zone): number {
  let outside = 0
  for (const f of route.features) {
    if (f.geometry.type !== 'LineString') continue
    for (const [lon, lat] of f.geometry.coordinates) if (!zoneContains(zone, lon, lat)) outside++
  }
  return outside
}
