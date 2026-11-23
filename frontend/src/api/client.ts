import type {
  PlanCheckResult, AuthOptions, BBox, PointForecast, RouteForecast, RoadWeatherResult, SnotelResult, CommunityTrip, CommunityTripRow, Profile, PublicProfile, RemotePlanDraft, PlanEvent, PlanSnapshot, Reflection, Observation, RouteGeoJSON, RouteKind, RouteRunout,
  RunoutPlaygroundRequest, ShareSummary, SnowProfileTest, Trip, TripRoute, TripShare, ForecastZones, Place } from './types'
import { mockApi } from './mock'
import { zonesOfCenter } from './centerForecast'
import { fromCommunityRow } from './community'
import { placeRoutePoints, plannerForecastQuery } from './routeForecast'
import { IS_DEMO } from './demo'

// In dev the API runs on localhost:8080. In a production build the Worker
// serves both the app and /api, so calls go to the same origin.
const BASE_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')

// `npm run dev:mock` sets this, so the frontend can be worked on without the
// backend running. Production builds never set it.
export const USING_MOCK_API = import.meta.env.VITE_MOCK_API === '1'

// The demo (api/demo.ts) runs on the mock API too, picked when the page loads.

// An API error, with the HTTP status and the server's own message (the
// `error` field of its JSON body) so forms can show it as written.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

// A 404 from either API: the real one throws ApiError with the status, mock
// mode an Error whose message starts "404".
export const isNotFound = (e: unknown) =>
  e instanceof ApiError ? e.status === 404 : String(e).includes('404')

// Fired when the API says the session is gone (expired, signed out
// elsewhere, password changed), so the app can show the sign-in screen.
export const SIGNED_OUT_EVENT = 'coldsmokelabs:signed-out'

