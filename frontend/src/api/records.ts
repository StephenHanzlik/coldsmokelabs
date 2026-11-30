import type { Observation, ObservationType, SnowProfileTest, SnowTestType, Trip, TripStatus } from './types'
import { SnowProfileData, profileOf, profileTitle } from './snowProfile'
import { avalancheFacts, avalancheOf } from './avalanche'

// --- Trips -------------------------------------------------------------------

export type Phase = 'plan' | 'tour' | 'reflect'

// The longest trip name, in characters; the backend refuses a longer one.
export const MAX_TRIP_TITLE = 120

// The three phases, one tab each, named like the status a trip has while in it.
export const PHASES: { id: Phase; label: string; status: TripStatus }[] = [
  { id: 'plan', label: 'Plan', status: 'plan' },
  { id: 'tour', label: 'Tour', status: 'tour' },
  { id: 'reflect', label: 'Reflect', status: 'reflect' },
]

// A trip's four statuses in order: the three phases, then Submitted once the
// reflection is submitted, which is where a trip ends.
export const STATUSES: { status: TripStatus; label: string; phase: Phase }[] = [
  { status: 'plan', label: 'Plan', phase: 'plan' },
  { status: 'tour', label: 'Tour', phase: 'tour' },
  { status: 'reflect', label: 'Reflect', phase: 'reflect' },
  { status: 'submitted', label: 'Submitted', phase: 'reflect' },
]

export const phaseOf = (status: TripStatus | string | null | undefined): Phase =>
  STATUSES.find((s) => s.status === status)?.phase ?? 'plan'

export const phaseLabel = (status: TripStatus | string | null | undefined) =>
  STATUSES.find((s) => s.status === status)?.label ?? 'Plan'

// Sheet numbers count trips in the order they were created: 001, 002, …
// Derived on the client so nothing new needs storing.
export function sheetNumbers(trips: Trip[]): Map<string, string> {
  const ordered = [...trips].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return new Map(ordered.map((t, i) => [t.id, String(i + 1).padStart(3, '0')]))
}

export const isInProgress = (t: Trip) => t.status !== 'submitted'

// --- Field record ------------------------------------------------------------

// Small extras ride in the existing JSON columns (observations.data,
// snow_profile_tests.results) until they get real columns. Entries from
// before the Where and Why it matters fields were dropped may also hold
// location_name and relevance there; nothing reads them.
export interface FieldContext {
  kind?: string
  result?: string
}

export const contextOf = (json: unknown): FieldContext =>
  json && typeof json === 'object' ? (json as FieldContext) : {}

export const OBSERVATION_TYPES: { value: ObservationType; label: string }[] = [
  { value: 'avalanche', label: 'Avalanche' },
  { value: 'red_flag', label: 'Red flag' },
  { value: 'weather', label: 'Weather' },
  { value: 'terrain', label: 'Terrain' },
  { value: 'general', label: 'General' },
]

export const SNOW_TEST_TYPES: { value: SnowTestType; label: string; short: string; help?: string }[] = [
  { value: 'extended_column_test', label: 'Extended column test', short: 'ECT', help: 'e.g. ECTP 14 (propagated on tap 14)' },
  { value: 'compression_test', label: 'Compression test', short: 'CT', help: 'e.g. CT 18 Q2 (tap 18, planar fracture)' },
  { value: 'propagation_saw_test', label: 'Propagation saw test', short: 'PST', help: 'e.g. PST 45/100 End' },
  { value: 'pit_profile', label: 'Pit profile', short: 'Pit' },
  { value: 'other', label: 'Other', short: 'Other' },
]

export const FIELD_NOTE_KINDS = [
  { value: 'plan_change', label: 'Plan change' },
  { value: 'tactic', label: 'Tactic used to reduce risk' },
] as const

export type EntryKind = 'observation' | 'test' | 'profile' | 'note'

export interface FieldEntry {
  id: string
  kind: EntryKind
  code: string
  at: string
  // tone marks a red flag, for counting; it draws like any other badge.
  badges: { label: string; tone?: 'flag' }[]
  title: string
  body?: string
  facts?: { label: string; value: string }[]
  // Layers of a full snow profile, drawn in the entry.
  profile?: SnowProfileData
  // Where it was, [lon, lat], when a point was picked: puts it on the trip map.
  point?: [number, number]
  // An avalanche's outline, crown to toe, as [lon, lat] rings.
  outline?: [number, number][][]
}

const pointOf = (lat: number | null, lon: number | null): [number, number] | undefined =>
  lat != null && lon != null ? [lon, lat] : undefined

const firstLine = (s: string | null | undefined) => (s ?? '').split('\n')[0].trim()

