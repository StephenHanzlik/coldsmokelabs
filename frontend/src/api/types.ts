import type { FeatureCollection, LineString, MultiPolygon, Polygon } from 'geojson'
import type { DFASettings } from './dfa'
import type { FieldEntry } from './records'

// What the sign-in page offers (GET /api/auth/options): sign-up when it's
// open and the server can email codes, and password reset when it can. Also
// whether Community is on, and whether the avalanche paths are open to
// everyone, for the legal pages, which anyone can read.
export interface AuthOptions {
  signup: boolean
  password_reset: boolean
  community?: boolean
  runout?: boolean
}

// The signed-in user's own profile (GET /api/me).
export interface Profile {
  id: string
  email: string
  username: string
  city: string | null
  state: string | null
  // Relative to the API; null shows the default avatar.
  avatar_url: string | null
  // Opted in to email about new features (off unless turned on).
  product_news: boolean
  created_at: string
  // The deployment's feature flags. Community (the shared trips list, public
  // profiles, and sharing from Reflect) is off unless the backend sets
  // COMMUNITY_ENABLED.
  features?: Features
}

export interface Features {
  community: boolean
  // This account gets the avalanche path check and the technical notes.
  runout?: boolean
  // This account can set the check's model settings (RUNOUT_TUNERS).
  runout_tuning?: boolean
  // The Plan check is on (PLAN_CHECK_ENABLED; docs/plan-check.md). No screen
  // calls it yet.
  plan_check?: boolean
  // Vertex can run AvaFrame too (AVAFRAME_URL, tuners only).
  avaframe?: boolean
  // Vertex can run AvaFrame's com1DFA too (COM1DFA_URL, tuners only).
  com1dfa?: boolean
  // The Observer pages: logging observed avalanches and testing the model
  // against them. Only mock mode sets it so far; no backend sends it.
  observer?: boolean
}

export type TripStatus = 'plan' | 'tour' | 'reflect' | 'submitted'

export interface Trip {
  id: string
  owner_id: string
  title: string
  state: string | null
  // The avalanche center the trip plans against (api/avalancheCenters.ts);
  // null for none.
  avalanche_center: string | null
  // The forecast zone within that center (the feed's feature id); null for none.
  avalanche_zone: string | null
  // Set instead of state when the planner chose Other: free text, such as
  // "Vermont" or "British Columbia". Such a trip has no avalanche center.
  state_other: string | null
  status: TripStatus
  // Each trip is one day.
  start_date: string | null
  // When the day starts, local clock time ("06:30"); optional.
  start_time: string | null
  created_at: string
  updated_at: string
}

// A trip's route map: the line(s) and waypoints parsed from an imported GPX,
// KML, or GeoJSON file. Positions are [lon, lat] or [lon, lat, elevation_m].
export type RoutePosition = [number, number] | [number, number, number]

export interface RouteLineFeature {
  type: 'Feature'
  // coordTimes: ISO timestamps lined up with coordinates, for recorded tracks.
  // elevation_source: 'terrain' when the file had no elevations and they were
  // filled in from the terrain tiles (src/map/terrainElevation.ts).
  // drawn_points: the points of a route drawn on the map, [lon, lat], kept to
  // reshape it (src/api/drawnRoute.ts).
  properties: {
    name?: string
    coordTimes?: (string | null)[]
    elevation_source?: string
    drawn_points?: [number, number][]
  }
  geometry: { type: 'LineString'; coordinates: RoutePosition[] }
}

export interface RouteWaypointFeature {
  type: 'Feature'
  properties: { name: string }
  geometry: { type: 'Point'; coordinates: RoutePosition }
}

export interface RouteGeoJSON {
  type: 'FeatureCollection'
  features: (RouteLineFeature | RouteWaypointFeature)[]
}

/**
 * An area drawn on a trip map, such as a slope to avoid: its name and its
 * outline as a GeoJSON Polygon's rings ([lon, lat], first ring outer).
 */
export interface MapArea {
  id: string
  title: string
  rings: [number, number][][]
}

/**
 * A named point on a trip map: a check-in, a spot on the route where the
 * group stops and looks again. [lon, lat].
 */
export interface MapPoint {
  id: string
  title: string
  at: [number, number]
}

