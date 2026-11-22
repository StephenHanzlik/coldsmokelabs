import type { Observation, Reflection, RouteGeoJSON, RouteLineFeature, RoutePosition, SnowProfileTest, Trip, TripRoute } from './types'
import { TETON_DRAWN, TETON_FIRST_TOP_INDEX, TETON_PLANNED, TETON_TEST_INDEX, TETON_TRACK } from './tetonRoute'
import { LOVELAND_PIT_INDEX, LOVELAND_PLANNED, LOVELAND_SHOULDER_INDEX, LOVELAND_TRACK } from './lovelandRoute'
import { DRAWN_ROUTE_NAME } from './drawnRoute'
import { BERTHOUD_AREA, BERTHOUD_CHECK_IN, BERTHOUD_DRAWN, BERTHOUD_PLANNED, BERTHOUD_TURNAROUND } from './berthoudRoute'
import { emptyPlanningForm, PlanningForm } from './planForm'
import { personalTestTrips } from './personalTestData'
import { TestTrip } from './testData'
import { RED_LADY_ID, redLadyTrip } from './demoRedLady'

// The demo's trips (api/demo.ts): the personal test account's plan and tour
// (a full plan, and a tour's field record), Red Lady Bowl, submitted, on a
// real track with its decision points (api/demoRedLady.ts), and a fourth, in
// Reflect with the reflection begun, so the trips list shows every phase.
// Every trip is on a fixed past day (DEMO_DAYS), so nothing in the demo reads
// as a forecast for a coming day.

export interface DemoSeed {
  trips: Trip[]
  observations: Observation[]
  tests: SnowProfileTest[]
  reflections: Reflection[]
  routes: TripRoute[]
  plans: { tripId: string; form: PlanningForm; savedAt: string; signedOffAt: string | null }[]
}

const REFLECT_ID = 'demo-trip-glory-bowl'
const TETON_START = Date.parse('2026-11-18T15:30:00Z') // 08:30 MST

// Teton Pass, toured, with the reflection half written: a route drawn in the
// Route planner, in the valley west of the pass (api/tetonRoute.ts), on a
// Moderate day with storm slabs everywhere.
function reflectTrip(): TestTrip {
  const at = (i: number) => new Date(TETON_START + TETON_TRACK[i][3] * 1000).toISOString()
  const line = (coordinates: RoutePosition[], properties: RouteLineFeature['properties']): RouteGeoJSON => ({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } }],
  })
  const planned = line(TETON_PLANNED, { name: DRAWN_ROUTE_NAME, drawn_points: TETON_DRAWN, elevation_source: 'terrain' })
  const recorded = line(
    TETON_TRACK.map(([lon, lat, ele]) => [lon, lat, ele] as RoutePosition),
    { name: 'Teton Pass', coordTimes: TETON_TRACK.map((_, i) => at(i)) },
  )
  const o = TETON_TRACK[TETON_FIRST_TOP_INDEX]
  const p = TETON_TRACK[TETON_TEST_INDEX]
  return {
    id: REFLECT_ID,
    owner_id: '',
    title: 'Teton Pass',
    state: 'WY',
    avalanche_center: 'btac',
    status: 'reflect',
    start_date: '2026-11-18',
    created_at: '2026-11-15T02:00:00Z',
    share: null,
    reflection: null,
    routes: [
      { id: 'demo-route-1', kind: 'planned', file_name: DRAWN_ROUTE_NAME, geojson: planned },
      { id: 'demo-route-2', kind: 'recorded', file_name: 'teton-pass-track.gpx', geojson: recorded },
    ],
    observations: [
      {
        id: 'demo-obs-1',
        trip_id: REFLECT_ID,
        created_by: '',
        observation_type: 'avalanche',
        observed_at: at(TETON_FIRST_TOP_INDEX),
        latitude: o[1],
        longitude: o[0],
        elevation_m: o[2],
        notes: 'Small natural in the new snow\nD1 on a steep road cut.',
        data: {},
        created_at: at(TETON_FIRST_TOP_INDEX),
        updated_at: at(TETON_FIRST_TOP_INDEX),
      },
    ],
    snow_tests: [
      {
        id: 'demo-test-1',
        trip_id: REFLECT_ID,
        observation_id: null,
        created_by: '',
        test_type: 'extended_column_test',
        recorded_at: at(TETON_TEST_INDEX),
        latitude: p[1],
        longitude: p[0],
        elevation_m: p[2],
        aspect: 'NE',
        slope_angle_deg: 26,
        results: { result: 'ECTN 12 down 25 cm' },
        notes: 'No propagation in the storm snow.',
        created_at: at(TETON_TEST_INDEX),
        updated_at: at(TETON_TEST_INDEX),
      },
    ],
    plan: {
      saved_at: '2026-11-17T03:00:00Z',
      signed_off_at: '2026-11-17T03:20:00Z',
      form: {
        ...emptyPlanningForm(),
        date: '2026-11-18',
        group: [{ name: 'Gnarls' }, { name: 'Riley' }],
        weather_factors: '14 in. new over two days. Light wind. Clearing in the morning.',
        forecast_danger: 2,
        avalanche_problems: [
          {
            problem_type: 'Storm slab',
            size: 'D1.5',
            cells: ['N:ALP', 'NE:ALP', 'E:ALP', 'SE:ALP', 'S:ALP', 'SW:ALP', 'W:ALP', 'NW:ALP', 'N:NTL', 'NE:NTL', 'E:NTL', 'SE:NTL', 'S:NTL', 'SW:NTL', 'W:NTL', 'NW:NTL', 'N:BTL', 'NE:BTL', 'E:BTL', 'SE:BTL', 'S:BTL', 'SW:BTL', 'W:BTL', 'NW:BTL'],
            terrain_features: 'Steep, open slopes',
            danger_trend_timing: 'Easing',
          },
        ],
        advisory_key_message: 'Storm slabs on all slopes. Keep to the trees and lower angles.',
        terrain_exposure: 'limited',
        avoid_areas: 'Steep road cuts and the open top of the bowl.',
        route: 'Up the road to the high point. Ski the bowl to the valley and skin back to the pass.',
        alternative_route: 'Back down the skin track.',
        turnaround_point: 'High point',
        turnaround_time: '10:30',
        turnaround_at: null,
        confidence_statement: 'Trees and lower angles. One at a time in the bowl.',
      },
    },
  }
}