async function request<T>(path: string, init?: RequestInit & { quiet401?: boolean }): Promise<T> {
  // JSON bodies are labelled as such; a Blob (an image) carries its own type,
  // and a request without a body gets no Content-Type, which also spares
  // plain GETs a CORS preflight in dev.
  const jsonBody = typeof init?.body === 'string'
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    // Sends the session cookie. Needed in dev, where the API is another
    // origin (localhost:8080); same-origin in production.
    credentials: 'include',
    headers: jsonBody ? { 'Content-Type': 'application/json', ...init?.headers } : init?.headers,
  })
  if (!res.ok) {
    const text = await res.text()
    let message = text || res.statusText
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? message
    } catch {
      // not JSON: keep the text
    }
    if (res.status === 401 && !init?.quiet401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
    throw new ApiError(res.status, message)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

// An avatar_url from the API as an <img> src.
export function apiUrl(path: string): string {
  return path.startsWith('data:') || path.startsWith('blob:') ? path : `${BASE_URL}${path}`
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

// A trip's details, as New trip and the trip header's edit send them. A trip
// is in a state or somewhere typed as state_other, never both, and only a
// state's trip has an avalanche center, one that covers the state. The name
// is trimmed, and at most MAX_TRIP_TITLE characters.
export interface TripDetailsInput {
  title: string
  state: string | null
  state_other: string | null
  avalanche_center: string | null
  avalanche_zone: string | null
  start_date: string | null // YYYY-MM-DD
  start_time: string | null // HH:MM
}

const httpApi = {
  // null when nobody is signed in.
  me: () =>
    request<Profile>('/api/me', { quiet401: true }).catch((e) => {
      if (e instanceof ApiError && e.status === 401) return null
      throw e
    }),
  login: (input: { email: string; password: string }) =>
    request<Profile>('/api/auth/login', { ...json('POST', input), quiet401: true }),
  // What the sign-in page can offer: sign-up, and password reset by email.
  authOptions: () => request<AuthOptions>('/api/auth/options'),
  // Sign-up and password reset each email a six-digit code to the address;
  // the second call, with the code, creates the account or sets the
  // password, and signs in.
  signup: (input: { email: string; username: string; password: string; product_news: boolean }) =>
    request<{ email: string }>('/api/auth/signup', json('POST', input)),
  verifySignup: (input: { email: string; code: string }) =>
    request<Profile>('/api/auth/signup/verify', { ...json('POST', input), quiet401: true }),
  requestPasswordReset: (input: { email: string }) =>
    request<{ email: string }>('/api/auth/password-reset', json('POST', input)),
  resetPassword: (input: { email: string; code: string; password: string }) =>
    request<Profile>('/api/auth/password-reset/confirm', { ...json('POST', input), quiet401: true }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  updateProfile: (input: { username: string; city: string; state: string }) =>
    request<Profile>('/api/me', json('PUT', input)),
  changeEmail: (input: { email: string; current_password: string }) =>
    request<Profile>('/api/me/email', json('PUT', input)),
  changePassword: (input: { current_password: string; new_password: string }) =>
    request<void>('/api/me/password', json('PUT', input)),
  setProductNews: (subscribed: boolean) => request<Profile>('/api/me/product-news', json('PUT', { subscribed })),
  uploadAvatar: (image: Blob) => request<Profile>('/api/me/avatar', { method: 'PUT', body: image }),
  deleteAvatar: () => request<Profile>('/api/me/avatar', { method: 'DELETE' }),
  // Deletes the account and everything it holds, and signs out. The username
  // is typed out to confirm; the backend checks it and the password.
  deleteAccount: (input: { username: string; current_password: string }) =>
    request<void>('/api/me', { ...json('DELETE', input), quiet401: true }),

  listTrips: () => request<Trip[]>('/api/trips'),
  // Shared, submitted trips, everyone's or one author's.
  listCommunityTrips: (author?: string): Promise<CommunityTrip[]> =>
    request<CommunityTripRow[]>(`/api/community/trips${author ? `?author=${encodeURIComponent(author)}` : ''}`).then((rows) =>
      rows.map(fromCommunityRow),
    ),
  // null when no one has that username.
  getPublicProfile: (username: string) =>
    request<PublicProfile>(`/api/users/${encodeURIComponent(username)}`).catch((e) => {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }),
  createTrip: (input: TripDetailsInput) =>
    request<Trip>('/api/trips', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  getTrip: (tripId: string) => request<Trip>(`/api/trips/${tripId}`),
  // Takes the trip's plan, field record, routes, and reflection with it.
  deleteTrip: (tripId: string) => request<void>(`/api/trips/${tripId}`, { method: 'DELETE' }),
  // Fields left out keep their values. The result is checked as a new trip
  // is, so a move to another state sends its center too.
  updateTrip: (tripId: string, input: Partial<TripDetailsInput>) =>
    request<Trip>(`/api/trips/${tripId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  updateTripStatus: (tripId: string, status: string) =>
    request<Trip>(`/api/trips/${tripId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // The Plan draft (api/planStore.ts syncs it); null before the first save.
  getPlanDraft: (tripId: string) => request<RemotePlanDraft | null>(`/api/trips/${tripId}/plan/draft`),
  putPlanDraft: (tripId: string, draft: { form: unknown; savedAt: string | null; signedOffAt: string | null; snapshot?: PlanSnapshot | null }) =>
    request<RemotePlanDraft | null>(`/api/trips/${tripId}/plan/draft`, {
      method: 'PUT',
      body: JSON.stringify({ form: draft.form, saved_at: draft.savedAt, signed_off_at: draft.signedOffAt, snapshot: draft.snapshot ?? null }),
    }),
  // Unlocks a signed-off plan, with a note saying why. The server keeps the log.
  reopenPlan: (tripId: string, note: string) =>
    request<RemotePlanDraft | null>(`/api/trips/${tripId}/plan/reopen`, { method: 'POST', body: JSON.stringify({ note }) }),
  getPlanEvents: (tripId: string) => request<PlanEvent[]>(`/api/trips/${tripId}/plan/events`),
  // Buddy Check's first step: rules and a text check on the stored draft.
  postPlanCheck: (tripId: string) => request<PlanCheckResult>(`/api/trips/${tripId}/plan/check`, { method: 'POST' }),

  // null when the trip has no route of that kind yet.
  getRoute: (tripId: string, kind: RouteKind) => request<TripRoute | null>(`/api/trips/${tripId}/routes/${kind}`),
  saveRoute: (tripId: string, kind: RouteKind, input: { file_name: string; geojson: RouteGeoJSON }) =>
    request<TripRoute>(`/api/trips/${tripId}/routes/${kind}`, { method: 'PUT', body: JSON.stringify(input) }),
  // Open to anyone on the trip, unlike the Conditions page's point forecast.
  getRouteForecast: (tripId: string) => request<RouteForecast | null>(`/api/trips/${tripId}/routes/planned/forecast`),
  // The Route planner's route, before it's a trip's, around a day
  // (YYYY-MM-DD). The browser places the three points, as the backend places
  // a trip's, and keeps their distances along the line.
  getPlannerRouteForecast: (geojson: RouteGeoJSON, date: string): Promise<RouteForecast> => {
    const placed = placeRoutePoints(geojson)
    if (!placed) return Promise.resolve({ status: 'no_elevations', freezing_level_ft: null, points: [] })
    return request<RouteForecast>(`/api/conditions/route-forecast?${plannerForecastQuery(placed, date)}`).then((f) => ({
      ...f,
      points: f.points.map((p) => ({ ...p, distance_m: placed.find((q) => q.role === p.role)?.distance_m ?? null })),
    }))
  },
  // The Flow-Py playground (RUNOUT_TUNERS only; 404 for anyone else): the
  // caller's last run, or null; and a new run on the route, problems,
  // exposure, and settings sent.
  getRunoutPlayground: () => request<RouteRunout | null>('/api/runout/playground'),
  startRunoutPlayground: (body: RunoutPlaygroundRequest) => request<RouteRunout>('/api/runout/playground', json('POST', body)),
  deleteRoute: (tripId: string, kind: RouteKind) =>
    request<void>(`/api/trips/${tripId}/routes/${kind}`, { method: 'DELETE' }),

  listObservations: (tripId: string) => request<Observation[]>(`/api/trips/${tripId}/observations`),
  createObservation: (tripId: string, input: Record<string, unknown>) =>
    request<Observation>(`/api/trips/${tripId}/observations`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  // An edit replaces the whole entry with the body, as a create would write
  // it; leaving out the time keeps the entry's own.
  updateObservation: (tripId: string, id: string, input: Record<string, unknown>) =>
    request<Observation>(`/api/trips/${tripId}/observations/${id}`, json('PUT', input)),
  deleteObservation: (tripId: string, id: string) =>
    request<void>(`/api/trips/${tripId}/observations/${id}`, { method: 'DELETE' }),

  listSnowTests: (tripId: string) => request<SnowProfileTest[]>(`/api/trips/${tripId}/snow-tests`),
  createSnowTest: (tripId: string, input: Record<string, unknown>) =>
    request<SnowProfileTest>(`/api/trips/${tripId}/snow-tests`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateSnowTest: (tripId: string, id: string, input: Record<string, unknown>) =>
    request<SnowProfileTest>(`/api/trips/${tripId}/snow-tests/${id}`, json('PUT', input)),
  deleteSnowTest: (tripId: string, id: string) =>
    request<void>(`/api/trips/${tripId}/snow-tests/${id}`, { method: 'DELETE' }),

  getReflection: (tripId: string) => request<Reflection>(`/api/trips/${tripId}/reflection`),
  upsertReflection: (tripId: string, input: Partial<Reflection>) =>
    request<Reflection>(`/api/trips/${tripId}/reflection`, { method: 'PUT', body: JSON.stringify(input) }),
  submitReflection: (tripId: string) =>
    request<Reflection>(`/api/trips/${tripId}/reflection/submit`, { method: 'POST' }),

  // The trip's Community share; null while it's private.
  getShare: (tripId: string) => request<TripShare | null>(`/api/trips/${tripId}/share`),
  // Shares a submitted trip, or refreshes the summary of one already shared.
  shareTrip: (tripId: string, summary: ShareSummary) =>
    request<TripShare>(`/api/trips/${tripId}/share`, json('PUT', summary)),
  unshareTrip: (tripId: string) => request<void>(`/api/trips/${tripId}/share`, { method: 'DELETE' }),

  // Where the Conditions map opens: the signed-in user's profile city, or
  // null without one (or when it can't be found).
  getConditionsHome: () => request<{ home: Place | null }>('/api/conditions/home').then((r) => r.home),
  getAvalancheZones: () => request<ForecastZones>('/api/conditions/avalanche-zones'),
  // One center's zones, with today's ratings, for Plan's Conditions section.
  // The same layer as the map's (the browser keeps it ten minutes), cut to one center.
  getCenterZones: (centerId: string) =>
    request<ForecastZones>('/api/conditions/avalanche-zones').then((fc) => zonesOfCenter(fc, centerId)),
  // Open-Meteo at a clicked point, in elevation bands around the ground
  // there (metres) when the browser has it; without one, the backend looks
  // it up.
  getPointForecast: (lat: number, lon: number, elevationM?: number | null) =>
    request<PointForecast>(
      `/api/conditions/forecast?lat=${lat}&lon=${lon}${elevationM != null ? `&elevation_m=${Math.round(elevationM)}` : ''}`,
    ),
  // The Conditions map's station layers. An aborted read (the map moved
  // on) rejects with the browser's AbortError.
  getSnotel: (bbox: BBox, signal?: AbortSignal) =>
    request<SnotelResult>(`/api/conditions/snotel?bbox=${bbox.join(',')}`, { signal }),
  getRoadWeather: (bbox: BBox, signal?: AbortSignal) =>
    request<RoadWeatherResult>(`/api/conditions/road?bbox=${bbox.join(',')}`, { signal }),
}

export type Api = typeof httpApi

export const api: Api = USING_MOCK_API || IS_DEMO ? mockApi : httpApi
