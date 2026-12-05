import { MOCK_RUN_MS, sampleRunout } from './sampleVertex'
import { demoRunout } from './demoVertex'
import type { Api } from './client'
import type { PlanCheckFinding, CommunityTripRow, VertexRunRequest, Reflection, Observation, Profile, SnowProfileTest, Trip, TripRoute, TripShare, ForecastZones, Place } from './types'
import { emptyPlanningForm, PlanningForm } from './planForm'
import { hasPlanDraft, loadPlanDraft, savePlanDraft } from './planStore'
import { fromCommunityRow } from './community'
import { testCommunityRows, testPublicProfile } from './testData'
import { SampleSite, sampleRoutes, sampleTrackPoint } from './sampleRoutes'
import { centersIn, defaultCenter } from './avalancheCenters'
import { MAX_TRIP_TITLE } from './records'
import { sampleCenterZones, sampleHome, samplePointForecast, sampleRoadWeather, sampleRouteForecast, sampleSnotel } from './sampleConditions'
import { IS_DEMO, clearDemo, demoKey, leaveDemo } from './demo'
import { demoSeed } from './demoData'
import { zonesOfCenter } from './centerForecast'

// In-browser stand-in for the REST API, used by `npm run dev:mock` so the
// frontend can be iterated on without the backend. Data is sample data and
// persists in localStorage until "coldsmokelabs.mock.v3" is cleared. A store
// in an older shape is simply left behind: bump the version when the shape
// changes, rather than upgrading old stores.

const USER = '00000000-0000-0000-0000-000000000001'
// The demo keeps its own database, under its own key (api/demo.ts).
const STORE_KEY = IS_DEMO ? demoKey('coldsmokelabs.db.v3') : 'coldsmokelabs.mock.v3'

interface Db {
  trips: Trip[]
  observations: Observation[]
  tests: SnowProfileTest[]
  reflections: Reflection[]
  routes: TripRoute[]
  // Your trips shared to the Community tab, numbered after the test data's.
  shares: (TripShare & { trip_id: string; number: number })[]
}

// Where each sample trip is, for its generated planned route and recorded
// track (api/sampleRoutes.ts).
const SAMPLE_SITES: (SampleSite & { file: string })[] = [
  { id: 'mock-trip-snoqualmie', lat: 47.445, lng: -121.43, max_elevation_ft: 4700, status: 'submitted', file: 'source-lake' },
  { id: 'mock-trip-red-mountain', lat: 37.88, lng: -107.74, max_elevation_ft: 12100, status: 'submitted', file: 'hayden' },
  { id: 'mock-trip-teton', lat: 43.49, lng: -110.97, max_elevation_ft: 10086, status: 'submitted', file: 'glory-bowl' },
  { id: 'mock-trip-loveland', lat: 39.665, lng: -105.885, max_elevation_ft: 12450, status: 'tour', file: 'dry-gulch' },
  { id: 'mock-trip-berthoud', lat: 39.8, lng: -105.78, max_elevation_ft: 11900, status: 'plan', file: 'current-creek' },
]

// The sample trips' generated planned routes and recorded tracks.
function sampleTripRoutes(): TripRoute[] {
  const now = nowIso()
  return SAMPLE_SITES.flatMap((site) => {
    const routes = sampleRoutes(site)
    if (!routes) return []
    const out: TripRoute[] = [
      { id: uid(), trip_id: site.id, kind: 'planned', file_name: `${site.file}-plan.gpx`, geojson: routes.planned, elevation_lookup: null, created_at: now, updated_at: now },
    ]
    if (routes.recorded) {
      out.push({ id: uid(), trip_id: site.id, kind: 'recorded', file_name: `${site.file}-track.gpx`, geojson: routes.recorded, elevation_lookup: null, created_at: now, updated_at: now })
    }
    return out
  })
}

// The sample Tour trip's entries, by when they happened, and how far along
// its recorded track each was (the field note has no point).
const LOVELAND = 'mock-trip-loveland'
const LOVELAND_PLACES: Record<string, number> = {
  '2026-11-08T15:40:00Z': 0.01, // OBS-01, weather at the trailhead
  '2026-11-08T17:42:00Z': 0.2, // OBS-02, shooting cracks
  '2026-11-08T18:05:00Z': 0.36, // PIT-01
  '2026-11-08T18:20:00Z': 0.44, // TEST-01, ECTP 14
}
// Field record waypoints the generated tracks carry (api/sampleRoutes.ts).
const BAKED_ENTRY = /^(OBS|PIT|TEST)-\d/