// The demo keeps each trip short: no more than one of each kind of map item
// on a trip, and every kind somewhere across the four. The generated routes
// match no real line, so these trips are named for the pass only. The test
// account keeps the full trips.

// Berthoud Pass: a route drawn by hand in the Route planner, with its slope
// to avoid, turnaround, and one check-in (api/berthoudRoute.ts). Moderate,
// with one problem: wind slab above treeline on E and SE, away from the
// north-facing chute the route skis.
function demoPlanTrip(t: TestTrip): TestTrip {
  const planned: RouteGeoJSON = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: DRAWN_ROUTE_NAME, drawn_points: BERTHOUD_DRAWN, elevation_source: 'terrain' },
        geometry: { type: 'LineString', coordinates: BERTHOUD_PLANNED },
      },
    ],
  }
  const form = t.plan!.form
  return {
    ...t,
    title: 'Berthoud Pass',
    routes: t.routes.map((r) => ({ ...r, file_name: DRAWN_ROUTE_NAME, geojson: planned })),
    plan: {
      ...t.plan!,
      form: {
        ...form,
        forecast_danger: 2,
        avalanche_problems: [
          { problem_type: 'Wind slab', size: 'D1.5', cells: ['E:ALP', 'SE:ALP'], terrain_features: 'Below ridges, gullies', danger_trend_timing: 'Steady' },
        ],
        advisory_key_message: 'Wind slabs above treeline on east and southeast slopes.',
        route: 'Take the ridge up Mt. Russell and ski North Chute.',
        avoid_map_areas: [{ ...form.avoid_map_areas[0], title: 'Avoid', rings: [BERTHOUD_AREA] }],
        turnaround_at: BERTHOUD_TURNAROUND,
        check_ins: [{ id: '7e570008-0000-4000-8000-000000000101', title: 'Regroup', at: BERTHOUD_CHECK_IN }],
      },
    },
  }
}

// Loveland Pass: the usual ridge tour (api/lovelandRoute.ts), on a Low day
// with some avalanche terrain: a note on the scoured shoulder, a pit further
// west on the ridge, and no turnaround.
const LOVELAND_START = Date.parse('2026-11-14T15:05:00Z') // 08:05 MST

