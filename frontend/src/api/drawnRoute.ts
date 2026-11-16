import type { LinePoint } from '../map/useDrawLine'
import type { RouteGeoJSON, RouteLineFeature, TripRoute } from './types'

// A planned route drawn by hand on the map (Plan's trip map, and the map lab)
// rather than read from a file. It's saved like an imported route, with the
// line filled in with elevations from the terrain tiles, and carries the
// points as drawn (`drawn_points`, 2D) so it can be reshaped later: the saved
// line is densified to a point every 20 m, too many to drag.

export const DRAWN_ROUTE_NAME = 'Drawn on the map'

/** The drawn points as a route: one 2D line, its elevations still to fill in. */
export const drawnRouteGeoJSON = (points: LinePoint[]): RouteGeoJSON => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: DRAWN_ROUTE_NAME, drawn_points: points },
      geometry: { type: 'LineString', coordinates: points },
    },
  ],
})

/** The points a route was drawn with, or null for a route from a file. */
export function drawnPoints(geojson: RouteGeoJSON | null | undefined): LinePoint[] | null {
  const line = geojson?.features.find((f): f is RouteLineFeature => f.geometry.type === 'LineString')
  const pts = line?.properties.drawn_points
  return Array.isArray(pts) && pts.length >= 2 ? pts : null
}

export const isDrawnRoute = (route: TripRoute | null | undefined) => !!route && drawnPoints(route.geojson) !== null
