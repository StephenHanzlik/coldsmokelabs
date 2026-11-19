import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatRoute, parseRoute } from '../src/api/route'
import { placeRoutePoints, plannerForecastQuery } from '../src/api/routeForecast'
import {
  PLANNER_KEY,
  clearPlannerDraft,
  emptyPlannerDraft,
  hasPlannerWork,
  loadPlannerDraft,
  localDay,
  placeOfRoute,
  savePlannerDraft,
  titleFromFile,
  tomorrow,
} from '../src/api/routePlanner'
import { normalizePlanningForm } from '../src/api/planForm'
import type { ForecastZones, RouteGeoJSON } from '../src/api/types'

// The Route planner's own parts: its addresses, the route it keeps in the
// browser, where a trip started from it is placed, and the forecast request
// the backend's parseRoutePoints reads.

const line = (coordinates: number[][]): RouteGeoJSON => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordinates as [number, number][] } }],
})

const BERTHOUD = line([[-105.78, 39.8], [-105.77, 39.81]])
const CRESTED_BUTTE = line([[-106.97, 38.9], [-106.96, 38.91]])
const MT_HOOD = line([[-121.7, 45.37], [-121.69, 45.38]])

describe('Route planner addresses', () => {
  it('reads and writes the planner, a trip’s route in it, and New trip with the route', () => {
    expect(parseRoute('#/route-planner')).toEqual({ view: 'route-planner' })
    expect(parseRoute('#/route-planner/7e57-trip')).toEqual({ view: 'route-planner', tripId: '7e57-trip' })
    expect(parseRoute('#/trips/new/route')).toEqual({ view: 'trips', sub: { kind: 'new', withRoute: true } })
    expect(parseRoute('#/trips/new')).toEqual({ view: 'trips', sub: { kind: 'new' } })
    expect(formatRoute({ view: 'route-planner' })).toBe('#/route-planner')
    expect(formatRoute({ view: 'route-planner', tripId: '7e57-trip' })).toBe('#/route-planner/7e57-trip')
    expect(formatRoute({ view: 'trips', sub: { kind: 'new', withRoute: true } })).toBe('#/trips/new/route')
  })
})

describe('placeOfRoute', () => {
  it('uses the zone polygon that holds the start', () => {
    const zones: ForecastZones = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Northwest Mountains', center: 'Crested Butte', center_id: 'CBAC', danger: '', danger_level: 0, color: '', stroke: '', timezone: '', start_date: null, end_date: null },
          geometry: { type: 'Polygon', coordinates: [[[-107.1, 38.8], [-106.8, 38.8], [-106.8, 39], [-107.1, 39], [-107.1, 38.8]]] },
        },
      ],
    }
    expect(placeOfRoute(CRESTED_BUTTE, zones, null)).toEqual({ state: 'CO', center: 'cbac' })
  })

  it('falls back on the centers’ boxes when only one points the way', () => {
    // Only Colorado's box holds Berthoud Pass.
    expect(placeOfRoute(BERTHOUD, null, null)).toEqual({ state: 'CO', center: 'caic' })
    // Crested Butte's box sits inside Colorado's: the local center.
    expect(placeOfRoute(CRESTED_BUTTE, null, null)).toEqual({ state: 'CO', center: 'cbac' })
  })

  it('leaves a center’s second state to the profile, or blank', () => {
    expect(placeOfRoute(MT_HOOD, null, 'OR')).toEqual({ state: 'OR', center: 'nwac' })
    expect(placeOfRoute(MT_HOOD, null, null)).toEqual({ state: '', center: '' })
    expect(placeOfRoute(MT_HOOD, null, 'CO')).toEqual({ state: '', center: '' })
  })

  it('places nothing without a line, or outside every center', () => {
    expect(placeOfRoute({ type: 'FeatureCollection', features: [] }, null, 'CO')).toEqual({ state: '', center: '' })
    expect(placeOfRoute(line([[-80, 35], [-80.01, 35.01]]), null, 'CO')).toEqual({ state: '', center: '' })
  })
})

