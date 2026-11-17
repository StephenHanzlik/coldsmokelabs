import type { DecisionReflection, MapArea, Observation, ObservationType, RouteGeoJSON, SnowProfileTest, SnowTestType } from './types'
import { emptyPlanningForm, PlanningForm } from './planForm'
import { SampleSite, sampleRoutes } from './sampleRoutes'
import { TABLE, TestTrip, TestUser, testId } from './testData'

// TEST DATA. A personal test account you can sign in to, with one trip in
// each phase and every map filled in:
//   - Plan:    Berthoud Pass, a full plan with a slope to avoid and a
//              turnaround pin, on the planned route
//   - Tour:    Loveland Pass, a signed-off plan and the field record so far
//   - Reflect: Red Mountain Pass, every kind of observation and snow test,
//              decision points, and lessons learned
// Every pin sits exactly on a vertex of the line it's drawn over (the
// turnaround on the planned route, field entries on the recorded track);
// test/testSeed.test.ts checks that. Written to backend/db/seed/test_data.sql
// with the community test accounts. The password is never in the repo, only
// its Argon2id hash.

export const PERSONAL_TEST_ACCOUNT: TestUser = {
  id: testId(TABLE.user, 101),
  email: 'stephen.hanzlik@gmail.com',
  username: 'gnarls_von_powderborne',
  city: 'Golden',
  state: 'CO',
  created_at: '2025-12-01T17:00:00Z',
  password_hash: '$argon2id$v=19$m=19456,t=2,p=1$4JOTLjxoQGC/DHw2sTrNFA$6frrExISfbMVEFgkUSFgNCWsE1qu3CwfIEr9ZHxKliw',
}

const OWNER = PERSONAL_TEST_ACCOUNT.id
const AREA = 7

// The sample routes these trips borrow their shapes from (api/sampleRoutes.ts).
const BERTHOUD: SampleSite = { id: 'mock-trip-berthoud', lat: 39.8, lng: -105.78, max_elevation_ft: 11900, status: 'plan' }
const LOVELAND: SampleSite = { id: 'mock-trip-loveland', lat: 39.665, lng: -105.885, max_elevation_ft: 12450, status: 'tour' }
const RED_MOUNTAIN: SampleSite = { id: 'mock-trip-red-mountain', lat: 37.88, lng: -107.74, max_elevation_ft: 12100, status: 'submitted' }

type Position = [number, number, number?]

function line(route: RouteGeoJSON): Position[] {
  const f = route.features.find((x) => x.geometry.type === 'LineString')
  if (!f || f.geometry.type !== 'LineString') throw new Error('route has no line')
  return f.geometry.coordinates as Position[]
}

// The vertex this far (0 to 1) along a route's line: a point exactly on it.
export function vertexAt(route: RouteGeoJSON, frac: number): Position {
  const coords = line(route)
  return coords[Math.min(coords.length - 1, Math.max(0, Math.round(frac * (coords.length - 1))))]
}

// Only the line: the field record's own points are drawn as pins.
const lineOnly = (route: RouteGeoJSON): RouteGeoJSON => ({ ...route, features: route.features.filter((f) => f.geometry.type === 'LineString') })

// A slope to avoid: a four-sided area beside the route at frac, off to one
// side, drawn the way the Plan map stores it (a closed ring of [lon, lat]).
function slopeBeside(route: RouteGeoJSON, frac: number, n: number, title: string, dLon: number, dLat: number): MapArea {
  const [lon, lat] = vertexAt(route, frac)
  const cx = lon + dLon
  const cy = lat + dLat
  // About 1 km across: a whole slide path, start zone to runout.
  const ring: [number, number][] = [
    [cx - 0.0062, cy - 0.0034],
    [cx + 0.0048, cy - 0.0046],
    [cx + 0.0071, cy + 0.0031],
    [cx + 0.0012, cy + 0.0052],
    [cx - 0.0049, cy + 0.0044],
  ]
  ring.push(ring[0])
  // Six decimal places (about 10 cm): Terra Draw drops, without an error,
  // any area with more precision than it's set for.
  const round = (v: number) => Math.round(v * 1e6) / 1e6
  return { id: testId(AREA, n), title, rings: [ring.map(([x, y]) => [round(x), round(y)] as [number, number])] }
}

const checked = <K extends string>(rec: Record<K, unknown>, value: unknown) =>
  Object.fromEntries(Object.keys(rec).map((k) => [k, value])) as Record<K, never>

