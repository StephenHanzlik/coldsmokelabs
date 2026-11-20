// The Plan form: the structure of the planning log. The topics are the ones
// any avalanche course covers; the wording, order, and grouping are the app's
// own, so keep new copy in its own voice rather than any curriculum's.
// Persistence to the API is not wired yet; drafts live in the browser (see
// planStore.ts) until the plan data model is agreed.

import type { MapArea, MapPoint } from './types'

// Who's going: names only. The form never asks for phone numbers or
// emergency contacts; people keep those in their own phones.
export interface GroupMember {
  name: string
}

// What a group talks through before a tour. Shown as guidance under the
// group's notes, not as boxes to tick.
export const GROUP_TOPICS = [
  'What each person wants out of the day',
  'How much risk each person is comfortable with',
  'Fitness, practice, and gear: is everyone ready for this one?',
  'Anything slowing someone down: an injury, a cold, a short night',
  'How you’ll make calls, and that anyone can say no',
  'Whether the party is the right size: enough people for a rescue, few enough to stay together',
]

// Clockwise from north. The compass picker lays these out on a 3×3 grid.
export const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

export const ASPECT_NAMES: Record<string, string> = {
  N: 'North',
  NE: 'Northeast',
  E: 'East',
  SE: 'Southeast',
  S: 'South',
  SW: 'Southwest',
  W: 'West',
  NW: 'Northwest',
}

// Elevation bands as avalanche forecasts use them, highest first.
export const ELEVATION_BANDS = [
  { key: 'ALP', label: 'Above treeline' },
  { key: 'NTL', label: 'Near treeline' },
  { key: 'BTL', label: 'Below treeline' },
] as const

// Suggestions for the problem type field. Free text is still allowed.
// The North American avalanche danger scale, 1 to 5, with its standard colors.
export const DANGER_LEVELS = [
  { level: 1, name: 'Low', color: '#50b848' },
  { level: 2, name: 'Moderate', color: '#fff200' },
  { level: 3, name: 'Considerable', color: '#f7941e' },
  { level: 4, name: 'High', color: '#ed1c24' },
  { level: 5, name: 'Extreme', color: '#231f20' },
] as const

export type DangerLevel = (typeof DANGER_LEVELS)[number]['level']

const isDangerLevel = (n: unknown): n is DangerLevel => DANGER_LEVELS.some((d) => d.level === n)

// The rating's name, "Considerable", as the app shows it; '' for none. The
// colour, not a number, marks the level. Takes a shared trip's stored
// danger_level too.
export const dangerLabel = (level: number | null) => DANGER_LEVELS.find((x) => x.level === level)?.name ?? ''


export const PROBLEM_TYPES = [
  'Dry loose',
  'Wet loose',
  'Storm slab',
  'Wind slab',
  'Persistent slab',
  'Deep persistent slab',
  'Wet slab',
  'Cornice',
  'Glide',
]

// Where a problem sits, as individual aspect + elevation band cells on the
// rose, e.g. "NE:ALP". A problem can cover NE above treeline and only NE near
// treeline without covering every aspect in every band.
export const cellKey = (aspect: string, band: string) => `${aspect}:${band}`

export const parseCell = (cell: string): [string, string] => {
  const [aspect, band] = cell.split(':')
  return [aspect, band]
}

export interface AvalancheProblem {
  problem_type: string
  size: string
  cells: string[]
  terrain_features: string
  danger_trend_timing: string
}

// Every aspect × band combination, for drafts saved before cells existed.
export const cellsFrom = (aspects: string[], bands: string[]) => aspects.flatMap((a) => bands.map((b) => cellKey(a, b)))

