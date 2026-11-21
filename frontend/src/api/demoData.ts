import type { Observation, Reflection, SnowProfileTest, Trip, TripRoute } from './types'
import { emptyPlanningForm, PlanningForm } from './planForm'
import { personalTestTrips, vertexAt } from './personalTestData'
import { SampleSite, sampleRoutes } from './sampleRoutes'
import { TestTrip } from './testData'

// The demo's trips (api/demo.ts): the personal test account's three (a full
// plan, a tour's field record, and a submitted trip with its decision points),
// and a fourth, in Reflect with the reflection begun, so the trips list shows
// every phase. Every date moves together so the planned trip is always the
// coming weekend's, whenever the demo is opened.

export interface DemoSeed {
  trips: Trip[]
  observations: Observation[]
  tests: SnowProfileTest[]
  reflections: Reflection[]
  routes: TripRoute[]
  plans: { tripId: string; form: PlanningForm; savedAt: string; signedOffAt: string | null }[]
}

const TETON: SampleSite = { id: 'mock-trip-teton', lat: 43.49, lng: -110.97, max_elevation_ft: 10086, status: 'reflect' }
const REFLECT_ID = 'demo-trip-glory-bowl'

// Teton Pass, toured, with the reflection half written.
function reflectTrip(): TestTrip {
  const routes = sampleRoutes(TETON)!
  const only = (r: typeof routes.planned) => ({ ...r, features: r.features.filter((f) => f.geometry.type === 'LineString') })
  const planned = only(routes.planned)
  const recorded = only(routes.recorded!)
  const at = (frac: number) => vertexAt(recorded, frac)
  const entry = (n: number, type: Observation['observation_type'], when: string, frac: number, notes: string): Observation => {
    const p = at(frac)
    return {
      id: `demo-obs-${n}`,
      trip_id: REFLECT_ID,
      created_by: '',
      observation_type: type,
      observed_at: when,
      latitude: p[1],
      longitude: p[0],
      elevation_m: p[2] != null ? Math.round(p[2]) : null,
      notes,
      data: {},
      created_at: when,
      updated_at: when,
    }
  }
  const turn = vertexAt(planned, 0.5)
  const p = at(0.38)
  return {
    id: REFLECT_ID,
    owner_id: '',
    title: 'Teton Pass — Glory Bowl',
    state: 'WY',
    avalanche_center: 'btac',
    status: 'reflect',
    start_date: '2026-11-18',
    created_at: '2026-11-15T02:00:00Z',
    share: null,
    reflection: null,
    routes: [
      { id: 'demo-route-1', kind: 'planned', file_name: 'glory-bowl-plan.gpx', geojson: planned },
      { id: 'demo-route-2', kind: 'recorded', file_name: 'glory-bowl-track.gpx', geojson: recorded },
    ],
    observations: [
      entry(1, 'weather', '2026-11-18T14:30:00Z', 0.03, 'Overcast, light S wind, −6 °C at the pass'),
      entry(2, 'terrain', '2026-11-18T15:20:00Z', 0.2, 'Cornices building along the Glory ridge\nSoft, about a metre out over the east face.'),
      entry(3, 'avalanche', '2026-11-18T15:55:00Z', 0.31, 'Small natural wind slab in Twin Slides\nD1, ran a few hundred feet. Looked a day old.'),
    ],
    snow_tests: [
      {
        id: 'demo-test-1',
        trip_id: REFLECT_ID,
        observation_id: null,
        created_by: '',
        test_type: 'extended_column_test',
        recorded_at: '2026-11-18T16:20:00Z',
        latitude: p[1],
        longitude: p[0],
        elevation_m: p[2] != null ? Math.round(p[2]) : null,
        aspect: 'E',
        slope_angle_deg: 31,
        results: { result: 'ECTN 22 down 30 cm' },
        notes: 'Broke but didn’t propagate, in the wind slab.',
        created_at: '2026-11-18T16:20:00Z',
        updated_at: '2026-11-18T16:20:00Z',
      },
    ],
    plan: {
      saved_at: '2026-11-17T03:00:00Z',
      signed_off_at: '2026-11-17T03:20:00Z',
      form: {
        ...emptyPlanningForm(),
        date: '2026-11-18',
        group: [{ name: 'Gnarls' }, { name: 'Riley' }],
        forecast_danger: 2,
        avalanche_problems: [
          { problem_type: 'Wind slab', size: 'D1', cells: ['NE:ALP', 'E:ALP', 'SE:ALP', 'E:NTL'], terrain_features: 'Below cornices, lee of the ridge', danger_trend_timing: 'Steady' },
        ],
        advisory_key_message: 'Shallow wind slabs below ridgelines on easterly aspects.',
        terrain_exposure: 'limited',
        route: 'Glory skin track to the summit, ski the south ridge.',
        alternative_route: 'Back down the skin track.',
        turnaround_point: 'Summit',
        turnaround_time: '11:30',
        turnaround_at: [turn[0], turn[1]],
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

// The planned trip's day in the data, and the one it moves to: the coming
// Saturday, at least two days out, so it's always ahead.
const PLAN_DAY = '2026-11-22'
export function demoOffsetDays(now = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  let target = today + 2 * DAY_MS
  while (new Date(target).getUTCDay() !== 6) target += DAY_MS
  return Math.round((target - Date.parse(`${PLAN_DAY}T00:00:00Z`)) / DAY_MS)
}

/** The demo's trips and everything on them, owned by `owner`, dated for now. */
export function demoSeed(owner: string, now = new Date()): DemoSeed {
  const all = [...personalTestTrips(), reflectTrip()]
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
      start_time: '07:00',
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
    summary: 'Toured Glory to the summit in flat light. Skipped Twin Slides after the small natural and skied the south ridge.',
    lessons_learned: null,
    decision_reflections: [],
    submitted_at: null,
    created_at: '2026-11-19T02:00:00Z',
    updated_at: '2026-11-19T02:00:00Z',
  })
  // Route geometry carries no dates, so shifting it is wasted work.
  const routes = seed.routes
  const moved = shift({ ...seed, routes: [] }, demoOffsetDays(now))
  return { ...moved, routes }
}