// 'planned' is drawn in a mapping tool before the tour (Plan); 'recorded' is
// the GPS track from the tour itself (Reflect).
export type RouteKind = 'planned' | 'recorded'

// For a line that reaches the backend without elevations (the browser
// couldn't fill them in), the backend fills them in after the save: 'pending'
// until that settles, then 'done' or 'failed'. null when none was needed,
// which is most saves.
export type ElevationLookup = 'pending' | 'done' | 'failed' | null

export interface TripRoute {
  id: string
  trip_id: string
  kind: RouteKind
  file_name: string
  geojson: RouteGeoJSON
  elevation_lookup: ElevationLookup
  created_at: string
  updated_at: string
}

export type ObservationType = 'weather' | 'terrain' | 'avalanche' | 'red_flag' | 'general'

export interface Observation {
  id: string
  trip_id: string
  created_by: string
  observation_type: ObservationType
  observed_at: string
  latitude: number | null
  longitude: number | null
  elevation_m: number | null
  notes: string | null
  data: unknown
  created_at: string
  // Entries can be edited; set on every save.
  updated_at: string
}

export type SnowTestType =
  | 'compression_test'
  | 'extended_column_test'
  | 'propagation_saw_test'
  | 'pit_profile'
  | 'other'

export interface SnowProfileTest {
  id: string
  trip_id: string
  observation_id: string | null
  created_by: string
  test_type: SnowTestType
  recorded_at: string
  latitude: number | null
  longitude: number | null
  elevation_m: number | null
  aspect: string | null
  slope_angle_deg: number | null
  results: unknown
  notes: string | null
  created_at: string
  updated_at: string
}

// One entry in Reflection.decision_reflections. entry_ids point at observations
// and snow profile tests from the same trip.
export interface DecisionReflection {
  id: string
  decision: string
  reflection: string
  entry_ids: string[]
}

// GET/PUT /api/trips/{id}/plan/draft: the Plan form as saved on the server.
export interface RemotePlanDraft {
  form: unknown
  saved_at: string | null
  signed_off_at: string | null
  snapshot: PlanSnapshot | null
}

// What the group read at sign-off, saved with it and never fetched again
// (the plan_snapshots table). A new sign-off after a reopen replaces it.
export interface PlanSnapshot {
  taken_at: string
  danger_level: number | null
  center: { id: string; zones: ForecastZones } | null
  route: { day: string; forecast: RouteForecast } | null
}

// The Plan check's answer (POST /api/trips/{id}/plan/check;
// docs/plan-check.md), Buddy Check's first step. Findings only: it never
// says a plan is good.
export interface PlanCheckFinding {
  code: string
  field: string
  level: 'missing' | 'weak' | 'conflict'
  message: string
}
export interface PlanCheckResult {
  passed: boolean
  findings: PlanCheckFinding[]
  skipped: { code: string; reason: string }[]
  text_checked: boolean
  text_skipped?: string
  model?: string
  // The model's raw probability of "yes" for each question, before the thresholds.
  scores: Record<string, number>
  thresholds?: { meaningful: number; specific: number; agrees: number }
  checked_at: string
}

// One line of a plan's log: a sign-off or a reopening, with the note given for a reopening.
export interface PlanEvent {
  kind: 'signed_off' | 'reopened'
  note: string
  created_at: string | null
}

// One per trip, keyed by it.
export interface Reflection {
  trip_id: string
  summary: string | null
  decision_reflections: unknown
  lessons_learned: string | null
  submitted_at: string | null
  created_at: string
  updated_at: string
}

// One forecast zone from Avalanche.org's map layer (GET /api/conditions/avalanche-zones).
// Each zone carries one danger rating for the day; color and stroke come from it.
export interface ForecastZoneProperties {
  name: string
  center: string
  center_id: string
  center_link?: string
  danger: string
  /** 1 to 5, or -1 for a zone with summary information and no rating. */
  danger_level: number
  /** The standard advice for the rating, the same for every zone at that rating. */
  travel_advice?: string
  color: string
  /** The text color that reads on `color`. */
  font_color?: string
  stroke: string
  fillOpacity?: number
  /** The center has stopped forecasting this zone for the season. */
  off_season?: boolean
  /** The zone's own forecast page. */
  link?: string
  timezone: string
  /** When the rating was issued and when it expires, in UTC with no zone mark ("2026-11-20T15:00:00"). */
  start_date: string | null
  end_date: string | null
  /** Set while an avalanche warning is out for the zone. */
  warning?: { product: string | null } | null
}

