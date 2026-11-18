import { describe, expect, it } from 'vitest'
import { formatRoute, parseRoute } from '../src/api/route'
import { routeForecastPoints } from '../src/api/routeForecast'
import { sampleRouteForecast } from '../src/api/sampleConditions'
import type { RouteGeoJSON } from '../src/api/types'

// The same route as the backend's TestRouteForecastPoints
// (internal/httpapi/route_forecast_test.go), so the two pickers agree: a
// flat 2D line, a waypoint, then a climb to 3,770 m and back down.
const ROUTE: RouteGeoJSON = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-107.03, 38.86], [-107.02, 38.86]] } },
    { type: 'Feature', properties: { name: 'camp' }, geometry: { type: 'Point', coordinates: [-107.02, 38.86] } },
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-107.02, 38.86, 2800], [-107.02, 38.87, 2900], [-107.02, 38.88, 3000], [-107.02, 38.89, 3500],
          [-107.02, 38.9, 3770], [-107.02, 38.91, 3200], [-107.02, 38.92, 2850],
        ],
      },
    },
  ],
}

describe('route forecast points', () => {
  it('picks what the backend picks', () => {
    const ps = routeForecastPoints(ROUTE)!
    expect(ps.map((p) => [p.role, p.latitude, p.elevation_ft])).toEqual([
      ['trailhead', 38.86, 9186],
      ['middle', 38.88, 9843],
      ['high_point', 38.9, 12369],
    ])
    expect(ps[0].distance_m).toBeGreaterThan(860)
    expect(ps[0].distance_m).toBeLessThan(875)
    expect(ps[1].distance_m - ps[0].distance_m).toBeGreaterThan(2220)
    expect(ps[1].distance_m - ps[0].distance_m).toBeLessThan(2228)
  })

  it('has nothing to pick on a route with no elevations', () => {
    expect(routeForecastPoints({ type: 'FeatureCollection', features: [ROUTE.features[0]] })).toBeNull()
  })

  it('mocks a forecast only within 16 days', () => {
    expect(sampleRouteForecast(ROUTE, null).status).toBe('ready')
    expect(sampleRouteForecast(ROUTE, '2000-01-01').status).toBe('past')
    const far = sampleRouteForecast(ROUTE, '2999-01-20')
    expect([far.status, far.available_from]).toEqual(['too_far', '2999-01-05'])
  })
})

describe('conditions routes', () => {
  it('round-trips, and old trip and weather links land on the page', () => {
    expect(parseRoute(formatRoute({ view: 'conditions' }))).toEqual({ view: 'conditions' })
    expect(parseRoute('#/conditions/abc-123')).toEqual({ view: 'conditions' })
    expect(parseRoute(formatRoute({ view: 'conditions', center: 'cbac' }))).toEqual({ view: 'conditions', center: 'cbac' })
    expect(parseRoute('#/weather')).toEqual({ view: 'conditions' })
  })
})
