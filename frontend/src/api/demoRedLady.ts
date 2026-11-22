import type { DecisionReflection, Observation, ObservationType, RouteGeoJSON, RoutePosition, SnowProfileTest, SnowTestType } from './types'
import { emptyPlanningForm } from './planForm'
import { TestTrip } from './testData'
import { RED_LADY_BOWL_AREA, RED_LADY_PLANNED, RED_LADY_TRACK } from './redLadyBowl'

// The demo's submitted trip, and its golden example: Red Lady Bowl on Mount
// Emmons, above Crested Butte. The track is a real one (the user's, recorded
// February 20, 2022, api/redLadyBowl.ts); the plan, the field record, and the
// reflection are written around it, and match the landing page's example
// (CBAC, Moderate, four people, the ECTP 14 on facets under a wind slab, and the
// upper bowl as the slope to avoid). Each entry sits on a vertex of the track
// at the time the track was there.
//
// The story: a clean plan with one condition (the bowl only if the test is
// clean), red flags on the way up, the condition talked away at the summit,
// shooting cracks on the first pitch, and a reflection that owns it. It shows
// what Reflect is for.

export const RED_LADY_ID = 'demo-trip-red-lady'
const DAY = '2026-11-08'
// The track's first point, moved to 08:02 MST on the trip's day. The real
// track started at 11:32; the plan's turnaround needs a morning start.
const START_MS = Date.parse(`${DAY}T15:02:35Z`)

type Point = [number, number, number, number]

const iso = (ms: number) => new Date(ms).toISOString()
const timeOf = (p: Point) => iso(START_MS + p[3] * 1000)

// The track vertex nearest a place, or nearest a time (minutes after the start).
const nearest = (lon: number, lat: number): Point =>
  RED_LADY_TRACK.reduce((best, p) => ((p[0] - lon) ** 2 + (p[1] - lat) ** 2 < (best[0] - lon) ** 2 + (best[1] - lat) ** 2 ? p : best))
const after = (minutes: number): Point => RED_LADY_TRACK.reduce((best, p) => (Math.abs(p[3] - minutes * 60) < Math.abs(best[3] - minutes * 60) ? p : best))
const checkIn = (minutes: number): [number, number] => {
  const p = after(minutes)
  return [p[0], p[1]]
}
const plannedNear = (lon: number, lat: number): [number, number] => {
  const p = RED_LADY_PLANNED.reduce((best, q) => ((q[0] - lon) ** 2 + (q[1] - lat) ** 2 < (best[0] - lon) ** 2 + (best[1] - lat) ** 2 ? q : best))
  return [p[0], p[1]]
}

// Two of the landing's pins (public/samples/red-lady-bowl-recorded.json's
// waypoints). The demo keeps one of each map item: one observation (the
// ridge), one test, and the plan's area, turnaround, and check-in. No field notes.
const PIT = nearest(-107.044899, 38.878942)
const RIDGE = nearest(-107.051075, 38.882858)

const plannedRoute: RouteGeoJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Red Lady Bowl plan', elevation_source: 'terrain' },
      geometry: { type: 'LineString', coordinates: RED_LADY_PLANNED as RoutePosition[] },
    },
  ],
}

const recordedRoute: RouteGeoJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Red Lady Bowl', coordTimes: RED_LADY_TRACK.map(timeOf) },
      geometry: { type: 'LineString', coordinates: RED_LADY_TRACK.map(([lon, lat, ele]) => [lon, lat, ele] as RoutePosition) },
    },
  ],
}

let obsN = 0
let testN = 0

function observation(p: Point | null, at: string, type: ObservationType, notes: string, data: Record<string, unknown> = {}): Observation {
  return {
    id: `demo-rl-obs-${++obsN}`,
    trip_id: RED_LADY_ID,
    created_by: '',
    observation_type: type,
    observed_at: at,
    latitude: p ? p[1] : null,
    longitude: p ? p[0] : null,
    elevation_m: p ? p[2] : null,
    notes,
    data,
    created_at: at,
    updated_at: at,
  }
}

const at = (p: Point, observation_type: ObservationType, notes: string) => observation(p, timeOf(p), observation_type, notes)
function snowTest(p: Point, laterMin: number, type: SnowTestType, notes: string, results: Record<string, unknown>): SnowProfileTest {
  const when = iso(START_MS + p[3] * 1000 + laterMin * 60_000)
  return {
    id: `demo-rl-test-${++testN}`,
    trip_id: RED_LADY_ID,
    observation_id: null,
    created_by: '',
    test_type: type,
    recorded_at: when,
    latitude: p[1],
    longitude: p[0],
    elevation_m: p[2],
    aspect: 'E',
    slope_angle_deg: 32,
    results,
    notes,
    created_at: when,
    updated_at: when,
  }
}