// How much avalanche terrain the group will take on today, from none to
// committing. `short` is the option's name on the form and on the cards. The wording is the app's own, written to fit whatever program or field
// book the planner learned from, so no level uses any one curriculum's terms.
export const TERRAIN_EXPOSURES = [
  {
    value: 'avoid',
    short: 'No avalanche terrain',
    description:
      'Low-angle slopes with nothing steep above the route. The plan for days when the snow, the place, or the group leaves you unsure.',
  },
  {
    value: 'limited',
    short: 'Some avalanche terrain',
    description:
      'A few avalanche slopes, each chosen before you leave, with the rest of the route kept clear of them. Stay off the big paths and the start zones, and watch for terrain traps, cornices overhead, and small slopes that are easy to overlook. Takes experience and careful route finding.',
  },
  {
    value: 'committing',
    short: 'Committing avalanche terrain',
    description:
      'Steep, open, or complex terrain with few ways around the exposure. Only for days when avalanches are unlikely, and even then, pick slopes where a mistake costs less.',
  },
] as const

// Group gear worth sharing out. Shown as guidance under the gear notes, not
// as boxes to tick.
export const GEAR_ITEMS = [
  'First aid kit',
  'Repair kit and tools',
  'Map, compass, and a charged phone or GPS',
  'A way to call for help where there’s no signal',
  'A tarp, bivy, or sled for a long wait or a carry-out',
  'Spare food, water, and a warm layer',
]

export interface PlanningForm {
  date: string
  group: GroupMember[]
  // Anything the group talked through (GROUP_TOPICS). Optional.
  group_notes: string
  weather_factors: string
  // The forecast danger for the day, one rating. Where the forecast rates
  // each elevation band, the planner picks the one for where they're going.
  forecast_danger: DangerLevel | null
  avalanche_problems: AvalancheProblem[]
  advisory_key_message: string
  // TERRAIN_EXPOSURES value, or '' when not picked.
  terrain_exposure: string
  avoid_areas: string
  // The slopes and areas to avoid, drawn on the trip map.
  avoid_map_areas: MapArea[]
  route: string
  alternative_route: string
  turnaround_point: string
  turnaround_time: string
  // The turnaround point on the trip map, [lon, lat].
  turnaround_at: [number, number] | null
  // Spots on the route to stop, regroup, and reassess, on the trip map. Optional.
  check_ins: MapPoint[]
  itinerary_shared_with: string
  // Who carries what (GEAR_ITEMS). Optional.
  gear_notes: string
  confidence_statement: string
}

export const emptyMember = (): GroupMember => ({ name: '' })

export const emptyProblem = (): AvalancheProblem => ({
  problem_type: '',
  size: '',
  cells: [],
  terrain_features: '',
  danger_trend_timing: '',
})

export const emptyPlanningForm = (): PlanningForm => ({
  date: '',
  group: [emptyMember()],
  group_notes: '',
  weather_factors: '',
  forecast_danger: null,
  avalanche_problems: [emptyProblem()],
  advisory_key_message: '',
  terrain_exposure: '',
  avoid_areas: '',
  avoid_map_areas: [],
  route: '',
  alternative_route: '',
  turnaround_point: '',
  turnaround_time: '',
  turnaround_at: null,
  check_ins: [],
  itinerary_shared_with: '',
  gear_notes: '',
  confidence_statement: '',
})

// --- Sections and progress ---------------------------------------------------

export type PlanSectionId = 'group' | 'hazard' | 'terrain' | 'emergency' | 'confidence'

// Where to find the information a section asks for. Opened in a new tab.
export interface SourceLink {
  label: string
  href: string
  region: string
}

// Plan's Conditions section shows the trip's own avalanche center instead, when it has one.
export const FORECAST_LINKS: SourceLink[] = [{ label: 'avalanche.org', href: 'https://avalanche.org/', region: 'US' }]

export const PLAN_SECTIONS: { id: PlanSectionId; no: string; title: string; rule?: string; links?: SourceLink[] }[] = [
  { id: 'group', no: '01', title: 'The party' },
  {
    id: 'hazard',
    no: '02',
    title: 'Conditions',
    // {links} is where the source links read inline: "…forecast at A or B."
    rule: 'Start with today’s avalanche forecast{links}.',
    links: FORECAST_LINKS,
  },
  {
    id: 'terrain',
    no: '03',
    title: 'Route and terrain',
    rule: 'Everyone gets a say, and anyone can call it off.',
  },
  { id: 'emergency', no: '04', title: 'If something goes wrong' },
  { id: 'confidence', no: '05', title: 'Sign-off' },
]

