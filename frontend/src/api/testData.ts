import type { CommunityTripRow, DecisionReflection, Observation, ObservationType, PublicProfile, RouteGeoJSON, SnowProfileTest, SnowTestType, TripStatus } from './types'
import type { PlanningForm } from './planForm'
import { FIELD_NOTE_KINDS, FieldEntry, OBSERVATION_TYPES, SNOW_TEST_TYPES } from './records'
import { RECORDS, SAMPLES, Sample } from './sampleCommunity'
import { sampleRoutes, sampleTrackPoint } from './sampleRoutes'
import { defaultCenter } from './avalancheCenters'

// TEST DATA. Four test accounts and the trips they've shared, plus one
// personal test account with a trip in each phase (api/personalTestData.ts),
// as database rows. One source for two uses:
//   - mock mode's Community tab and public profiles (api/mock.ts)
//   - backend/db/seed/test_data.sql, generated from this by
//     `npm run seed:sql` (scripts/testSeedSql.ts), for dev, staging, and
//     production
// Every account is marked is_test, has an @example.com address, no password
// (nobody can sign in as one), and a username starting "test_". Every row's
// ID starts 7e57 ("TEST"), so test data is recognizable anywhere it lands.

export const testId = (table: number, n: number) => `7e57${String(table).padStart(4, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`
export const TABLE = { user: 1, trip: 2, observation: 3, test: 4, route: 5, reflection: 6 }

export interface TestUser {
  id: string
  email: string
  username: string
  city: string
  state: string
  created_at: string
  // An Argon2id hash, for the one account meant to be signed into; the
  // password itself is never in the repo.
  password_hash?: string
}

const user = (n: number, username: string, city: string, state: string, created_at: string): TestUser => ({
  id: testId(TABLE.user, n),
  email: `${username.replace('_', '.')}@example.com`,
  username,
  city,
  state,
  created_at,
})

export const TEST_USERS: TestUser[] = [
  user(1, 'test_kowalski', 'Denver', 'CO', '2026-01-12T16:00:00Z'),
  user(2, 'test_whitfield', 'Fort Collins', 'CO', '2026-02-03T18:30:00Z'),
  user(3, 'test_okafor', 'Salt Lake City', 'UT', '2026-02-20T15:10:00Z'),
  user(4, 'test_lindqvist', 'Bellingham', 'WA', '2026-03-08T20:45:00Z'),
]

export interface TestTrip {
  id: string
  owner_id: string
  title: string
  state: string
  avalanche_center: string | null
  status: TripStatus
  start_date: string
  end_date: string
  created_at: string
  // Null: a private trip (a plan, or one still in Tour).
  share: { shared_at: string; zone: string; danger: string; party: number; problems: { type: string; cells: string[] }[]; excerpt: string } | null
  reflection: { id: string; summary: string; lessons_learned: string; submitted_at: string; decision_reflections?: DecisionReflection[] } | null
  // The Plan draft, as the Plan tab saves it (plans.draft).
  plan?: { form: PlanningForm; saved_at: string; signed_off_at: string | null } | null
  routes: { id: string; kind: 'planned' | 'recorded'; file_name: string; geojson: RouteGeoJSON }[]
  observations: Observation[]
  snow_tests: SnowProfileTest[]
}

// Waypoints the sample tracks carry for entries that now have points of
// their own, so they'd show twice.
const BAKED_ENTRY = /^(OBS|PIT|TEST|NOTE)-\d/

const slug = (title: string) =>
  title
    .toLowerCase()
    .split('—')
    .pop()!
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const fact = (e: FieldEntry, label: string) => e.facts?.find((f) => f.label === label)?.value ?? null
const compact = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''))
const withBody = (title: string, body?: string) => (body ? `${title}\n${body}` : title)

// Turns a sample's field record (as the app shows it) back into the
// observation and snow test rows it's built from (api/records.ts).
function recordRows(sample: Sample, tripId: string, ownerId: string, ids: { obs: number; test: number }) {
  const entries = RECORDS[sample.id] ?? []
  const observations: Observation[] = []
  const snow_tests: SnowProfileTest[] = []
  entries.forEach((e, i) => {
    const point = e.kind === 'note' ? null : (e.point ?? sampleTrackPoint(sampleSite(sample), 0.08 + (0.84 * (i + 1)) / (entries.length + 1)))
    const [longitude, latitude] = point ?? [null, null]
    const label = e.badges[0]?.label
    if (e.kind === 'observation' || e.kind === 'note') {
      const note = e.kind === 'note'
      observations.push({
        id: testId(TABLE.observation, ++ids.obs),
        trip_id: tripId,
        created_by: ownerId,
        observation_type: note ? 'general' : (OBSERVATION_TYPES.find((t) => t.label === label)?.value ?? ('general' as ObservationType)),
        observed_at: e.at,
        latitude,
        longitude,
        elevation_m: null,
        notes: withBody(e.title, e.body),
        data: note
          ? { kind: FIELD_NOTE_KINDS.find((k) => k.label === label)?.value ?? 'plan_change' }
          : compact({ location_name: e.where, relevance: e.why }),
        created_at: e.at,
      })
      return
    }
    const slope = fact(e, 'Slope')
    const profile = e.kind === 'profile'
    snow_tests.push({
      id: testId(TABLE.test, ++ids.test),
      trip_id: tripId,
      observation_id: null,
      created_by: ownerId,
      test_type: profile ? 'pit_profile' : (SNOW_TEST_TYPES.find((t) => t.label === label)?.value ?? ('other' as SnowTestType)),
      recorded_at: e.at,
      latitude,
      longitude,
      elevation_m: null,
      aspect: fact(e, 'Aspect'),
      slope_angle_deg: slope ? parseFloat(slope) : null,
      results: profile
        ? compact({ profile: e.profile, location_name: e.where, relevance: e.why })
        : compact({ result: e.title, location_name: e.where, relevance: e.why }),
      notes: profile ? withBody(e.title, e.body) : (e.body ?? null),
      created_at: e.at,
    })
  })
  return { observations, snow_tests }
}

