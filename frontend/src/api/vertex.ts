import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { DEFAULT_DFA, type DFASettings } from './dfa'
import type { RouteGeoJSON, RouteRunout, RunoutEngine, RunoutFilters, RunoutModel, RunoutPathProps, VertexRunRequest } from './types'

// Vertex's problems, filters, map layers, and request (pages/VertexPage.tsx).
//
// Each problem keeps its own id and colour from when it's added, so its
// layer keeps its colour when another problem is removed. A run's paths name
// the problems they belong to by index into the problems it was run with
// (the backend's MatchRuns), so the page keeps a copy of those (ranProblems)
// and draws the layers from it. A path that belongs to two problems (two
// problems that make the same run) is drawn once per layer, in each colour.
// With multi_run off the services merge every run into one (run 'merged'),
// and its paths are one layer of their own.

export interface VertexProblem {
  id: string
  color: string
  problem_type: string
  size: string
  aspects: string[]
}

// The services take at most 8 runs (pipeline.MAX_RUNS), and the backend
// as many problems (vertexMaxProblems).
export const MAX_PROBLEMS = 8

// One colour per problem, apart from the route's graphite line and the
// orange of its steep stretches.
export const PROBLEM_COLORS = ['#c4371d', '#2f6aa3', '#7a4fb0', '#13897c', '#b8327a', '#6f7d12', '#8a5a2b', '#3d4fa0']

export const MERGED = 'merged'
export const MERGED_COLOR = '#5c6166'

export const ALL_FILTERS: RunoutFilters = {
  aspects: true,
  multi_run: true,
  reach_release: true,
  reach_onward: true,
  reach_track: true,
}

function newId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  }
}

/** A new problem, in the first colour no other problem has. */
export function newProblem(existing: VertexProblem[], init?: Partial<VertexProblem>): VertexProblem {
  const used = new Set(existing.map((p) => p.color))
  const color = PROBLEM_COLORS.find((c) => !used.has(c)) ?? PROBLEM_COLORS[existing.length % PROBLEM_COLORS.length]
  return { id: newId(), color, problem_type: 'Wind slab', size: 'D2', aspects: [], ...init }
}

/** A problem's name in lists and on the map: its number, type, and size. */
export const problemName = (p: VertexProblem, i: number) => `${i + 1} · ${p.problem_type} ${p.size}`

// The Plan form's shape, with every aspect in one band: the model drops the
// bands, so one is as good as another.
export const asPlanProblem = (p: VertexProblem) => ({
  problem_type: p.problem_type,
  size: p.size,
  cells: p.aspects.map((a) => `${a}:ALP`),
})

/** The run's body. Only the com1DFA engine takes dfa settings; the
 * backend refuses them for the others. */
export function vertexRequest(
  route: RouteGeoJSON,
  problems: VertexProblem[],
  model: RunoutModel,
  filters: RunoutFilters,
  engine: RunoutEngine,
  dfa?: DFASettings,
): VertexRunRequest {
  const body: VertexRunRequest = { route, problems: problems.map(asPlanProblem), model, filters, engine }
  if (engine === 'com1dfa') body.dfa = dfa ?? DEFAULT_DFA
  return body
}

export interface VertexLayer {
  // A problem's id, or MERGED.
  key: string
  color: string
  label: string
  paths: number
}

type PathFeature = Feature<Polygon | MultiPolygon, RunoutPathProps>

const isMerged = (f: PathFeature) => f.properties.run === MERGED

/** The layers a finished run has, each with how many paths it draws. */
export function vertexLayers(run: RouteRunout | null, ran: VertexProblem[]): VertexLayer[] {
  const features = run?.paths?.features ?? []
  const out: VertexLayer[] = []
  const merged = features.filter(isMerged).length
  if (merged) out.push({ key: MERGED, color: MERGED_COLOR, label: 'All problems, merged', paths: merged })
  ran.forEach((p, i) => {
    const paths = features.filter((f) => !isMerged(f) && f.properties.problems.includes(i)).length
    if (paths || !merged) out.push({ key: p.id, color: p.color, label: problemName(p, i), paths })
  })
  return out
}

/** A run's paths as Vertex draws them: a copy per layer that's shown, in
 * that layer's colour (useRunoutLayers reads `color`). */
export function layeredPaths(run: RouteRunout | null, ran: VertexProblem[], hidden: string[]): FeatureCollection {
  const off = new Set(hidden)
  const features = (run?.paths?.features ?? []).flatMap((f): Feature[] => {
    if (isMerged(f)) return off.has(MERGED) ? [] : [{ ...f, properties: { ...f.properties, color: MERGED_COLOR } }]
    return f.properties.problems.flatMap((i) => {
      const p = ran[i]
      return p && !off.has(p.id) ? [{ ...f, properties: { ...f.properties, color: p.color, layer: p.id } }] : []
    })
  })
  return { type: 'FeatureCollection', features }
}

const isPosition = (v: unknown) => Array.isArray(v) && v.length >= 2 && v.every((n) => typeof n === 'number')

/** The request with each long list of positions shortened to its first and
 * last, and a count between, so the rest of it reads at a glance. */
export function shortenPositions(v: unknown): unknown {
  if (Array.isArray(v)) {
    if (v.length > 3 && v.every(isPosition)) return [v[0], `… ${v.length - 2} more positions …`, v[v.length - 1]]
    return v.map(shortenPositions)
  }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shortenPositions(x)]))
  return v
}