const filled = (s: string) => s.trim().length > 0

export const namedMembers = (form: PlanningForm) => form.group.filter((m) => filled(m.name))

// A problem counts once it says what it is and where it is.
export const describedProblems = (form: PlanningForm) =>
  form.avalanche_problems.filter((p) => filled(p.problem_type) && p.cells.length > 0)

// Each section's progress as items done out of items asked for, one point per
// prompt. The optional notes (the group's talk, the gear) don't count, so
// leaving them blank never reads as unfinished.
export function sectionProgress(form: PlanningForm, id: PlanSectionId): { done: number; total: number } {
  const count = (xs: boolean[]) => ({ done: xs.filter(Boolean).length, total: xs.length })
  switch (id) {
    case 'group':
      return count([namedMembers(form).length > 0])
    case 'hazard':
      return count([
        form.forecast_danger !== null,
        filled(form.weather_factors),
        describedProblems(form).length > 0,
        filled(form.advisory_key_message),
      ])
    case 'terrain':
      return count([
        filled(form.terrain_exposure),
        // Described, drawn on the map, or both.
        filled(form.avoid_areas) || form.avoid_map_areas.length > 0,
        filled(form.route),
        filled(form.alternative_route),
        (filled(form.turnaround_point) || form.turnaround_at !== null) && filled(form.turnaround_time),
      ])
    case 'emergency':
      return count([filled(form.itinerary_shared_with)])
    case 'confidence':
      return count([filled(form.confidence_statement)])
  }
}

export function planProgress(form: PlanningForm): { done: number; total: number } {
  return PLAN_SECTIONS.reduce(
    (acc, s) => {
      const p = sectionProgress(form, s.id)
      return { done: acc.done + p.done, total: acc.total + p.total }
    },
    { done: 0, total: 0 },
  )
}

export const exposureShort = (value: string) => TERRAIN_EXPOSURES.find((m) => m.value === value)?.short ?? ''

export const isMapPoint = (p: unknown): p is MapPoint => {
  const q = p as Partial<MapPoint> | null
  return (
    !!q &&
    typeof q.id === 'string' &&
    typeof q.title === 'string' &&
    Array.isArray(q.at) &&
    q.at.length === 2 &&
    q.at.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

// A stored draft as the form expects it: every field present and of the
// right shape. Fields are carried over as stored, so a field added elsewhere
// survives here; members keep only their names.
export function normalizePlanningForm(raw: unknown): PlanningForm {
  const base = emptyPlanningForm()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<PlanningForm>
  const group = Array.isArray(r.group)
    ? r.group.map((m) => ({ name: m && typeof m === 'object' && typeof m.name === 'string' ? m.name : '' }))
    : []
  return {
    ...base,
    ...r,
    group: group.length > 0 ? group : base.group,
    avalanche_problems: Array.isArray(r.avalanche_problems)
      ? r.avalanche_problems.map(normalizeProblem)
      : base.avalanche_problems,
    avoid_map_areas: Array.isArray(r.avoid_map_areas) ? r.avoid_map_areas : [],
    turnaround_at: Array.isArray(r.turnaround_at) && r.turnaround_at.length === 2 ? r.turnaround_at : null,
    check_ins: Array.isArray(r.check_ins) ? r.check_ins.filter(isMapPoint) : [],
    forecast_danger: isDangerLevel(r.forecast_danger) ? r.forecast_danger : null,
    terrain_exposure: TERRAIN_EXPOSURES.some((m) => m.value === r.terrain_exposure) ? r.terrain_exposure! : '',
  }
}

function normalizeProblem(raw: unknown): AvalancheProblem {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AvalancheProblem>
  return { ...emptyProblem(), ...r, cells: Array.isArray(r.cells) ? r.cells : [] }
}
