import { api } from './client'
import { describedProblems, mindsetShort, namedMembers } from './planForm'
import { loadPlanDraft } from './planStore'
import { FieldEntry, buildFieldRecord } from './records'
import { routeStats } from './routeFile'
import type { CommunityTrip, RouteGeoJSON, Trip } from './types'

// A trip report: what the Trips page shows when a row is opened or the
// Reports view is on. The map, the problem roses, route figures, and one
// short note. Your own trips build it from their plan, field record, debrief,
// and routes; a community trip arrives with it already summarized.

export interface TripReport {
  problems: { type: string; cells: string[] }[]
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  // One fact beside the roses, such as the forecast danger.
  side: { label: string; value: string } | null
  party: number | null
  records: { obs: number; tests: number; flags: number }
  // The field record itself, in the order it happened.
  record: FieldEntry[]
  note: { label: string; text: string } | null
}

export const isEmptyReport = (r: TripReport) => r.problems.length === 0 && !r.planned && !r.recorded && !r.note

// The recorded track came in well short of the planned route.
export function turnedAround(r: TripReport): boolean {
  if (!r.planned || !r.recorded) return false
  return routeStats(r.recorded).distanceM < routeStats(r.planned).distanceM * 0.85
}

const orNull = <T>(p: Promise<T>) => p.catch(() => null)

export async function loadTripReport(trip: Trip): Promise<TripReport> {
  const [planned, recorded, observations, tests, debrief] = await Promise.all([
    orNull(api.getRoute(trip.id, 'planned')),
    orNull(api.getRoute(trip.id, 'recorded')),
    api.listObservations(trip.id).catch(() => []),
    api.listSnowTests(trip.id).catch(() => []),
    // No debrief yet answers 404.
    orNull(api.getDebrief(trip.id)),
  ])
  const { form } = loadPlanDraft(trip.id)
  const record = buildFieldRecord(observations ?? [], tests ?? [])
  const lessons = debrief?.lessons_learned?.trim()
  const summary = debrief?.summary?.trim()
  const party = namedMembers(form).length
  const mindset = mindsetShort(form.terrain_mindset)

  return {
    problems: describedProblems(form).map((p) => ({ type: p.problem_type.trim(), cells: p.cells })),
    planned: planned?.geojson ?? null,
    recorded: recorded?.geojson ?? null,
    side: mindset
      ? { label: 'Terrain mindset', value: mindset }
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
        ? { label: 'Debrief summary', text: summary }
        : form.route.trim()
          ? { label: 'Planned route', text: form.route.trim() }
          : null,
  }
}

// Only finished reports are shared for now: a trip has to be debriefed before
// it shows on the Community tab. Plans and trips still in Ride stay private.
export const isSharedReport = (t: CommunityTrip) => t.status === 'debriefed'

export function communityReport(t: CommunityTrip): TripReport {
  return {
    problems: t.problems,
    planned: t.planned_route,
    recorded: t.recorded_route,
    side: { label: 'Forecast', value: t.danger },
    party: t.party,
    records: t.records,
    record: t.field_record,
    note: { label: 'Lesson learned', text: t.excerpt },
  }
}