function fullPlan(base: Partial<PlanningForm>): PlanningForm {
  const form = emptyPlanningForm()
  form.group_checks = checked(form.group_checks, { checked: true, notes: '' })
  form.step_c_checks = checked(form.step_c_checks, true)
  form.gear = checked(form.gear, { checked: true, carried_by: '' })
  return { ...form, ...base }
}

let obsN = 100
let testN = 100

interface Entry {
  at: string
  frac: number
}

function observation(
  tripId: string,
  route: RouteGeoJSON | null,
  e: Entry & { type: ObservationType; notes: string; data: Record<string, unknown> },
): Observation {
  const p = route ? vertexAt(route, e.frac) : null
  return {
    id: testId(TABLE.observation, ++obsN),
    trip_id: tripId,
    created_by: OWNER,
    observation_type: e.type,
    observed_at: e.at,
    latitude: p ? p[1] : null,
    longitude: p ? p[0] : null,
    elevation_m: p && p[2] != null ? Math.round(p[2]) : null,
    notes: e.notes,
    data: e.data,
    created_at: e.at,
  }
}

// A field note (plan change or tactic): a moment, not a place, so no point.
const note = (tripId: string, at: string, kind: 'plan_change' | 'tactic', notes: string) =>
  observation(tripId, null, { at, frac: 0, type: 'general', notes, data: { kind } })

function snowTest(
  tripId: string,
  route: RouteGeoJSON,
  e: Entry & { type: SnowTestType; aspect: string; slope: number; notes: string | null; results: Record<string, unknown> },
): SnowProfileTest {
  const p = vertexAt(route, e.frac)
  return {
    id: testId(TABLE.test, ++testN),
    trip_id: tripId,
    observation_id: null,
    created_by: OWNER,
    test_type: e.type,
    recorded_at: e.at,
    latitude: p[1],
    longitude: p[0],
    elevation_m: p[2] != null ? Math.round(p[2]) : null,
    aspect: e.aspect,
    slope_angle_deg: e.slope,
    results: e.results,
    notes: e.notes,
    created_at: e.at,
  }
}

const GROUP = [
  { name: 'Gnarls', contact: '555-0101', emergency_contact: 'Pat · 555-0140' },
  { name: 'Sam', contact: '555-0132', emergency_contact: 'Alex · 555-0177' },
  { name: 'Jordan', contact: '555-0148', emergency_contact: 'Riley · 555-0109' },
]

// --- Plan: Berthoud Pass ------------------------------------------------------

function planTrip(): TestTrip {
  const id = testId(TABLE.trip, 101)
  const planned = sampleRoutes(BERTHOUD)!.planned
  const turn = vertexAt(planned, 0.42)
  return {
    id,
    owner_id: OWNER,
    title: 'Berthoud Pass — Current Creek',
    state: 'CO',
    avalanche_center: 'caic',
    status: 'plan',
    start_date: '2026-11-22',
    end_date: '2026-11-22',
    created_at: '2026-11-13T02:45:00Z',
    share: null,
    reflection: null,
    routes: [{ id: testId(TABLE.route, 101), kind: 'planned', file_name: 'current-creek-plan.gpx', geojson: planned }],
    observations: [],
    snow_tests: [],
    plan: {
      saved_at: '2026-11-14T04:14:00Z',
      signed_off_at: null,
      form: fullPlan({
        date: '2026-11-22',
        group: [...GROUP, { name: 'Casey', contact: '555-0161', emergency_contact: 'Morgan · 555-0120' }],
        weather_factors: '8–12 in. new since Thursday. W–NW winds 20–30 mph at ridgetop Friday night, easing Saturday afternoon. Highs in the low 20s.',
        avalanche_problems: [
          {
            problem_type: 'Wind slab',
            size: 'D1.5–2',
            cells: ['N:ALP', 'NE:ALP', 'E:ALP', 'NE:NTL', 'E:NTL'],
            terrain_features: 'Lee of ridgelines, cross-loaded gullies',
            danger_trend_timing: 'Rising with Friday’s wind',
          },
          {
            problem_type: 'Persistent slab',
            size: 'D2',
            cells: ['NW:NTL', 'N:NTL', 'NE:NTL', 'N:BTL'],
            terrain_features: 'Shallow, rocky areas near treeline',
            danger_trend_timing: 'Steady; slow to heal',
          },
        ],
        advisory_key_message: 'Two natural D2 avalanches on N aspects near treeline Tuesday. Avoid wind-loaded slopes steeper than 35°.',
        terrain_mindset: 'limit_exposure',
        avoid_areas: 'The NE-facing slide path below the ridge, loaded by Friday’s wind.',
        avoid_map_areas: [slopeBeside(planned, 0.55, 1, 'NE slide path below the ridge (wind slab)', 0.0105, 0.0015)],
        route: 'Skin the Current Creek trail to the second bench, then the low-angle ridge to the knob. Check in at the first bench.',
        alternative_route: 'Lap the trees below the first bench if the ridge is loaded.',
        turnaround_point: 'Second bench',
        turnaround_time: '12:30',
        turnaround_at: [turn[0], turn[1]],
        itinerary_shared_with: 'Pat (555-0140), back by 4 p.m.',
        confidence_statement: 'Confident in the plan as long as we keep off loaded slopes above the second bench.',
      }),
    },
  }
}

