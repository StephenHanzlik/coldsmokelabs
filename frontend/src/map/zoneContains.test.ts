import { describe, expect, it } from 'vitest'
import { routePointsOutside, zoneContains } from './zoneContains'
import type { ForecastZones, RouteGeoJSON } from '../api/types'

// A square zone from (0, 0) to (1, 1).
const zone = {
  type: 'Feature' as const,
  id: 7,
  geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] },
  properties: { name: 'CAIC zone' } as ForecastZones['features'][number]['properties'],
}

const route = (points: number[][]): RouteGeoJSON => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } }] as RouteGeoJSON['features'],
})

describe('zoneContains', () => {
  it('knows inside from outside', () => {
    expect(zoneContains(zone, 0.5, 0.5)).toBe(true)
    expect(zoneContains(zone, 1.5, 0.5)).toBe(false)
  })

  it('counts route points outside the zone', () => {
    expect(routePointsOutside(route([[0.2, 0.2], [0.8, 0.9]]), zone)).toBe(0)
    expect(routePointsOutside(route([[0.2, 0.2], [1.4, 0.5], [0.5, 1.6]]), zone)).toBe(2)
  })
})