// Puts the sample Tour trip's entries on its map: each gets a point on the
// recorded track, and the track loses the waypoints that stood in for them.
function placeSampleEntries(db: Db): Db {
  const site = SAMPLE_SITES.find((s) => s.id === LOVELAND)!
  const place = <T extends { trip_id: string; latitude: number | null; longitude: number | null }>(row: T, at: string): T => {
    const frac = row.trip_id === LOVELAND && row.latitude === null ? LOVELAND_PLACES[new Date(at).toISOString().replace('.000', '')] : undefined
    const point = frac === undefined ? null : sampleTrackPoint(site, frac)
    return point ? { ...row, longitude: point[0], latitude: point[1] } : row
  }
  return {
    ...db,
    observations: db.observations.map((o) => place(o, o.observed_at)),
    tests: db.tests.map((t) => place(t, t.recorded_at)),
    routes: db.routes.map((r) =>
      r.trip_id === LOVELAND && r.kind === 'recorded'
        ? {
            ...r,
            geojson: {
              ...r.geojson,
              features: r.geojson.features.filter((f) => !(f.geometry.type === 'Point' && BAKED_ENTRY.test(String(f.properties.name ?? '')))),
            },
          }
        : r,
    ),
  }
}

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Math.random().toString(36).slice(2)}-${Date.now()}`

const nowIso = () => new Date().toISOString()

// Mock mode's zones. CAIC's are the real outlines and colors from the feed
// (public/samples/caic-zones.json), with the ratings dated around now; the
// other centers get made-up zones (sampleConditions.ts).
async function mockCenterZones(centerId: string) {
  if (centerId.toLowerCase() !== 'caic') return delay(sampleCenterZones(centerId), 400)
  try {
    const res = await fetch('/samples/caic-zones.json')
    const fc = (await res.json()) as ForecastZones
    const now = Date.now()
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString().slice(0, 19)
    const features = fc.features.map((f) => ({
      ...f,
      properties: { ...f.properties, timezone: 'America/Denver', start_date: at(-3), end_date: at(21), warning: null },
    }))
    return delay({ type: 'FeatureCollection', features } as ForecastZones, 400)
  } catch {
    return delay(sampleCenterZones(centerId), 400)
  }
}

function trip(id: string, title: string, state: string, date: string, status: Trip['status'], created: string): Trip {
  return {
    id,
    owner_id: USER,
    title,
    state,
    avalanche_center: defaultCenter(state),
    avalanche_zone: null,
    state_other: null,
    status,
    start_date: date,
    start_time: null,
    created_at: created,
    updated_at: created,
  }
}

function obs(trip_id: string, type: Observation['observation_type'], at: string, notes: string, data: object): Observation {
  return {
    id: uid(),
    trip_id,
    created_by: USER,
    observation_type: type,
    observed_at: at,
    latitude: null,
    longitude: null,
    elevation_m: null,
    notes,
    data,
    created_at: at,
    updated_at: at,
  }
}

function seed(): Db {
  const t1 = 'mock-trip-snoqualmie'
  const t2 = 'mock-trip-red-mountain'
  const t3 = 'mock-trip-teton'
  const t4 = 'mock-trip-loveland'
  const t5 = 'mock-trip-berthoud'
  const trips = [
    trip(t1, 'Snoqualmie Pass — Source Lake', 'WA', '2026-02-02', 'submitted', '2026-01-28T19:00:00Z'),
    trip(t2, 'Red Mountain Pass — Hayden', 'CO', '2026-02-21', 'submitted', '2026-02-17T02:10:00Z'),
    trip(t3, 'Teton Pass — Glory Bowl', 'WY', '2026-03-14', 'submitted', '2026-03-10T01:30:00Z'),
    trip(t4, 'Loveland Pass — Dry Gulch', 'CO', '2026-11-08', 'tour', '2026-11-04T03:00:00Z'),
    trip(t5, 'Berthoud Pass — Current Creek', 'CO', '2026-11-21', 'plan', '2026-11-12T02:45:00Z'),
  ]

  const observations: Observation[] = [
    obs(t4, 'weather', '2026-11-08T15:40:00Z', 'Light snow, W wind moving snow at ridgetop', {}),
    obs(t4, 'red_flag', '2026-11-08T17:42:00Z', 'Shooting cracks on a wind-loaded rollover', {}),
    obs(t4, 'general', '2026-11-08T19:05:00Z', 'Turned around at the first bench\nGroup consensus after the test result. Took the treed alternative down.', {
      kind: 'plan_change',
    }),
  ]
  const tests: SnowProfileTest[] = [
    {
      id: uid(),
      trip_id: t4,
      observation_id: null,
      created_by: USER,
      test_type: 'extended_column_test',
      recorded_at: '2026-11-08T18:20:00Z',
      latitude: null,
      longitude: null,
      elevation_m: 3429,
      aspect: 'NE',
      slope_angle_deg: 32,
      results: { result: 'ECTP 14 down 40 cm' },
      notes: 'Clean, planar failure on facets above the November crust.',
      created_at: '2026-11-08T18:20:00Z',
      updated_at: '2026-11-08T18:20:00Z',
    },
    {
      id: uid(),
      trip_id: t4,
      observation_id: null,
      created_by: USER,
      test_type: 'pit_profile',
      recorded_at: '2026-11-08T18:05:00Z',
      latitude: null,
      longitude: null,
      elevation_m: 3429,
      aspect: 'NE',
      slope_angle_deg: 32,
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
      notes: 'Wind slab over facets on the November crust\nDug to the ground beside the test slope.',
      created_at: '2026-11-08T18:05:00Z',
      updated_at: '2026-11-08T18:05:00Z',
    },
  ]

  const reflection = (trip_id: string, summary: string, lessons: string, at: string): Reflection => ({
    trip_id,
    summary,
    decision_reflections: [],
    lessons_learned: lessons,
    submitted_at: at,
    created_at: at,
    updated_at: at,
  })
  const reflections = [
    reflection(t1, 'Low-angle laps in the trees around Source Lake in poor visibility.', 'Bring a better plan for flat light; we wasted an hour route finding.', '2026-02-03T04:00:00Z'),
    reflection(t2, 'Toured Hayden to the ridge, skied the east trees.', 'Our turnaround time held up. Keep setting it at the trailhead.', '2026-02-22T03:20:00Z'),
    reflection(t3, 'Glory Bowl skin track, skied Twin Slides only after watching the slope.', 'Talk through the escape route before dropping in, not after.', '2026-03-15T02:00:00Z'),
  ]

  // A half-finished plan for the upcoming trip, so the Plan tab has something
  // to show on first run.
  if (!hasPlanDraft(t5)) {
    const form: PlanningForm = emptyPlanningForm()
    form.group = [{ name: 'Sam' }, { name: 'Jordan' }, { name: 'Casey' }, { name: 'Taylor' }]
    form.group_notes = 'Taylor is newer to touring, so we’ll keep the pace easy.'
    form.weather_factors =
      '8–12 in. new since Thursday. W–NW winds 20–30 mph at ridgetop Friday night, easing Saturday afternoon.'
    form.avalanche_problems = [
      {
        problem_type: 'Wind slab',
        size: 'D1.5–2',
        cells: ['N:ALP', 'NE:ALP', 'E:ALP', 'NE:NTL', 'E:NTL'],
        terrain_features: 'Lee of ridgelines, cross-loaded gullies',
        danger_trend_timing: "Rising with Friday's wind",
      },
      {
        problem_type: 'Persistent slab',
        size: 'D2',
        cells: ['NW:NTL', 'N:NTL', 'NE:NTL', 'N:BTL'],
        terrain_features: 'Shallow, rocky areas',
        danger_trend_timing: 'Steady; slow to heal',
      },
    ]
    form.forecast_danger = 3
    form.advisory_key_message =
      'Two natural D2 avalanches on N aspects near treeline Tuesday. Avoid wind-loaded slopes steeper than 35°.'
    form.terrain_exposure = 'limited'
    form.route = 'Skin the Current Creek trail to the second bench. Check in at the first bench.'
    savePlanDraft(t5, { form, savedAt: '2026-11-13T04:14:00Z', signedOffAt: null, snapshot: null })
  }
  if (!hasPlanDraft(t4)) {
    const form = emptyPlanningForm()
    form.group = [{ name: 'Sam' }, { name: 'Casey' }, { name: 'Jordan' }]
    form.avalanche_problems = [
      { problem_type: 'Wind slab', size: 'D1.5', cells: ['NE:ALP', 'E:ALP', 'SE:ALP', 'E:NTL'], terrain_features: '', danger_trend_timing: '' },
      { problem_type: 'Persistent slab', size: 'D2', cells: ['N:NTL', 'NE:NTL', 'N:BTL'], terrain_features: '', danger_trend_timing: '' },
    ]
    form.forecast_danger = 2
    form.terrain_exposure = 'avoid'
    form.turnaround_point = 'Second bench'
    form.turnaround_time = '13:00'
    savePlanDraft(t4, {
      form,
      savedAt: '2026-11-07T03:00:00Z',
      signedOffAt: '2026-11-07T03:05:00Z',
      snapshot: { taken_at: '2026-11-07T03:05:00Z', danger_level: 2, center: null, route: null },
    })
  }

  return placeSampleEntries({ trips, observations, tests, reflections, routes: sampleTripRoutes(), shares: [] })
}

// The demo's database: the demo trips (api/demoData.ts), with their plans
// written to the browser's Plan drafts, as the real app keeps them. A fresh
// demo database replaces any drafts left from an older demo.
function seedDemo(): Db {
  const d = demoSeed(USER)
  for (const p of d.plans) savePlanDraft(p.tripId, { form: p.form, savedAt: p.savedAt, signedOffAt: p.signedOffAt, snapshot: p.signedOffAt ? { taken_at: p.signedOffAt, danger_level: p.form.forecast_danger, center: null, route: null } : null })
  return { trips: d.trips, observations: d.observations, tests: d.tests, reflections: d.reflections, routes: d.routes, shares: [] }
}

function load(): Db {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) return JSON.parse(raw) as Db
  } catch {
    // fall through to a fresh seed
  }
  const db = IS_DEMO ? seedDemo() : seed()
  persist(db)
  return db
}

function persist(db: Db) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db))
  } catch {
    // Storage unavailable: the mock still works for this page load.
  }
}

let db: Db | null = null
const getDb = () => (db ??= load())

const delay = <T>(value: T, ms = 120): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms))

const notFound = (what: string) => Promise.reject(new Error(`404 Not Found: no ${what}`))

// The fields a create or an edit writes, as the backend does: an edit
// replaces them all, keeping the entry's time when none is sent.
const observationFields = (input: Record<string, unknown>, at: string) => ({
  observation_type: (input.observation_type as Observation['observation_type']) ?? 'general',
  observed_at: (input.observed_at as string | undefined) ?? at,
  latitude: (input.latitude as number | undefined) ?? null,
  longitude: (input.longitude as number | undefined) ?? null,
  elevation_m: (input.elevation_m as number | undefined) ?? null,
  notes: (input.notes as string | undefined) ?? null,
  data: input.data ?? null,
})

const snowTestFields = (input: Record<string, unknown>, at: string) => ({
  test_type: (input.test_type as SnowProfileTest['test_type']) ?? 'other',
  recorded_at: (input.recorded_at as string | undefined) ?? at,
  latitude: (input.latitude as number | undefined) ?? null,
  longitude: (input.longitude as number | undefined) ?? null,
  elevation_m: (input.elevation_m as number | undefined) ?? null,
  aspect: (input.aspect as string | undefined) ?? null,
  slope_angle_deg: (input.slope_angle_deg as number | undefined) ?? null,
  results: input.results ?? null,
  notes: (input.notes as string | undefined) ?? null,
})

function tripOr404(id: string) {
  return getDb().trips.find((t) => t.id === id)
}

let community: ReturnType<typeof testCommunityRows> | null = null
const testCommunity = () => (community ??= testCommunityRows())

// Your shared trips as Community rows, as the API builds them: submitted
// trips only, with their routes and field record read live.
function ownCommunityRows(): CommunityTripRow[] {
  const d = getDb()
  const me = getAuth().profile
  return d.shares.flatMap((s): CommunityTripRow[] => {
    const t = d.trips.find((x) => x.id === s.trip_id)
    if (!t || t.status !== 'submitted') return []
    const route = (kind: string) => d.routes.find((r) => r.trip_id === t.id && r.kind === kind)?.geojson ?? null
    const { trip_id: _trip, number: _number, ...share } = s
    return [
      {
        ...share,
        id: t.id,
        author: { id: me.id, username: me.username, avatar_url: me.avatar_url, is_test: false },
        title: t.title,
        state: t.state,
        avalanche_center: t.avalanche_center,
        state_other: t.state_other,
        status: t.status,
        start_date: t.start_date,
        planned_route: route('planned'),
        recorded_route: route('recorded'),
        observations: d.observations.filter((o) => o.trip_id === t.id),
        snow_tests: d.tests.filter((x) => x.trip_id === t.id),
      },
    ]
  })
}

// Mock accounts: one profile, signed in from the start so the sample trips
// open straight away. Sign out, and any email and password signs back in.
// The avatar is kept as a data URL.
const AUTH_KEY = IS_DEMO ? demoKey('coldsmokelabs.auth.v1') : 'coldsmokelabs.mock.auth.v1'
interface MockAuth {
  signedIn: boolean
  profile: Profile
}
// Community is on in mock mode; VITE_MOCK_COMMUNITY=0 turns it off, to see
// the app as production shows it while COMMUNITY_ENABLED is unset.
// Mock mode has no Flow-Py service, so the technical notes and
// Vertex are off unless VITE_MOCK_RUNOUT=1 turns them on
// (Vertex's runs then make up their paths).
// The demo has production's flags: Runout modeling (Vertex) with every
// engine, its runs making up their paths as above, but no Community or Plan
// check. The technical notes are hidden everywhere (TECHNICAL_NOTES).
const MOCK_FEATURES = IS_DEMO
  ? { community: false, runout: true, runout_tuning: true, avaframe: true, com1dfa: true, plan_check: false }
  : {
      community: import.meta.env.VITE_MOCK_COMMUNITY !== '0',
      plan_check: true,
      runout: import.meta.env.VITE_MOCK_RUNOUT === '1',
      runout_tuning: import.meta.env.VITE_MOCK_RUNOUT === '1',
      avaframe: import.meta.env.VITE_MOCK_RUNOUT === '1',
      com1dfa: import.meta.env.VITE_MOCK_RUNOUT === '1',
    }
const sampleProfile = (): Profile => ({
  id: USER,
  email: 'demo@coldsmokelabs.local',
  username: 'demo',
  // The demo's trips are mostly in Colorado's Front Range.
  city: IS_DEMO ? 'Golden' : 'Crested Butte',
  state: 'CO',
  avatar_url: null,
  product_news: false,
  created_at: '2026-01-04T17:00:00Z',
  features: MOCK_FEATURES,
})
function loadAuth(): MockAuth {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    if (raw) {
      const stored = JSON.parse(raw) as MockAuth
      return { ...stored, profile: { ...stored.profile, product_news: stored.profile.product_news ?? false, features: MOCK_FEATURES } }
    }
  } catch {
    // fall through
  }
  return { signedIn: true, profile: sampleProfile() }
}
function saveAuth(next: MockAuth): Profile {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable: lasts this page load.
  }
  auth = next
  return next.profile
}
let auth: MockAuth | null = null
// Vertex's last run, for this page load.
let vertexRun: { req: VertexRunRequest; at: string } | null = null
const getAuth = () => (auth ??= loadAuth())

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

// Same as client.ts: the API's own origin in production, localhost:8080 in dev.
const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')
async function demoZones(): Promise<ForecastZones> {
  const res = await fetch(`${API_BASE}/api/demo/avalanche-zones`)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json() as Promise<ForecastZones>
}

export const MOCK_CODE = '000000'
let pendingProductNews = false
const checkMockCode = (code: string) =>
  code.replace(/[\s-]/g, '') === MOCK_CODE ? delay(undefined) : Promise.reject(new Error('incorrect code'))

export const mockApi: Api = {
  me: () => delay(getAuth().signedIn ? getAuth().profile : null),
  login: () => delay(saveAuth({ ...getAuth(), signedIn: true })),
  // No email in mock mode: every code is MOCK_CODE, and the form says so.
  authOptions: () => delay({ signup: true, password_reset: true, community: MOCK_FEATURES.community, runout: MOCK_FEATURES.runout }),
  // The sign-up form's product news choice, held until the code comes back,
  // as the backend holds it with the pending account.
  signup: (input) => {
    pendingProductNews = input.product_news
    return delay({ email: input.email.trim().toLowerCase() })
  },
  verifySignup: (input) =>
    checkMockCode(input.code).then(() =>
      saveAuth({ ...getAuth(), signedIn: true, profile: { ...getAuth().profile, product_news: pendingProductNews } }),
    ),
  requestPasswordReset: (input) => delay({ email: input.email.trim().toLowerCase() }),
  resetPassword: (input) => checkMockCode(input.code).then(() => saveAuth({ ...getAuth(), signedIn: true })),
  // Signing out of the demo leaves it, for the real app's landing page.
  logout: () => {
    if (IS_DEMO) {
      leaveDemo('#/')
      return new Promise<void>(() => {})
    }
    saveAuth({ ...getAuth(), signedIn: false })
    return delay(undefined)
  },
  updateProfile: (input) =>
    delay(saveAuth({ ...getAuth(), profile: { ...getAuth().profile, username: input.username.trim().toLowerCase(), city: input.city.trim() || null, state: input.state || null } })),
  changeEmail: (input) => delay(saveAuth({ ...getAuth(), profile: { ...getAuth().profile, email: input.email.trim().toLowerCase() } })),
  changePassword: () => delay(undefined),
  setProductNews: (subscribed) => delay(saveAuth({ ...getAuth(), profile: { ...getAuth().profile, product_news: subscribed } })),
  uploadAvatar: async (image) => {
    const url = await readAsDataUrl(image)
    return delay(saveAuth({ ...getAuth(), profile: { ...getAuth().profile, avatar_url: url } }))
  },
  deleteAvatar: () => delay(saveAuth({ ...getAuth(), profile: { ...getAuth().profile, avatar_url: null } })),
  // Signs out and clears the stored mock database; the sample trips come back
  // fresh on the next sign-in.
  deleteAccount: (input) => {
    if (input.username.trim() !== getAuth().profile.username) return Promise.reject(new Error('type your username exactly to confirm'))
    // The demo's account is the demo itself: deleting it clears the demo and leaves.
    if (IS_DEMO) {
      clearDemo()
      leaveDemo('#/')
      return new Promise<void>(() => {})
    }
    try {
      localStorage.removeItem(STORE_KEY)
    } catch {
      // Storage unavailable: the in-memory copy is all there is.
    }
    db = null
    saveAuth({ ...getAuth(), signedIn: false })
    return delay(undefined)
  },

  listTrips: () => delay([...getDb().trips].sort((a, b) => b.created_at.localeCompare(a.created_at))),
  listCommunityTrips: (author) =>
    delay(
      [...ownCommunityRows(), ...testCommunity()]
        .sort((a, b) => b.shared_at.localeCompare(a.shared_at))
        .filter((r) => !author || r.author.username === author)
        .map(fromCommunityRow),
    ),
  getPublicProfile: (username) => {
    const me = getAuth().profile
    if (username === me.username) {
      const { email: _email, ...pub } = me
      return delay({ ...pub, is_test: false, shared_trips: ownCommunityRows().length })
    }
    return delay(testPublicProfile(username))
  },
  createTrip: (input) => {
    const t: Trip = {
      id: uid(),
      owner_id: USER,
      title: input.title,
      state: input.state,
      avalanche_center: input.avalanche_center,
      avalanche_zone: input.avalanche_zone,
      state_other: input.state_other,
      status: 'plan',
      start_date: input.start_date ?? null,
      start_time: input.start_time ?? null,
      created_at: nowIso(),
      updated_at: nowIso(),
    }
    getDb().trips.push(t)
    persist(getDb())
    return delay(t)
  },
  getTrip: (tripId) => {
    const t = tripOr404(tripId)
    return t ? delay(t) : notFound('trip')
  },
  deleteTrip: (tripId) => {
    if (!tripOr404(tripId)) return notFound('trip')
    const d = getDb()
    const other = <T extends { trip_id: string }>(x: T) => x.trip_id !== tripId
    d.trips = d.trips.filter((t) => t.id !== tripId)
    d.observations = d.observations.filter(other)
    d.tests = d.tests.filter(other)
    d.reflections = d.reflections.filter(other)
    d.routes = d.routes.filter(other)
    d.shares = d.shares.filter(other)
    persist(d)
    return delay(undefined)
  },
  updateTrip: (tripId, input) => {
    const t = tripOr404(tripId)
    if (!t) return notFound('trip')
    // As the API does: fields left out keep their values, then the whole is checked.
    const d = {
      title: t.title,
      state: t.state,
      state_other: t.state_other,
      avalanche_center: t.avalanche_center,
      avalanche_zone: t.avalanche_zone,
      start_date: t.start_date,
      start_time: t.start_time,
      ...input,
    }
    const title = d.title.trim()
    const other = d.state_other?.trim() || null
    const bad = (msg: string) => Promise.reject(new Error(`400 Bad Request: ${msg}`))
    if (!title || [...title].length > MAX_TRIP_TITLE) return bad('invalid title')
    if (d.state && other) return bad('give state or state_other, not both')
    if (!d.state && !other) return bad('state is required')
    if (d.avalanche_center && (!d.state || !centersIn(d.state).some((c) => c.id === d.avalanche_center)))
      return bad('avalanche_center must be a center that covers the trip\'s state')
    Object.assign(t, {
      title,
      state: d.state || null,
      state_other: other,
      avalanche_center: d.avalanche_center || null,
      avalanche_zone: d.avalanche_center ? d.avalanche_zone || null : null,
      start_date: d.start_date || null,
      start_time: d.start_time || null,
      updated_at: nowIso(),
    })
    persist(getDb())
    return delay(t)
  },
  updateTripStatus: (tripId, status) => {
    const t = tripOr404(tripId)
    if (!t) return notFound('trip')
    t.status = status as Trip['status']
    t.updated_at = nowIso()
    persist(getDb())
    return delay(t)
  },
  // Mock mode keeps Plan drafts in the browser only.
  getPlanDraft: () => delay(null),
  putPlanDraft: () => delay(null),
  reopenPlan: () => delay(null),
  getPlanEvents: () => delay([]),
  // Mock mode has no Workers AI and no backend: only a few of the rules
  // (backend/internal/plancheck/rules.go), on the browser's draft.
  postPlanCheck: (tripId) => {
    const f = loadPlanDraft(tripId).form
    const findings: PlanCheckFinding[] = []
    const missing = (code: string, field: string, message: string) => findings.push({ code, field, level: 'missing', message })
    if (!f.group.some((m) => m.name.trim())) missing('party', 'group', 'Name at least one person in the party.')
    if (f.forecast_danger === null) missing('danger', 'forecast_danger', 'Pick the forecast danger.')
    if (!f.terrain_exposure.trim()) missing('exposure', 'terrain_exposure', 'Pick how much avalanche terrain the group will take on.')
    if (!f.turnaround_time.trim()) missing('turnaround', 'turnaround_time', 'Set a turnaround time.')
    if (!f.confidence_statement.trim()) missing('confidence', 'confidence_statement', 'Write the sign-off statement.')
    return delay({
      passed: findings.length === 0,
      findings,
      skipped: [],
      text_checked: false,
      text_skipped: 'Mock mode has no text check.',
      scores: {},
      checked_at: nowIso(),
    })
  },

  getRoute: (tripId, kind) =>
    delay(getDb().routes.find((r) => r.trip_id === tripId && r.kind === kind) ?? null),
  getRouteForecast: (tripId) => {
    const t = tripOr404(tripId)
    if (!t) return notFound('trip')
    const route = getDb().routes.find((r) => r.trip_id === tripId && r.kind === 'planned')
    return delay(route ? sampleRouteForecast(route.geojson, t.start_date) : null)
  },
  // No avalanche paths in mock mode: it has no Flow-Py, so it answers as a
  // server without the service does, and the Plan panel stays hidden.
  // No Flow-Py in mock mode: a Vertex run makes up its paths
  // (sampleVertex.ts), after a few seconds' wait.
  // The demo answers every run with the same real one (api/demoVertex.ts).
  getVertexRun: () => {
    if (!vertexRun) return delay(null)
    const done = Date.now() - Date.parse(vertexRun.at) >= MOCK_RUN_MS
    return delay(IS_DEMO ? demoRunout(vertexRun.at, done, MOCK_RUN_MS) : sampleRunout(vertexRun.req, vertexRun.at, done))
  },
  startVertexRun: (req: VertexRunRequest) => {
    vertexRun = { req, at: new Date().toISOString() }
    return delay(IS_DEMO ? demoRunout(vertexRun.at, false, MOCK_RUN_MS) : sampleRunout(req, vertexRun.at, false))
  },
  // The Route planner's route: the same made-up storm, around its day.
  getPlannerRouteForecast: (geojson, date) => delay(sampleRouteForecast(geojson, date)),
  saveRoute: (tripId, kind, input) => {
    if (!tripOr404(tripId)) return notFound('trip')
    const routes = getDb().routes
    const same = (r: TripRoute) => r.trip_id === tripId && r.kind === kind
    const existing = routes.find(same)
    const now = nowIso()
    const route: TripRoute = existing
      ? { ...existing, ...input, kind, updated_at: now }
      : { id: uid(), trip_id: tripId, kind, ...input, elevation_lookup: null, created_at: now, updated_at: now }
    getDb().routes = [...routes.filter((r) => !same(r)), route]
    persist(getDb())
    return delay(route)
  },
  deleteRoute: (tripId, kind) => {
    getDb().routes = getDb().routes.filter((r) => !(r.trip_id === tripId && r.kind === kind))
    persist(getDb())
    return delay(undefined)
  },

  listObservations: (tripId) => delay(getDb().observations.filter((o) => o.trip_id === tripId)),
  createObservation: (tripId, input) => {
    const o: Observation = {
      id: uid(),
      trip_id: tripId,
      created_by: USER,
      ...observationFields(input, nowIso()),
      created_at: nowIso(),
      updated_at: nowIso(),
    }
    getDb().observations.push(o)
    persist(getDb())
    return delay(o)
  },
  updateObservation: (tripId, id, input) => {
    const o = getDb().observations.find((x) => x.id === id && x.trip_id === tripId)
    if (!o) return notFound('observation')
    Object.assign(o, observationFields(input, o.observed_at), { updated_at: nowIso() })
    persist(getDb())
    return delay(o)
  },
  deleteObservation: (tripId, id) => {
    const d = getDb()
    if (!d.observations.some((x) => x.id === id && x.trip_id === tripId)) return notFound('observation')
    d.observations = d.observations.filter((x) => x.id !== id)
    // As in the database: a test tied to it stays, untied.
    d.tests.forEach((t) => t.observation_id === id && (t.observation_id = null))
    persist(d)
    return delay(undefined)
  },

  listSnowTests: (tripId) => delay(getDb().tests.filter((t) => t.trip_id === tripId)),
  createSnowTest: (tripId, input) => {
    const t: SnowProfileTest = {
      id: uid(),
      trip_id: tripId,
      observation_id: null,
      created_by: USER,
      ...snowTestFields(input, nowIso()),
      created_at: nowIso(),
      updated_at: nowIso(),
    }
    getDb().tests.push(t)
    persist(getDb())
    return delay(t)
  },
  updateSnowTest: (tripId, id, input) => {
    const t = getDb().tests.find((x) => x.id === id && x.trip_id === tripId)
    if (!t) return notFound('snow test')
    Object.assign(t, snowTestFields(input, t.recorded_at), { updated_at: nowIso() })
    persist(getDb())
    return delay(t)
  },
  deleteSnowTest: (tripId, id) => {
    const d = getDb()
    if (!d.tests.some((x) => x.id === id && x.trip_id === tripId)) return notFound('snow test')
    d.tests = d.tests.filter((x) => x.id !== id)
    persist(d)
    return delay(undefined)
  },

  getReflection: (tripId) => {
    const d = getDb().reflections.find((x) => x.trip_id === tripId)
    return d ? delay(d) : notFound('reflection')
  },
  upsertReflection: (tripId, input) => {
    const list = getDb().reflections
    let d = list.find((x) => x.trip_id === tripId)
    if (!d) {
      d = {
        trip_id: tripId,
        summary: null,
        decision_reflections: [],
        lessons_learned: null,
        submitted_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      }
      list.push(d)
    }
    if (input.summary !== undefined) d.summary = input.summary
    if (input.lessons_learned !== undefined) d.lessons_learned = input.lessons_learned
    if (input.decision_reflections !== undefined) d.decision_reflections = input.decision_reflections
    d.updated_at = nowIso()
    persist(getDb())
    return delay(d)
  },
  submitReflection: (tripId) => {
    const d = getDb().reflections.find((x) => x.trip_id === tripId)
    if (!d) return notFound('reflection')
    d.submitted_at = nowIso()
    persist(getDb())
    return delay(d)
  },

  getShare: (tripId) => {
    const s = getDb().shares.find((x) => x.trip_id === tripId)
    if (!s) return delay(null)
    const { trip_id: _trip, number: _number, ...share } = s
    return delay(share)
  },
  shareTrip: (tripId, summary) => {
    const t = tripOr404(tripId)
    if (!t) return notFound('trip')
    if (t.status !== 'submitted') return Promise.reject(new Error('submit the reflection before sharing this trip'))
    const d = getDb()
    const shares = d.shares
    let s = shares.find((x) => x.trip_id === tripId)
    if (s) {
      Object.assign(s, summary)
    } else {
      const number = Math.max(testCommunity().length, ...shares.map((x) => x.number)) + 1
      s = { ...summary, trip_id: tripId, number, code: `C-${String(number).padStart(4, '0')}`, shared_at: nowIso() }
      shares.push(s)
    }
    persist(d)
    const { trip_id: _trip, number: _number, ...share } = s
    return delay(share)
  },
  unshareTrip: (tripId) => {
    const d = getDb()
    d.shares = d.shares.filter((x) => x.trip_id !== tripId)
    persist(d)
    return delay(undefined)
  },

  getConditionsHome: (): Promise<Place | null> => {
    const { city, state } = getAuth().profile
    return delay(city ? sampleHome(city, state) : null, 150)
  },
  // Slow, as the real upstreams are, so the map's loading veil shows.
  // The demo reads the real zones from the backend's public, cached route.
  getAvalancheZones: (): Promise<ForecastZones> =>
    IS_DEMO ? demoZones() : new Promise((_, reject) =>
      setTimeout(() => reject(new Error('The avalanche forecast needs the backend; the mock API does not fake it.')), 900),
    ),

  // Plan's ratings card works with made-up zones, unlike the map above.
  // The demo shows the center's real ratings, from the same public route as
  // its map; mock mode makes up two zones per center.
  getCenterZones: (centerId: string) => (IS_DEMO ? demoZones().then((fc) => zonesOfCenter(fc, centerId)) : mockCenterZones(centerId)),

  // The point forecast and the map's station layers, from made-up sample data (sampleConditions.ts).
  getPointForecast: (lat, lon, elevationM) => delay(samplePointForecast(lat, lon, elevationM)),
  getSnotel: (bbox) => delay(sampleSnotel(bbox), 1200),
  getRoadWeather: (bbox) => delay(sampleRoadWeather(bbox), 200),
}