// A snow test row that carries a full layer-by-layer profile.
export const isSnowProfile = (t: SnowProfileTest) => profileOf(t.results) !== null

// Merges observations, snow tests, snow profiles, and field notes into one
// timeline with stable codes (OBS-01, TEST-01, PIT-01, NOTE-01) in the order
// they happened.
export function buildFieldRecord(observations: Observation[], tests: SnowProfileTest[]): FieldEntry[] {
  const entries: Omit<FieldEntry, 'code'>[] = []

  for (const o of observations) {
    const ctx = contextOf(o.data)
    if (ctx.kind) {
      const kind = FIELD_NOTE_KINDS.find((k) => k.value === ctx.kind)
      entries.push({
        id: o.id,
        kind: 'note',
        at: o.observed_at,
        badges: [{ label: kind?.label ?? 'Note' }],
        title: firstLine(o.notes) || 'Field note',
        body: (o.notes ?? '').split('\n').slice(1).join('\n').trim() || undefined,
      })
      continue
    }
    const type = OBSERVATION_TYPES.find((t) => t.value === o.observation_type)
    const avalanche = o.observation_type === 'avalanche' ? avalancheOf(o.data) : null
    const facts = avalanche ? avalancheFacts(avalanche) : []
    entries.push({
      id: o.id,
      kind: 'observation',
      at: o.observed_at,
      badges: [{ label: type?.label ?? 'Observation', tone: o.observation_type === 'red_flag' ? 'flag' : undefined }],
      title: firstLine(o.notes) || `${type?.label ?? 'General'} observation`,
      body: (o.notes ?? '').split('\n').slice(1).join('\n').trim() || undefined,
      facts: facts.length ? facts : undefined,
      point: pointOf(o.latitude, o.longitude),
      outline: avalanche?.outline?.length ? avalanche.outline : undefined,
    })
  }

  for (const t of tests) {
    const ctx = contextOf(t.results)
    const type = SNOW_TEST_TYPES.find((x) => x.value === t.test_type)
    const facts: { label: string; value: string }[] = []
    if (t.aspect) facts.push({ label: 'Aspect', value: t.aspect })
    if (t.slope_angle_deg != null) facts.push({ label: 'Slope', value: `${t.slope_angle_deg}°` })
    if (t.elevation_m != null) facts.push({ label: 'Elevation', value: `${Math.round(t.elevation_m * 3.28084).toLocaleString()} ft` })
    const profile = profileOf(t.results)
    if (profile) {
      if (profile.snow_depth_cm != null) facts.push({ label: 'Snow depth', value: `${profile.snow_depth_cm} cm` })
      entries.push({
        id: t.id,
        kind: 'profile',
        at: t.recorded_at,
        badges: [{ label: 'Snow profile' }],
        title: firstLine(t.notes) || profileTitle(profile),
        body: (t.notes ?? '').split('\n').slice(1).join('\n').trim() || undefined,
        facts,
        profile,
        point: pointOf(t.latitude, t.longitude),
      })
      continue
    }
    entries.push({
      id: t.id,
      kind: 'test',
      at: t.recorded_at,
      badges: [{ label: type?.label ?? 'Snow test' }],
      title: ctx.result || firstLine(t.notes) || type?.label || 'Snow test',
      body: ctx.result ? t.notes ?? undefined : undefined,
      facts,
      point: pointOf(t.latitude, t.longitude),
    })
  }

  entries.sort((a, b) => a.at.localeCompare(b.at))
  const counters: Record<EntryKind, number> = { observation: 0, test: 0, profile: 0, note: 0 }
  const prefix: Record<EntryKind, string> = { observation: 'OBS', test: 'TEST', profile: 'PIT', note: 'NOTE' }
  return entries.map((e) => {
    counters[e.kind] += 1
    return { ...e, code: `${prefix[e.kind]}-${String(counters[e.kind]).padStart(2, '0')}` }
  })
}

// --- Time helpers ------------------------------------------------------------

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })

export const formatShortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// A datetime-local value (YYYY-MM-DDTHH:mm) for the trip's first day at the
// given time, falling back to today.
export function defaultEntryTime(startDate: string | null, time = '09:00'): string {
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${startDate ?? today}T${time}`
}

export const localInputToIso = (value: string) => (value ? new Date(value).toISOString() : undefined)

// The other way: a stored time as a datetime-local value on this browser's
// clock, for editing an entry.
export function isoToLocalInput(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

// Elevation is entered in feet and stored in metres, to a tenth so a whole
// number of feet reads back as entered (3,000 ft, not 2,999).
export const feetToMetres = (ft: string) => Math.round((Number(ft) / 3.28084) * 10) / 10
export const metresToFeetInput = (m: number | null) => (m == null ? '' : String(Math.round(m * 3.28084)))
