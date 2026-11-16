import type { CommunityTrip, Debrief, Observation, Plan, RouteGeoJSON, RouteKind, SnowProfileTest, Trip, TripRoute, WeatherSummary } from './types'
import { mockApi } from './mock'

// In dev the API runs on localhost:8080. In a production build the Worker
// serves both the app and /api, so calls go to the same origin.
const BASE_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')

// Seeded by db/seed/seed.sql. Stands in for auth until the real thing exists.
export const DEMO_USER_ID = '00000000-0000-0000-0000-000000000001'

// `npm run dev:mock` sets this, so the frontend can be worked on without the
// backend running. Production builds never set it.
export const USING_MOCK_API = import.meta.env.VITE_MOCK_API === '1'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`${res.status} ${res.statusText}: ${body}`)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

const httpApi = {
  listTrips: () => request<Trip[]>('/api/trips'),
  // Sharing isn't built, so there's no endpoint yet and nobody has shared a
  // trip. The mock API returns sample shared trips.
  listCommunityTrips: (): Promise<CommunityTrip[]> => Promise.resolve([]),
  createTrip: (input: { title: string; state: string; start_date?: string; end_date?: string }) =>
    request<Trip>('/api/trips', {
      method: 'POST',
      body: JSON.stringify({ owner_id: DEMO_USER_ID, ...input }),
    }),
  getTrip: (tripId: string) => request<Trip>(`/api/trips/${tripId}`),
  // Takes the trip's plan, field record, routes, and debrief with it.
  deleteTrip: (tripId: string) => request<void>(`/api/trips/${tripId}`, { method: 'DELETE' }),
  updateTripStatus: (tripId: string, status: string) =>
    request<Trip>(`/api/trips/${tripId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getPlan: (tripId: string) => request<Plan>(`/api/trips/${tripId}/plan`),
  upsertPlan: (tripId: string, input: Partial<Plan>) =>
    request<Plan>(`/api/trips/${tripId}/plan`, { method: 'PUT', body: JSON.stringify(input) }),
  signOffPlan: (tripId: string) =>
    request<Plan>(`/api/trips/${tripId}/plan/sign-off`, { method: 'POST' }),

  // null when the trip has no route of that kind yet.
  getRoute: (tripId: string, kind: RouteKind) => request<TripRoute | null>(`/api/trips/${tripId}/routes/${kind}`),
  saveRoute: (tripId: string, kind: RouteKind, input: { file_name: string; geojson: RouteGeoJSON }) =>
    request<TripRoute>(`/api/trips/${tripId}/routes/${kind}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteRoute: (tripId: string, kind: RouteKind) =>
    request<void>(`/api/trips/${tripId}/routes/${kind}`, { method: 'DELETE' }),

  listObservations: (tripId: string) => request<Observation[]>(`/api/trips/${tripId}/observations`),
  createObservation: (tripId: string, input: Record<string, unknown>) =>
    request<Observation>(`/api/trips/${tripId}/observations`, {
      method: 'POST',
      body: JSON.stringify({ created_by: DEMO_USER_ID, ...input }),
    }),

  listSnowTests: (tripId: string) => request<SnowProfileTest[]>(`/api/trips/${tripId}/snow-tests`),
  createSnowTest: (tripId: string, input: Record<string, unknown>) =>
    request<SnowProfileTest>(`/api/trips/${tripId}/snow-tests`, {
      method: 'POST',
      body: JSON.stringify({ created_by: DEMO_USER_ID, ...input }),
    }),

  getDebrief: (tripId: string) => request<Debrief>(`/api/trips/${tripId}/debrief`),
  upsertDebrief: (tripId: string, input: Partial<Debrief>) =>
    request<Debrief>(`/api/trips/${tripId}/debrief`, { method: 'PUT', body: JSON.stringify(input) }),
  submitDebrief: (tripId: string) =>
    request<Debrief>(`/api/trips/${tripId}/debrief/submit`, { method: 'POST' }),

  getWeather: (lat: number, lon: number) =>
    request<WeatherSummary>(`/api/weather?lat=${lat}&lon=${lon}`),
}

export type Api = typeof httpApi

export const api: Api = USING_MOCK_API ? mockApi : httpApi
