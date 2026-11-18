import { api } from './client'
import { dangerLabel, dangerName, describedProblems, exposureShort, namedMembers } from './planForm'
import { loadPlanDraft, syncPlanDraft } from './planStore'
import { FieldEntry, buildFieldRecord } from './records'
import type { CommunityTrip, RouteGeoJSON, Trip } from './types'

// A trip report: what the Trips page shows when a row is opened or the
// Reports view is on. The map, the problem roses, route figures, and one
// short note. Your own trips build it from their plan, field record, reflection,
// and routes; a community trip arrives with it already summarized.

export interface TripReport {
  problems: { type: string; cells: string[] }[]
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  // The trip's avalanche center, named beside the roses; null for none.
  center: string | null
  // One fact beside the roses, such as the forecast danger.
  side: { label: string; value: string } | null
  party: number | null
  records: { obs: number; tests: number; flags: number }
  // The field record itself, in the order it happened.
  record: FieldEntry[]
  note: { label: string; text: string } | null
}

export const isEmptyReport = (r: TripReport) => r.problems.length === 0 && !r.planned && !r.recorded && !r.note

const orNull = <T>(p: Promise<T>) => p.catch(() => null)

export async function loadTripReport(trip: Trip): Promise<TripReport> {
  const [, planned, recorded, observations, tests, reflection] = await Promise.all([
    // Brings the browser's Plan draft up to date first; resolves either way.
    syncPlanDraft(trip.id).then(() => null),
    orNull(api.getRoute(trip.id, 'planned')),
    orNull(api.getRoute(trip.id, 'recorded')),
    api.listObservations(trip.id).catch(() => []),
    api.listSnowTests(trip.id).catch(() => []),
    // No reflection yet answers 404.
    orNull(api.getReflection(trip.id)),
  ])
  const { form } = loadPlanDraft(trip.id)
  const record = buildFieldRecord(observations ?? [], tests ?? [])
  const lessons = reflection?.lessons_learned?.trim()
  const summary = reflection?.summary?.trim()
  const party = namedMembers(form).length
  const exposure = exposureShort(form.terrain_exposure)
  const danger = dangerLabel(form.forecast_danger)

  return {
    problems: describedProblems(form).map((p) => ({ type: p.problem_type.trim(), cells: p.cells })),
    planned: planned?.geojson ?? null,
    recorded: recorded?.geojson ?? null,
    center: trip.avalanche_center ?? null,
    side: danger
      ? { label: 'Forecast danger', value: danger }
      : exposure
        ? { label: 'Terrain exposure', value: exposure }
        : form.turnaround_time
          ? { label: 'Turnaround', value: form.turnaround_time }
          : null,
    party: party > 0 ? party : null,
    records: {
      obs: record.filter((e) => e.kind === 'observation').length,
      tests: record.filter((e) => e.kind === 'test' || e.kind === 'profile').length,
      flags: record.filter((e) => e.badges.some((b) => b.tone === 'flag')).length,
    },
    record,
    note: lessons
      ? { label: 'Lesson learned', text: lessons }
      : summary
        ? { label: 'Reflection summary', text: summary }
        : form.route.trim()
          ? { label: 'Planned route', text: form.route.trim() }
          : null,
  }
}

// Only finished reports are shared for now: a trip has to be submitted before
// it shows on the Community tab. Plans and trips still in Tour stay private.
export const isSharedReport = (t: CommunityTrip) => t.status === 'submitted'

export function communityReport(t: CommunityTrip): TripReport {
  return {
    problems: t.problems,
    planned: t.planned_route,
    recorded: t.recorded_route,
    center: t.avalanche_center,
    side: t.danger ? { label: 'Forecast danger', value: dangerName(t.danger) } : null,
    party: t.party,
    records: t.records,
    record: t.field_record,
    note: t.excerpt ? { label: 'Lesson learned', text: t.excerpt } : null,
  }
}
