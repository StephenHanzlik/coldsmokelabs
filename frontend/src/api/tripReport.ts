import { api } from './client'
import { dangerLabel, describedProblems, exposureShort, namedMembers } from './planForm'
import { loadPlanDraft, syncPlanDraft } from './planStore'
import { FieldEntry, buildFieldRecord } from './records'
import type { CommunityTrip, MapArea, MapPoint, RouteGeoJSON, Trip } from './types'
import type { TurnaroundPin } from '../map/useTurnaroundPin'
import { areaAcres, areaCode, formatAcres } from '../map/useDrawAreas'
import { checkInCode } from '../map/useCheckInPins'

// A trip report: what the Trips page shows when a row is opened or the
// Reports view is on. The map, the problem roses, route figures, and one
// short note. Your own trips build it from their plan, field record, reflection,
// and routes; a community trip arrives with it already summarized.

// A spot on the plan's map, listed beside the field record: a slope to avoid,
// the turnaround, or a check-in. `meta` is its metadata (acreage or time).
export interface PlanSpot {
  code: string
  kind: 'area' | 'turnaround' | 'check-in'
  title: string
  // Metadata beside the name, or null for none.
  meta: string | null
}

export interface TripReport {
  problems: { type: string; cells: string[] }[]
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  // The trip's avalanche center, named beside the roses; null for none.
  center: string | null
  // One fact beside the roses, such as the forecast danger.
  side: { label: string; value: string } | null
  party: number | null
  // The plan's spots, named as the Plan tab names them, and its slopes to
  // avoid, turnaround, and check-ins, drawn on the map; null for a community
  // trip, which shares its party size only.
  plan: { spots: PlanSpot[]; areas: MapArea[]; turnaround: TurnaroundPin | null; checkIns: MapPoint[] } | null
  records: { obs: number; tests: number; flags: number }
  // The field record itself, in the order it happened.
  record: FieldEntry[]
  note: { label: string; text: string } | null
}

const hasPlanSpots = (p: TripReport['plan']) => !!p && p.spots.length > 0

export const isEmptyReport = (r: TripReport) =>
  r.problems.length === 0 && !r.planned && !r.recorded && !r.note && r.party === null && !hasPlanSpots(r.plan)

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
  const spots: PlanSpot[] = [
    ...form.avoid_map_areas.map((a, i) => ({
      code: areaCode(i),
      kind: 'area' as const,
      title: a.title.trim() || 'Unnamed area',
      meta: formatAcres(areaAcres(a)),
    })),
    ...(form.turnaround_time || form.turnaround_point.trim() || form.turnaround_at
      ? [
          {
            code: 'TURN',
            kind: 'turnaround' as const,
            title: form.turnaround_point.trim() || 'Turnaround',
            meta: form.turnaround_time || 'No time set',
          },
        ]
      : []),
    ...form.check_ins.map((c, i) => ({
      code: checkInCode(i),
      kind: 'check-in' as const,
      title: c.title.trim() || 'Unnamed check-in',
      meta: null,
    })),
  ]

  return {
    problems: describedProblems(form).map((p) => ({ type: p.problem_type.trim(), cells: p.cells })),
    planned: planned?.geojson ?? null,
    recorded: recorded?.geojson ?? null,
    center: trip.avalanche_center,
    side: danger
      ? { label: 'Forecast danger', value: danger }
      : exposure
        ? { label: 'Terrain', value: exposure }
        : form.turnaround_time
          ? { label: 'Turnaround', value: form.turnaround_time }
          : null,
    party: party > 0 ? party : null,
    plan: {
      spots,
      areas: form.avoid_map_areas,
      // Labelled as Reflect's map labels it: "12:30 · Treeline".
      turnaround: form.turnaround_at
        ? { at: form.turnaround_at, title: [form.turnaround_time, form.turnaround_point.trim()].filter(Boolean).join(' · ') }
        : null,
      checkIns: form.check_ins,
    },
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
    side: t.danger_level ? { label: 'Forecast danger', value: dangerLabel(t.danger_level) } : null,
    party: t.party,
    plan: null,
    records: t.records,
    record: t.field_record,
    note: t.excerpt ? { label: 'Lesson learned', text: t.excerpt } : null,
  }
}