export type ForecastZones = FeatureCollection<Polygon | MultiPolygon, ForecastZoneProperties>

/** A town found by name: the profile's city, where the Conditions map opens. */
export interface Place {
  name: string
  /** The state's full name, as the place search gives it. */
  state: string
  latitude: number
  longitude: number
}

// The Conditions page's extra sources: Open-Meteo's forecast for a clicked
// point, and the map's station layers. Each is proxied and cached by the
// backend; nothing is stored. A map view's bounds go up as [west, south,
// east, north].
export type BBox = [number, number, number, number]

/** The weather over 24 hours, for an icon. */
export type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'mixed' | 'thunder'

/** A clicked point's weather over 24 hours, from from_hour to to_hour relative to now (-48 to -24, ...). */
export interface ForecastPeriod {
  from_hour: number
  to_hour: number
  snow_in: number
  rain_in: number
  high_f: number | null
  low_f: number | null
  sky: Sky
  gust_max_mph: number | null
  /** Where the wind mostly blows from, averaged by strength. */
  wind_from_deg: number | null
  /** The highest freezing level. */
  freezing_level_ft: number | null
}

/**
 * A run of hours at one spot, oldest first, for the forecast chart. Each
 * array has one value per time; null where the model has none.
 */
export interface Hourly {
  /** Local time at the spot, "2026-11-21T06:00". */
  time: string[]
  snow_in: number[]
  /** Rain and showers together. */
  rain_in: number[]
  temp_f: (number | null)[]
  wind_mph: (number | null)[]
  gust_mph: (number | null)[]
  wind_from_deg: (number | null)[]
}

/** Open-Meteo at a clicked point, at the ground's elevation there. */
export interface PointForecast {
  model: string
  attribution: string
  latitude: number
  longitude: number
  timezone: string
  /** The current hour, local time, where the periods split into past and next. */
  valid_from: string
  /** The point's elevation. */
  elevation_ft: number
  /** 'point': the ground at the click, from the map's terrain tiles. 'model': Open-Meteo's own lookup. */
  elevation_source: 'point' | 'model'
  temp_now_f: number | null
  /** Every 24 hours from 72 hours ago to 72 ahead, oldest first. The past is the model's own run, not measurements. */
  periods: ForecastPeriod[]
  /** The same 144 hours one by one. */
  hourly: Hourly
}

/** One point's forecast for the trip's day (internal/openmeteo/day.go). */
export interface RouteDayForecast {
  sky: Sky
  high_f: number | null
  low_f: number | null
  /** On the day, midnight to midnight. */
  snow_in: number
  rain_in: number
  /** The 72 hours before the day starts. */
  snow_before_72h_in: number
  rain_before_72h_in: number
  /** Touring hours (06:00 to 18:00): the strongest wind and gust, and where it mostly blows from. */
  wind_mph: number | null
  gust_mph: number | null
  wind_from_deg: number | null
  freezing_level_ft: number | null
  /** From 72 hours before the day's midnight to 72 after, as far as the forecast reaches. */
  hourly: Hourly
}

export type RouteForecastRole = 'trailhead' | 'mid_route' | 'high_point'

export interface RouteForecastPoint {
  role: RouteForecastRole
  latitude: number
  longitude: number
  elevation_ft: number
  /** Along the route's lines, as routeProfile measures it. */
  distance_m: number | null
  /** Null unless the forecast is ready. */
  forecast: RouteDayForecast | null
}

/**
 * The weather on the planned route around the trip's day, at three points
 * placed from the route's own elevations: its trailhead, its summit (high
 * point), and mid-route (halfway between them in elevation, where the route
 * first reaches it). 'too_far' is beyond the 16-day forecast (available_from
 * is when it comes in); 'no_elevations' is a route still waiting on its
 * elevations.
 */