// --- Tour: Loveland Pass --------------------------------------------------------

function tourTrip(): TestTrip {
  const id = testId(TABLE.trip, 102)
  const routes = sampleRoutes(LOVELAND)!
  const recorded = lineOnly(routes.recorded!)
  const turn = vertexAt(routes.planned, 0.45)
  return {
    id,
    owner_id: OWNER,
    title: 'Loveland Pass — Dry Gulch',
    state: 'CO',
    avalanche_center: 'caic',
    status: 'tour',
    start_date: '2026-11-14',
    end_date: '2026-11-14',
    created_at: '2026-11-10T03:00:00Z',
    share: null,
    reflection: null,
    routes: [
      { id: testId(TABLE.route, 102), kind: 'planned', file_name: 'dry-gulch-plan.gpx', geojson: lineOnly(routes.planned) },
      { id: testId(TABLE.route, 103), kind: 'recorded', file_name: 'dry-gulch-track.gpx', geojson: recorded },
    ],
    observations: [
      observation(id, recorded, {
        at: '2026-11-14T15:40:00Z',
        frac: 0.04,
        type: 'weather',
        notes: 'Light snow, W wind moving snow at ridgetop',
        data: { location_name: 'Trailhead, 11,990 ft', relevance: 'Active loading on east-facing slopes through the morning.' },
      }),
      observation(id, recorded, {
        at: '2026-11-14T16:30:00Z',
        frac: 0.18,
        type: 'terrain',
        notes: 'Old avalanche debris in the Dry Gulch runout\nBuried but still lumpy under the new snow.',
        data: { location_name: 'Dry Gulch runout', relevance: 'The gully above has run this season. We crossed one at a time.' },
      }),
      observation(id, recorded, {
        at: '2026-11-14T17:42:00Z',
        frac: 0.34,
        type: 'red_flag',
        notes: 'Shooting cracks on a wind-loaded rollover',
        data: { location_name: 'Below the ridge, NE side of Dry Gulch, about 11,400 ft', relevance: 'Matches the wind slab problem. We avoided similar slopes for the rest of the day.' },
      }),
    ],
    snow_tests: [
      snowTest(id, recorded, {
        at: '2026-11-14T18:05:00Z',
        frac: 0.42,
        type: 'pit_profile',
        aspect: 'NE',
        slope: 32,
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
          location_name: 'Test slope above the first bench',
          relevance: 'A stiff slab over weak facets on a crust: the structure for the persistent slab problem.',
        },
      }),
      snowTest(id, recorded, {
        at: '2026-11-14T18:20:00Z',
        frac: 0.44,
        type: 'extended_column_test',
        aspect: 'NE',
        slope: 32,
        notes: 'Clean, planar failure on facets above the November crust.',
        results: { result: 'ECTP 14 down 40 cm', location_name: 'Test slope above the first bench', relevance: 'Propagation on the early-season facets.' },
      }),
    ],
    plan: {
      saved_at: '2026-11-13T03:00:00Z',
      signed_off_at: '2026-11-13T03:05:00Z',
      form: fullPlan({
        date: '2026-11-14',
        group: GROUP,
        weather_factors: 'A few inches new Thursday, W winds 25 mph at ridgetop.',
        avalanche_problems: [
          { problem_type: 'Wind slab', size: 'D1.5', cells: ['NE:ALP', 'E:ALP', 'SE:ALP', 'E:NTL'], terrain_features: 'Lee of the Divide', danger_trend_timing: 'Steady' },
          { problem_type: 'Persistent slab', size: 'D2', cells: ['N:NTL', 'NE:NTL', 'N:BTL'], terrain_features: 'Thin, rocky slopes', danger_trend_timing: 'Steady' },
        ],
        advisory_key_message: 'Wind slabs on east aspects near and above treeline; facets near the ground in thin areas.',
        terrain_mindset: 'keep_it_simple',
        avoid_areas: 'East-facing slopes off the ridge.',
        route: 'Up Dry Gulch to the first bench, then the ridge if the pit looks good.',
        alternative_route: 'Ski the treed rib back to the road.',
        turnaround_point: 'Second bench',
        turnaround_time: '13:00',
        turnaround_at: [turn[0], turn[1]],
        itinerary_shared_with: 'Pat, back by 3 p.m.',
        confidence_statement: 'Keep it simple: treed terrain unless the tests say otherwise.',
      }),
    },
  }
}