function demoTourTrip(t: TestTrip): TestTrip {
  const at = (i: number) => new Date(LOVELAND_START + LOVELAND_TRACK[i][3] * 1000).toISOString()
  const line = (coordinates: RoutePosition[], properties: RouteLineFeature['properties']): RouteGeoJSON => ({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } }],
  })
  const planned = line(LOVELAND_PLANNED, { name: 'Loveland Pass plan', elevation_source: 'terrain' })
  const recorded = line(
    LOVELAND_TRACK.map(([lon, lat, ele]) => [lon, lat, ele] as RoutePosition),
    { name: 'Loveland Pass', coordTimes: LOVELAND_TRACK.map((_, i) => at(i)) },
  )
  const pit = LOVELAND_TRACK[LOVELAND_PIT_INDEX]
  const shoulder = LOVELAND_TRACK[LOVELAND_SHOULDER_INDEX]
  const obs = t.observations.find((o) => o.observation_type === 'red_flag')!
  const test = t.snow_tests.find((x) => x.test_type === 'pit_profile')!
  const form = t.plan!.form
  return {
    ...t,
    title: 'Loveland Pass',
    routes: t.routes.map((r) =>
      r.kind === 'planned'
        ? { ...r, file_name: 'loveland-plan.gpx', geojson: planned }
        : { ...r, file_name: 'loveland-track.gpx', geojson: recorded },
    ),
    observations: [
      {
        ...obs,
        observation_type: 'terrain',
        observed_at: at(LOVELAND_SHOULDER_INDEX),
        created_at: at(LOVELAND_SHOULDER_INDEX),
        updated_at: at(LOVELAND_SHOULDER_INDEX),
        latitude: shoulder[1],
        longitude: shoulder[0],
        elevation_m: shoulder[2],
        notes: 'Ridge scoured\nSoft snow on the east face.',
      },
    ],
    snow_tests: [
      {
        ...test,
        recorded_at: at(LOVELAND_PIT_INDEX),
        created_at: at(LOVELAND_PIT_INDEX),
        updated_at: at(LOVELAND_PIT_INDEX),
        latitude: pit[1],
        longitude: pit[0],
        elevation_m: pit[2],
        aspect: 'NE',
        slope_angle_deg: 32,
        notes: 'Wind slab over facets on the November crust\nDug to the ground beside the test slope.',
        results: {
          profile: {
            version: 1,
            snow_depth_cm: 68,
            layers: [
              { top: 0, bottom: 14, hardness: 'F', grain_form: 'PPsd', grain_size_mm: 1, wetness: 'D', comment: 'New snow since Thursday' },
              { top: 14, bottom: 36, hardness: '1F', grain_form: 'RGwp', grain_size_mm: 0.5, wetness: 'D', comment: 'Wind slab' },
              { top: 36, bottom: 40, hardness: 'F+', grain_form: 'FC', grain_size_mm: 1.5, wetness: 'D', comment: 'Sits on the crust', concern: true },
              { top: 40, bottom: 43, hardness: 'K', grain_form: 'MFcr', comment: 'November crust' },
              { top: 43, bottom: 68, hardness: '4F', grain_form: 'DHcp', grain_size_mm: 3, wetness: 'D', comment: 'Early-season base, to the ground' },
            ],
          },
        },
      },
    ],
    plan: {
      ...t.plan!,
      form: {
        ...form,
        weather_factors: 'A few inches new on Thursday. Light wind since.',
        forecast_danger: 1,
        avalanche_problems: [
          { problem_type: 'Wind slab', size: 'D1', cells: ['N:ALP', 'NE:ALP', 'NW:ALP'], terrain_features: 'Below ridges', danger_trend_timing: 'Steady' },
          { problem_type: 'Persistent slab', size: 'D1.5', cells: ['N:ALP', 'NE:ALP', 'N:NTL'], terrain_features: 'Thin areas', danger_trend_timing: 'Steady' },
        ],
        advisory_key_message: 'Low danger. Small wind slabs up high. Facets on north slopes.',
        terrain_exposure: 'limited',
        avoid_areas: 'Cornices on the ridge.',
        route: 'Up the ridge from the pass. Ski the east face and the gully to the road.',
        alternative_route: 'Back down the ridge to the pass.',
        turnaround_point: '',
        turnaround_time: '',
        turnaround_at: null,
        confidence_statement: 'Good day for it. One at a time on the face.',
      },
    },
  }
}