export function redLadyTrip(): TestTrip & { start_time: string } {
  obsN = 0
  testN = 0
  const ridge = at(RIDGE, 'terrain', 'Wind-loaded ridge\nPillows on the east side.')
  const observations = [ridge]

  const ect = snowTest(PIT, 0, 'extended_column_test', 'Propagated on the facets.', {
    result: 'ECTP 14 down 40 cm',
  })
  const tests = [ect]

  const decisions: DecisionReflection[] = [
    {
      id: 'demo-rl-decision-1',
      decision: 'Keep climbing after the ECTP',
      reflection:
        'The ridge was fine to climb. We should have ruled out the bowl here.',
      entry_ids: [ect.id],
    },
    {
      id: 'demo-rl-decision-2',
      decision: 'Ski the bowl’s edge',
      reflection:
        'The test was not clean, so the plan said no. The trees got us out. The ridge was the better choice.',
      entry_ids: [ridge.id],
    },
  ]

  const summitPlanned = RED_LADY_PLANNED.reduce((best, q) => (q[2] > best[2] ? q : best))

  return {
    id: RED_LADY_ID,
    owner_id: '',
    title: 'Red Lady Bowl',
    state: 'CO',
    avalanche_center: 'cbac',
    status: 'submitted',
    start_date: DAY,
    start_time: '08:00',
    created_at: '2026-11-05T02:00:00Z',
    share: null,
    reflection: {
      summary:
        'Ridge to the summit. Poor test. Skied the bowl’s edge anyway and got shooting cracks. Finished in the trees.',
      lessons_learned:
        'Make the descent call at the test and keep to it.',
      submitted_at: '2026-11-09T03:20:00Z',
      decision_reflections: decisions,
    },
    routes: [
      { id: 'demo-rl-route-1', kind: 'planned', file_name: 'red-lady-bowl-plan.gpx', geojson: plannedRoute },
      { id: 'demo-rl-route-2', kind: 'recorded', file_name: 'red-lady-bowl-track.gpx', geojson: recordedRoute },
    ],
    observations,
    snow_tests: tests,
    plan: {
      saved_at: '2026-11-07T03:00:00Z',
      signed_off_at: '2026-11-07T03:15:00Z',
      form: {
        ...emptyPlanningForm(),
        date: DAY,
        group: [{ name: 'Gnarls' }, { name: 'Sam' }, { name: 'Jordan' }, { name: 'Casey' }],
        group_notes: 'Goal is the summit. We ski the ridge if the bowl is not good.',
        weather_factors: '10 in. new, then strong W wind. Clear and cold.',
        forecast_danger: 2,
        avalanche_problems: [
          {
            problem_type: 'Wind slab',
            size: 'D1.5',
            cells: ['N:ALP', 'NE:ALP', 'E:ALP', 'NE:NTL', 'E:NTL'],
            terrain_features: 'Below ridges',
            danger_trend_timing: 'Improving',
          },
          {
            problem_type: 'Persistent slab',
            size: 'D2',
            cells: ['NW:NTL', 'N:NTL', 'N:BTL'],
            terrain_features: 'Thin areas',
            danger_trend_timing: 'Steady',
          },
        ],
        advisory_key_message:
          'Wind slabs on east slopes up high. Facets in thin areas.',
        terrain_exposure: 'limited',
        avoid_areas: 'Upper bowl.',
        avoid_map_areas: [{ id: '7e570007-0000-4000-8000-000000000301', title: 'Upper bowl', rings: [RED_LADY_BOWL_AREA] }],
        route: 'Ridge to the summit. Bowl’s edge only if the test is clean.',
        alternative_route: 'Ski the ridge.',
        turnaround_point: 'Summit',
        turnaround_time: '12:00',
        turnaround_at: [summitPlanned[0], summitPlanned[1]],
        check_ins: [
          // Between the pins, so no label hides another.
          { id: '7e570008-0000-4000-8000-000000000301', title: 'Look at the bowl', at: plannedNear(...checkIn((PIT[3] + RIDGE[3]) / 120)) },
        ],
        itinerary_shared_with: 'Pat, back by 2',
        gear_notes: 'Gnarls: first aid, sat messenger. Sam: repair kit.',
        confidence_statement: 'Ridge yes. Bowl only if the test is clean.',
      },
    },
  }
}