export interface RouteForecast {
  status: 'ready' | 'too_far' | 'past' | 'no_elevations'
  date?: string
  available_from?: string
  timezone?: string
  model?: string
  attribution?: string
  /** The highest of the points' touring-hours freezing levels. */
  freezing_level_ft: number | null
  points: RouteForecastPoint[]
}

/** A SNOTEL station (NRCS AWDB) and its latest hourly reading. */
export interface SnotelStation {
  triplet: string
  name: string
  state: string
  elevation_ft: number | null
  lat: number
  lon: number
  url: string
  observed_at: string | null
  swe_in: number | null
  swe_change_24h_in: number | null
  snow_depth_in: number | null
  snow_depth_change_24h_in: number | null
  air_temp_f: number | null
}

export interface SnotelResult {
  attribution: string
  stations: SnotelStation[]
  /** Some readings couldn't be fetched; those stations show without values. */
  partial: boolean
}

/** A state DOT road weather station (RWIS) and its latest reading. */
export interface RoadStation {
  id: string
  source: string
  state: string
  name: string
  route: string
  elevation_ft: number | null
  lat: number
  lon: number
  observed_at: string
  air_temp_f: number | null
  surface_temp_f: number | null
  wind_avg_mph: number | null
  wind_gust_mph: number | null
  wind_dir_deg: number | null
  relative_humidity_pct: number | null
}

export interface RoadWeatherSource {
  name: string
  state: string
  url: string
  ok: boolean
  count: number
}

export interface RoadWeatherResult {
  stations: RoadStation[]
  sources: RoadWeatherSource[]
}

// A trip another tourer has shared, as the Community tab shows it.
export interface CommunityProblem {
  type: string
  cells: string[]
}

// Who shared a trip, as anyone signed in sees them: never an email.
export interface CommunityAuthor {
  id: string
  username: string
  avatar_url: string | null
  // A seeded test account (backend/db/seed/test_data.sql).
  is_test: boolean
}

// GET /api/community/trips: one shared, submitted trip with its routes and
// raw field record.
export interface CommunityTripRow {
  id: string
  code: string
  author: CommunityAuthor
  title: string
  state: string | null
  avalanche_center: string | null
  state_other?: string | null
  status: TripStatus
  start_date: string | null
  shared_at: string
  // The day's forecast danger from Plan 2.0, 1 (Low) to 5 (Extreme); null for none.
  danger_level: number | null
  party: number | null
  problems: CommunityProblem[]
  excerpt: string
  planned_route: RouteGeoJSON | null
  recorded_route: RouteGeoJSON | null
  observations: Observation[]
  snow_tests: SnowProfileTest[]
}

// GET/PUT /api/trips/{id}/share: a trip shared to the Community tab, or null
// while it's private. The summary is what the browser assembled from the plan
// and reflection (api/share.ts); the routes and field record are read live.
export interface TripShare {
  code: string
  shared_at: string
  danger_level: number | null
  party: number | null
  problems: CommunityProblem[]
  excerpt: string
}

export type ShareSummary = Omit<TripShare, 'code' | 'shared_at'>

// A community trip ready for the table and its report: the row with its
// field record built and counted.
export interface CommunityTrip extends Omit<CommunityTripRow, 'observations' | 'snow_tests'> {
  records: { obs: number; tests: number; flags: number }
  // The observations, snow tests, snow profiles, and field notes the author
  // shared, coded as on their trip (OBS-01, PIT-01, ...).
  field_record: FieldEntry[]
}

// GET /api/users/{username}: a profile as other people see it.
export interface PublicProfile {
  id: string
  username: string
  city: string | null
  state: string | null
  avatar_url: string | null
  created_at: string
  is_test: boolean
  shared_trips: number
}

// The planned route's avalanche paths (POST/GET
// /api/trips/{id}/routes/planned/runout): where avalanches could reach the
// route, modelled by Flow-Py from 10 m elevation data and the plan's
// problems, judged against the plan's terrain exposure. A run takes
// minutes, so it's a job: pending, then done or failed.
export type RunoutRules = 'avoid' | 'limited' | 'committing'