describe('the planner’s stored work', () => {
  let store: Map<string, string>
  beforeEach(() => {
    store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const now = new Date(2026, 10, 19, 20, 0)

  const checkIn = { id: 'c1', title: 'Top of the trees', at: [-105.775, 39.805] as [number, number] }

  it('keeps one route with its areas and waypoints, and clears them', () => {
    expect(loadPlannerDraft(now)).toEqual(emptyPlannerDraft(now))
    savePlannerDraft({
      ...emptyPlannerDraft(now),
      geojson: BERTHOUD,
      file_name: 'Berthoud.gpx',
      day: '2026-11-21',
      turnaround: { at: [-105.77, 39.81], title: 'Second bench', time: '13:00' },
      check_ins: [checkIn],
    })
    expect(loadPlannerDraft(now)).toMatchObject({
      file_name: 'Berthoud.gpx',
      day: '2026-11-21',
      turnaround: { title: 'Second bench', time: '13:00' },
      check_ins: [checkIn],
    })
    clearPlannerDraft()
    expect(hasPlannerWork(loadPlannerDraft(now))).toBe(false)
  })

  it('keeps waypoints without a route, and lets go once nothing is left', () => {
    savePlannerDraft({ ...emptyPlannerDraft(now), check_ins: [checkIn] })
    expect(loadPlannerDraft(now)).toMatchObject({ geojson: null, check_ins: [checkIn] })
    savePlannerDraft(emptyPlannerDraft(now))
    expect(store.has(PLANNER_KEY)).toBe(false)
  })

  it('moves a day that has passed on to tomorrow', () => {
    expect(tomorrow(now)).toBe('2026-11-20')
    store.set(PLANNER_KEY, JSON.stringify({ geojson: BERTHOUD, file_name: 'x', day: '2026-11-02', saved_at: '' }))
    expect(loadPlannerDraft(now).day).toBe('2026-11-20')
    // Today still counts.
    store.set(PLANNER_KEY, JSON.stringify({ geojson: BERTHOUD, file_name: 'x', day: localDay(now), saved_at: '' }))
    expect(loadPlannerDraft(now).day).toBe('2026-11-19')
  })

  it('ignores what it can’t read', () => {
    store.set(PLANNER_KEY, '{not json')
    expect(loadPlannerDraft(now)).toEqual(emptyPlannerDraft(now))
    store.set(PLANNER_KEY, JSON.stringify({ geojson: { type: 'Feature' }, file_name: 'x', check_ins: [{ id: 1 }, checkIn] }))
    expect(loadPlannerDraft(now)).toMatchObject({ geojson: null, file_name: '', check_ins: [checkIn] })
  })
})

describe('the planner’s forecast request', () => {
  it('sends each point under its role, in metres, as the backend reads them', () => {
    const placed = placeRoutePoints(
      line([[-107.02, 38.86, 2800], [-107.02, 38.88, 3000], [-107.02, 38.9, 3770], [-107.02, 38.92, 2850]]),
    )!
    // Placed in whole feet, as the backend places a trip's points, so the
    // metres come back a hair off the file's.
    expect(plannerForecastQuery(placed, '2026-11-21')).toBe(
      'date=2026-11-21&trailhead=38.86000,-107.02000,2799.9&mid_route=38.88740,-107.02000,3285.1&high_point=38.90000,-107.02000,3770.1',
    )
    expect(placeRoutePoints(line([[-107.02, 38.86], [-107.02, 38.88]]))).toBeNull()
  })

  it('names a trip after its file', () => {
    expect(titleFromFile('Red_Lady_Bowl.gpx')).toBe('Red Lady Bowl')
    expect(titleFromFile('caltopo export.json')).toBe('caltopo export')
  })
})

describe('check-ins in the Plan form', () => {
  it('keeps well-formed check-ins and drops the rest', () => {
    const ok = { id: 'a', title: 'Saddle', at: [-106.9, 38.9] }
    const form = normalizePlanningForm({ check_ins: [ok, { id: 'b', title: 'x', at: [1] }, null, 'CHK-01'] })
    expect(form.check_ins).toEqual([ok])
    expect(normalizePlanningForm({}).check_ins).toEqual([])
  })
})
