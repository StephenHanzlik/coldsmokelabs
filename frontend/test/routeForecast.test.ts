import { describe, expect, it } from 'vitest'
import { formatRoute, parseRoute } from '../src/api/route'
import { midPoint, routeEnds, routeSamples } from '../src/api/routeForecast'
import { sampleRouteForecast } from '../src/api/sampleConditions'
import type { RouteGeoJSON } from '../src/api/types'

// The same route and cases as the backend's TestRouteEnds and TestMidPoint
// (internal/httpapi/route_forecast_test.go), so the two copies place the
// points alike: a flat 2D line, a waypoint, then a climb
// from 2,800 m to 3,770 m and back down to 2,850 m.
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

const FT = 3.28084

describe('route forecast bands', () => {
  const samples = routeSamples(ROUTE)

  it('places the trailhead and summit where the backend does', () => {
    expect(samples).toHaveLength(7)
    const [th, top] = routeEnds(samples)
    expect([th, top].map((p) => [p.role, p.latitude, p.elevation_ft])).toEqual([
      ['trailhead', 38.86, 9186],
      ['high_point', 38.9, 12369],
    ])
    expect(th.distance_m).toBeGreaterThan(860)
    expect(th.distance_m).toBeLessThan(875)
    expect(top.distance_m! - th.distance_m!).toBeGreaterThan(4440)
    expect(top.distance_m! - th.distance_m!).toBeLessThan(4456)
  })

  it('places mid-route halfway up, where the route first reaches it', () => {
    const [th, top] = routeEnds(samples)
    const mid = midPoint(samples, th, top)
    expect([mid.role, mid.elevation_ft]).toEqual(['mid_route', 10778])
    expect(mid.latitude).toBeGreaterThan(38.8856)
    expect(mid.latitude).toBeLessThan(38.8858)
    expect(mid.distance_m! - th.distance_m!).toBeGreaterThan(2850)
    expect(mid.distance_m! - th.distance_m!).toBeLessThan(2866)
  })

  it('finds mid-route on the climb of a route that drops first, and at the trailhead of a flat one', () => {
    const dip = [
      { lon: -107, lat: 38.86, eleM: 3000, distM: 0 },
      { lon: -107, lat: 38.87, eleM: 2600, distM: 1000 },
      { lon: -107, lat: 38.88, eleM: 3400, distM: 2000 },
    ]
    const [dth, dtop] = routeEnds(dip)
    const p = midPoint(dip, dth, dtop)
    expect([p.elevation_ft, p.distance_m]).toEqual([10499, 1750])
    const flat = [
      { lon: -107, lat: 38.86, eleM: 3000, distM: 0 },
      { lon: -107, lat: 38.87, eleM: 3000, distM: 1000 },
    ]
    const [fth, ftop] = routeEnds(flat)
    expect(midPoint(flat, fth, ftop).distance_m).toBe(0)
  })

  it('has nothing to place on a route with no elevations', () => {
    expect(routeSamples({ type: 'FeatureCollection', features: [ROUTE.features[0]] })).toEqual([])
  })

  it('mocks a forecast only within 16 days, with 144 hours at each point once ready', () => {
    const ready = sampleRouteForecast(ROUTE, null)
    expect(ready.status).toBe('ready')
    expect(ready.points.map((p) => p.role)).toEqual(['trailhead', 'mid_route', 'high_point'])
    expect(ready.points.map((p) => p.forecast?.hourly.time.length)).toEqual([144, 144, 144])
    expect(sampleRouteForecast(ROUTE, '2000-01-01').status).toBe('past')
    const far = sampleRouteForecast(ROUTE, '2999-01-20')
    expect([far.status, far.available_from, far.points.length]).toEqual(['too_far', '2999-01-05', 3])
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