const DAY_MS = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/

// Every date and timestamp in the seed, moved by whole days.
function shift<T>(value: T, days: number): T {
  if (typeof value === 'string' && ISO.test(value)) {
    const d = new Date(Date.parse(value.length === 10 ? `${value}T12:00:00Z` : value) + days * DAY_MS).toISOString()
    return (value.length === 10 ? d.slice(0, 10) : d) as T
  }
  if (Array.isArray(value)) return value.map((v) => shift(v, days)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shift(v, days)])) as T
  }
  return value
}

/** The demo's trips and everything on them, owned by `owner`. */
export function demoSeed(owner: string): DemoSeed {
  const [plan, tour] = personalTestTrips()
  // Each trip's day, Saturdays in the winter of 2025, oldest first, so the
  // sheet numbers (in the order trips were created) follow the days. All are
  // before the start of daylight saving time.
  const DEMO_DAYS: Record<string, string> = {
    [RED_LADY_ID]: '2025-01-18',
    [REFLECT_ID]: '2025-02-08',
    [tour.id]: '2025-02-22',
    [plan.id]: '2025-03-08',
  }
  const all: (TestTrip & { start_time?: string })[] = [demoPlanTrip(plan), demoTourTrip(tour), redLadyTrip(), reflectTrip()]
  const seed: DemoSeed = { trips: [], observations: [], tests: [], reflections: [], routes: [], plans: [] }
  for (const t of all) {
    seed.trips.push({
      id: t.id,
      owner_id: owner,
      title: t.title,
      state: t.state,
      avalanche_center: t.avalanche_center,
      avalanche_zone: null,
      state_other: null,
      status: t.status,
      start_date: t.start_date,
      start_time: t.start_time ?? '07:00',
      created_at: t.created_at,
      updated_at: t.created_at,
    })
    seed.observations.push(...t.observations.map((o) => ({ ...o, created_by: owner })))
    seed.tests.push(...t.snow_tests.map((x) => ({ ...x, created_by: owner })))
    seed.routes.push(
      ...t.routes.map((r) => ({ ...r, trip_id: t.id, elevation_lookup: null, created_at: t.created_at, updated_at: t.created_at })),
    )
    if (t.reflection) {
      seed.reflections.push({
        trip_id: t.id,
        summary: t.reflection.summary,
        lessons_learned: t.reflection.lessons_learned,
        decision_reflections: t.reflection.decision_reflections ?? [],
        submitted_at: t.reflection.submitted_at,
        created_at: t.reflection.submitted_at,
        updated_at: t.reflection.submitted_at,
      })
    }
    if (t.plan) seed.plans.push({ tripId: t.id, form: t.plan.form, savedAt: t.plan.saved_at, signedOffAt: t.plan.signed_off_at })
  }
  // The Reflect trip's reflection, begun: a summary, nothing more yet.
  seed.reflections.push({
    trip_id: REFLECT_ID,
    summary: 'Up the road to the high point, then the bowl and the valley. Deep snow, no cracking.',
    lessons_learned: null,
    decision_reflections: [],
    submitted_at: null,
    created_at: '2026-11-19T02:00:00Z',
    updated_at: '2026-11-19T02:00:00Z',
  })
  // Every date on a trip moves with its day, by whole days. Recorded tracks
  // carry their times (coordTimes), so routes move too.
  const offset = new Map(
    seed.trips.map((t) => [t.id, Math.round((Date.parse(DEMO_DAYS[t.id]) - Date.parse(t.start_date!)) / DAY_MS)]),
  )
  const move = <T>(id: string, x: T) => shift(x, offset.get(id) ?? 0)
  return {
    trips: seed.trips.map((t) => move(t.id, t)),
    observations: seed.observations.map((o) => move(o.trip_id, o)),
    tests: seed.tests.map((x) => move(x.trip_id, x)),
    reflections: seed.reflections.map((r) => move(r.trip_id, r)),
    routes: seed.routes.map((r) => move(r.trip_id, r)),
    plans: seed.plans.map((p) => move(p.tripId, p)),
  }
}