export interface RunoutFinding {
  kind: 'steep_slope' | 'runout_path'
  // A flag is terrain the plan said it would stay out of; a warn is what a
  // committing plan takes on knowingly.
  severity: 'flag' | 'warn'
  reason: 'avalanche_terrain' | 'problem_aspect' | 'steep_35' | 'problem_path'
  // Along the route, in metres, as the route profile measures it.
  from_m: number
  to_m: number
  // Indexes into the plan's avalanche_problems.
  problems: number[]
  max_slope_deg?: number
  aspects?: string[]
  path_id?: string
}

export interface RunoutPathProps {
  id: string
  run: string
  alpha_deg: number
  problems: number[]
  max_release_slope_deg: number | null
  release_aspects: string[]
  area_m2: number
  crossings: { from_m: number; to_m: number }[]
}

export interface RunoutSteepProps {
  from_m: number
  to_m: number
  max_slope_deg: number
  aspects: string[]
}

export interface RouteRunout {
  status: 'pending' | 'done' | 'failed'
  // When failed: 'too_large', 'no_elevation_data', or 'failed'.
  error: string | null
  // The route or the problems changed since this run.
  stale: boolean
  started_at: string | null
  finished_at: string | null
  // The plan's exposure as stored, and the rules it was judged by ('' is
  // judged as 'avoid').
  terrain_exposure: string
  rules: RunoutRules
  findings: RunoutFinding[]
  paths: FeatureCollection<Polygon | MultiPolygon, RunoutPathProps> | null
  steep: FeatureCollection<LineString, RunoutSteepProps> | null
  route?: { length_m: number }
  // The settings this check was run with, and the defaults.
  model?: RunoutModel
  default_model?: RunoutModel
  // Vertex's engine; trip runs leave it out.
  engine?: RunoutEngine
  // A com1DFA run's own settings, and their defaults.
  dfa?: DFASettings
  default_dfa?: DFASettings
}

// What runs a Vertex run: the Flow-Py service, AvaFrame's com4FlowPy, or
// AvaFrame's com1DFA. All take the same request and answer the same shape,
// findings included; com1DFA also reads the request's dfa.
export type RunoutEngine = 'flowpy' | 'avaframe' | 'com1dfa'

// The rules a path service applies (flowpy-service/app/pipeline.py, and
// runout.Filters in the backend). Each is on unless a request turns it off.
export interface RunoutFilters {
  // Release cells only on the problems' aspects; off, any aspect releases.
  aspects: boolean
  // One run per problem; off, one merged run (every aspect, and the
  // settings that give the largest paths), whose paths have run 'merged'.
  multi_run: boolean
  // Rule 1: only release cells whose path can reach the track.
  reach_release: boolean
  // Rule 2: only the cells with the energy to go on to the track.
  reach_onward: boolean
  // Rule 3: only the paths that touch the track.
  reach_track: boolean
}

// A Vertex run (backend vertex.go): a route, 1 to 8 problems, the
// settings, and the filters. Each distinct problem makes one run; there's no
// terrain exposure, so the findings are judged as 'avoid'.
export interface VertexRunRequest {
  route: RouteGeoJSON
  problems: { problem_type: string; size: string; cells: string[] }[]
  model: RunoutModel
  filters: RunoutFilters
  engine: RunoutEngine
  // com1DFA's settings, sent only with the com1dfa engine.
  dfa?: DFASettings
}

// The avalanche path model's settings (backend internal/runout, Model). Only
// the accounts in RUNOUT_TUNERS can send their own. Each size class (D1 to
// D5) has its own alpha angle and energy cap; a run uses its problem's.
export interface RunoutModel {
  alpha_d1_deg: number
  alpha_d2_deg: number
  alpha_d3_deg: number
  alpha_d4_deg: number
  alpha_d5_deg: number
  max_z_delta_d1_m: number
  max_z_delta_d2_m: number
  max_z_delta_d3_m: number
  max_z_delta_d4_m: number
  max_z_delta_d5_m: number
  margin_m: number
  // In place of release_slope_min_deg for a loose problem, and of exponent
  // for a wet one.
  loose_release_slope_min_deg: number
  wet_exponent: number
  exponent: number
  flux_threshold: number
  release_slope_min_deg: number
  release_slope_max_deg: number
  track_buffer_m: number
}