const sampleSite = (s: Sample) => ({ id: s.id, lat: s.lat, lng: s.lng, max_elevation_ft: s.max_elevation_ft, status: s.status })

function stripBaked(route: RouteGeoJSON): RouteGeoJSON {
  return { ...route, features: route.features.filter((f) => !(f.geometry.type === 'Point' && BAKED_ENTRY.test(String(f.properties?.name ?? '')))) }
}

let cached: TestTrip[] | null = null

// The test accounts' trips, in a stable order with stable IDs. Submitted
// trips are shared; the rest stay private.
export function testTrips(): TestTrip[] {
  if (cached) return cached
  const ids = { obs: 0, test: 0, route: 0 }
  cached = SAMPLES.map((s, i) => {
    const owner = TEST_USERS.find((u) => u.username === s.author)
    if (!owner) throw new Error(`sample ${s.id}: no test account named ${s.author}`)
    const id = testId(TABLE.trip, i + 1)
    const shared = s.status === 'submitted'
    const generated = sampleRoutes(sampleSite(s))
    const routes: TestTrip['routes'] = []
    if (generated?.planned) routes.push({ id: testId(TABLE.route, ++ids.route), kind: 'planned', file_name: `${slug(s.title)}-plan.gpx`, geojson: generated.planned })
    if (generated?.recorded)
      routes.push({ id: testId(TABLE.route, ++ids.route), kind: 'recorded', file_name: `${slug(s.title)}-track.gpx`, geojson: stripBaked(generated.recorded) })
    return {
      id,
      owner_id: owner.id,
      title: s.title,
      state: s.state,
      avalanche_center: defaultCenter(s.state),
      status: s.status,
      start_date: s.start_date,
      end_date: s.end_date,
      created_at: `${s.start_date}T02:00:00Z`,
      share: shared
        ? { shared_at: `${s.shared_at}T18:00:00Z`, zone: s.zone, danger: s.danger, party: s.party, problems: s.problems, excerpt: s.excerpt }
        : null,
      reflection: shared
        ? { id: testId(TABLE.reflection, i + 1), summary: s.excerpt, lessons_learned: s.excerpt, submitted_at: `${s.shared_at}T17:30:00Z` }
        : null,
      routes,
      ...recordRows(s, id, owner.id, ids),
    }
  })
  return cached
}

// The Community tab's rows, as GET /api/community/trips returns them. Codes
// number the shares in the order they were made, as the database does.
export function testCommunityRows(): CommunityTripRow[] {
  const shared = testTrips()
    .filter((t) => t.share)
    .sort((a, b) => a.share!.shared_at.localeCompare(b.share!.shared_at))
  return shared
    .map((t, i): CommunityTripRow => {
      const u = TEST_USERS.find((x) => x.id === t.owner_id)!
      return {
        id: t.id,
        code: `C-${String(i + 1).padStart(4, '0')}`,
        author: { id: u.id, username: u.username, avatar_url: null, is_test: true },
        title: t.title,
        state: t.state,
        avalanche_center: t.avalanche_center,
        status: t.status,
        start_date: t.start_date,
        end_date: t.end_date,
        shared_at: t.share!.shared_at,
        zone: t.share!.zone,
        danger: t.share!.danger,
        party: t.share!.party,
        problems: t.share!.problems,
        excerpt: t.share!.excerpt,
        planned_route: t.routes.find((r) => r.kind === 'planned')?.geojson ?? null,
        recorded_route: t.routes.find((r) => r.kind === 'recorded')?.geojson ?? null,
        observations: t.observations,
        snow_tests: t.snow_tests,
      }
    })
    .reverse()
}

// A test account as GET /api/users/{username} returns it.
export function testPublicProfile(username: string): PublicProfile | null {
  const u = TEST_USERS.find((x) => x.username === username)
  if (!u) return null
  return {
    id: u.id,
    username: u.username,
    city: u.city,
    state: u.state,
    avatar_url: null,
    created_at: u.created_at,
    is_test: true,
    shared_trips: testTrips().filter((t) => t.owner_id === u.id && t.share).length,
  }
}