// --- Reflect: Red Mountain Pass -------------------------------------------------

function reflectTrip(): TestTrip {
  const id = testId(TABLE.trip, 103)
  const routes = sampleRoutes(RED_MOUNTAIN)!
  const recorded = lineOnly(routes.recorded!)
  const planned = lineOnly(routes.planned)
  const turn = vertexAt(planned, 0.48)
  const o = (e: Parameters<typeof observation>[2]) => observation(id, recorded, e)

  const observations = [
    o({ at: '2026-11-08T14:40:00Z', frac: 0.03, type: 'weather', notes: 'Clear and calm, −8 °C at the trailhead', data: { location_name: 'Hayden trailhead, 10,200 ft', relevance: 'Cold and clear: the surface stayed dry all morning.' } }),
    o({ at: '2026-11-08T15:30:00Z', frac: 0.16, type: 'terrain', notes: 'Wind-scoured ridge, fresh pillows on the east side', data: { location_name: 'Lower ridge, 10,900 ft', relevance: 'Loading on east aspects, as forecast.' } }),
    o({ at: '2026-11-08T16:10:00Z', frac: 0.27, type: 'avalanche', notes: 'Recent D2 natural on a NE-facing gully across the drainage\nCrown about 60 cm, ran to the flats.', data: { location_name: 'Seen from the lower ridge', relevance: 'A persistent slab avalanche on the aspect we planned to avoid.' } }),
    o({ at: '2026-11-08T16:25:00Z', frac: 0.31, type: 'red_flag', notes: 'Whumpf in thin snow on the skin track', data: { location_name: 'Skin track, NE side of the ridge, 11,200 ft', relevance: 'Collapsing means the buried facets are reactive.' } }),
    o({ at: '2026-11-08T18:00:00Z', frac: 0.5, type: 'general', notes: 'Group check-in at the high point\nEveryone warm and moving well. Agreed on the east trees.', data: { location_name: 'High point, 12,050 ft' } }),
  ]
  const tests = [
    snowTest(id, recorded, { at: '2026-11-08T16:50:00Z', frac: 0.37, type: 'compression_test', aspect: 'NE', slope: 30, notes: 'Sudden planar result on facets.', results: { result: 'CT 13 Q2 down 35 cm', location_name: 'Test slope below the bench, 11,400 ft', relevance: 'Moderate force on the persistent layer.' } }),
    snowTest(id, recorded, {
      at: '2026-11-08T17:05:00Z',
      frac: 0.4,
      type: 'pit_profile',
      aspect: 'NE',
      slope: 30,
      notes: 'Slab over facets above the October crust',
      results: {
        profile: {
          version: 1,
          snow_depth_cm: 82,
          layers: [
            { top: 0, bottom: 20, hardness: 'F', grain_form: 'PPgp', grain_size_mm: 1, wetness: 'D', comment: 'Storm snow' },
            { top: 20, bottom: 35, hardness: '4F', grain_form: 'RGwp', grain_size_mm: 0.5, wetness: 'D', comment: 'Wind slab' },
            { top: 35, bottom: 40, hardness: 'F', grain_form: 'FCso', grain_size_mm: 2, wetness: 'D', comment: 'Failed in the CT and ECT', concern: true },
            { top: 40, bottom: 43, hardness: 'K', grain_form: 'MFcr', comment: 'October crust' },
            { top: 43, bottom: 82, hardness: '1F', grain_form: 'DHcp', grain_size_mm: 3, wetness: 'D' },
          ],
        },
        location_name: 'Test slope below the bench, 11,400 ft',
        relevance: 'The structure behind the avalanche across the drainage.',
      },
    }),
    snowTest(id, recorded, { at: '2026-11-08T17:20:00Z', frac: 0.41, type: 'extended_column_test', aspect: 'NE', slope: 30, notes: 'Propagated across the column on tap 16.', results: { result: 'ECTP 16 down 35 cm', location_name: 'Test slope below the bench, 11,400 ft', relevance: 'Propagation: this layer can produce a slab avalanche.' } }),
    snowTest(id, recorded, { at: '2026-11-08T17:35:00Z', frac: 0.43, type: 'propagation_saw_test', aspect: 'NE', slope: 30, notes: 'Crack ran to the end of the column.', results: { result: 'PST 40/100 End', location_name: 'Test slope below the bench, 11,400 ft', relevance: 'Confirms propagation with a short cut.' } }),
  ]
  const planChange = note(id, '2026-11-08T18:10:00Z', 'plan_change', 'Skipped the NE bowl\nSkied the east trees back to the trailhead instead.')
  const tactic = note(id, '2026-11-08T18:25:00Z', 'tactic', 'Skied one at a time between islands of safety\nRegrouped below the big spruces each pitch.')
  observations.push(planChange, tactic)

  const reflections: DecisionReflection[] = [
    {
      id: testId(TABLE.reflection, 201),
      decision: 'Dig a pit before committing to the ridge',
      reflection: 'The avalanche across the drainage and the whumpf made it worth the stop. The CT and ECT both found the facets at 35 cm.',
      entry_ids: [observations[2].id, observations[3].id, tests[0].id, tests[2].id],
    },
    {
      id: testId(TABLE.reflection, 202),
      decision: 'Skip the NE bowl and ski the east trees',
      reflection: 'Right call. The bowl matched every sign we saw; the trees skied well and kept us out of avalanche terrain.',
      entry_ids: [planChange.id, tactic.id],
    },
  ]

  return {
    id,
    owner_id: OWNER,
    title: 'Red Mountain Pass — Hayden',
    state: 'CO',
    avalanche_center: 'caic',
    status: 'submitted',
    start_date: '2026-11-08',
    end_date: '2026-11-08',
    created_at: '2026-11-04T02:10:00Z',
    share: null,
    reflection: {
      id: testId(TABLE.reflection, 101),
      summary: 'Toured Hayden to the ridge. Found reactive facets above the October crust, skipped the NE bowl, and skied the east trees.',
      lessons_learned: 'Recent avalanches and whumpfs on our aspect were enough to change the plan before the pit confirmed it. Keep the alternative route ready.',
      submitted_at: '2026-11-09T03:20:00Z',
      decision_reflections: reflections,
    },
    routes: [
      { id: testId(TABLE.route, 104), kind: 'planned', file_name: 'hayden-plan.gpx', geojson: planned },
      { id: testId(TABLE.route, 105), kind: 'recorded', file_name: 'hayden-track.gpx', geojson: recorded },
    ],
    observations,
    snow_tests: tests,
    plan: {
      saved_at: '2026-11-07T03:00:00Z',
      signed_off_at: '2026-11-07T03:10:00Z',
      form: fullPlan({
        date: '2026-11-08',
        group: GROUP,
        weather_factors: 'Clear and cold after Wednesday’s storm. Light NW winds.',
        avalanche_problems: [
          { problem_type: 'Persistent slab', size: 'D2', cells: ['NW:NTL', 'N:NTL', 'NE:NTL', 'N:ALP', 'NE:ALP'], terrain_features: 'Shallow, rocky slopes', danger_trend_timing: 'Steady' },
          { problem_type: 'Wind slab', size: 'D1.5', cells: ['NE:ALP', 'E:ALP', 'SE:ALP'], terrain_features: 'Lee of the ridge', danger_trend_timing: 'Easing' },
        ],
        advisory_key_message: 'Facets above the October crust are producing avalanches on northerly aspects near and above treeline.',
        terrain_mindset: 'limit_exposure',
        avoid_areas: 'The NE bowl off the ridge.',
        avoid_map_areas: [slopeBeside(planned, 0.62, 2, 'NE bowl off the ridge (persistent slab)', 0.0095, 0.0025)],
        route: 'Skin Hayden’s west ridge to the high point; ski the NE bowl only if the pit is clean.',
        alternative_route: 'East trees back to the trailhead.',
        turnaround_point: 'High point',
        turnaround_time: '12:00',
        turnaround_at: [turn[0], turn[1]],
        itinerary_shared_with: 'Pat, back by 2 p.m.',
        confidence_statement: 'Confident with the east trees as the fallback.',
      }),
    },
  }
}

let cached: TestTrip[] | null = null

export function personalTestTrips(): TestTrip[] {
  if (!cached) {
    obsN = 100
    testN = 100
    cached = [planTrip(), tourTrip(), reflectTrip()]
  }
  return cached
}
