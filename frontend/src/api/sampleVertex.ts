import type { Feature, LineString, Polygon } from 'geojson'
import { DEFAULT_DFA } from './dfa'
import { runFor } from './runoutModel'
import type { RouteRunout, RunoutFinding, RunoutPathProps, VertexRunRequest, RunoutSteepProps } from './types'

// Mock mode's Vertex: no Flow-Py, so a run makes up its paths.
// Each problem's run gets two paths beside the route, at its own places
// along it. Their length and width follow the settings, roughly as the
// model's would (the problem's size class's lower alpha and more energy run
// farther, a lower exponent spreads wider, a wider track buffer crosses more
// of the route), so the size and the sliders visibly do something. The
// filters do too: with multi_run off the problems make one merged run, with
// aspects off the paths release from every aspect, with reach_onward off
// they run farther, and with reach_track off a third path that misses the
// route appears. Nothing here is a real model. As the backend does with no
// exposure, every crossing and every steep stretch is flagged.

export const MOCK_RUN_MS = 6000

const R = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180

function metres([lon1, lat1]: number[], [lon2, lat2]: number[]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// A point moved east and north by metres.
const offset = ([lon, lat]: number[], east: number, north: number): [number, number] => [
  Number((lon + east / ((R * Math.PI) / 180) / Math.cos(rad(lat))).toFixed(6)),
  Number((lat + north / ((R * Math.PI) / 180)).toFixed(6)),
]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function sampleRunout(req: VertexRunRequest, startedAt: string, done: boolean): RouteRunout {
  const { model } = req
  const base: RouteRunout = {
    status: done ? 'done' : 'pending',
    error: null,
    stale: false,
    started_at: startedAt,
    finished_at: done ? new Date(Date.parse(startedAt) + MOCK_RUN_MS).toISOString() : null,
    terrain_exposure: '',
    rules: 'avoid',
    findings: [],
    paths: null,
    steep: null,
    model,
    engine: req.engine,
    ...(req.dfa ? { dfa: req.dfa, default_dfa: DEFAULT_DFA } : {}),
  }
  const line = req.route.features.find((f) => f.geometry.type === 'LineString')?.geometry as LineString | undefined
  if (!done || !line || line.coordinates.length < 2) return base

  const pts = line.coordinates
  const along = [0]
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + metres(pts[i - 1], pts[i]))
  const total = along[along.length - 1]
  const at = (f: number) => {
    const d = f * total
    const i = clamp(along.findIndex((a) => a >= d), 1, pts.length - 1)
    return { i, d }
  }

  const { filters } = req
  const aspectsOf = (p: VertexRunRequest['problems'][number]) => [...new Set(p.cells.map((c) => c.split(':')[0]))]
  // Each problem's run, or with multi_run off one run for all of them: the
  // largest of their settings, as the services merge them.
  type MockRun = { id: string; problems: number[]; aspects: string[]; alphaDeg: number; maxZDeltaM: number; exponent: number }
  const each: MockRun[] = req.problems.map((p, i) => ({ id: `p${i + 1}`, problems: [i], aspects: aspectsOf(p), ...runFor(model, p) }))
  const runs: MockRun[] =
    filters.multi_run || each.length < 2
      ? each
      : [
          {
            id: 'merged',
            problems: each.flatMap((r) => r.problems),
            aspects: [...new Set(each.flatMap((r) => r.aspects))],
            alphaDeg: Math.min(...each.map((r) => r.alphaDeg)),
            maxZDeltaM: Math.max(...each.map((r) => r.maxZDeltaM)),
            exponent: Math.min(...each.map((r) => r.exponent)),
          },
        ]

  const paths: Feature<Polygon, RunoutPathProps>[] = runs.flatMap((run, r) => {
    // How far and how wide, from the settings.
    const reachM =
      clamp(Math.sqrt(run.maxZDeltaM) * 40, 40, 700) * (21 / clamp(run.alphaDeg, 10, 40)) * (filters.reach_onward ? 1 : 1.6)
    const widthM =
      clamp(60 + 260 / Math.sqrt(run.exponent), 40, 400) * clamp(Math.log10(0.05 / model.flux_threshold) / 2.2, 0.4, 2)
    const crossM = widthM + 2 * model.track_buffer_m
    // Two crossing paths, and with reach_track off one that stops short.
    const places = filters.reach_track ? [0, 1] : [0, 1, 2]
    return places.map((k): Feature<Polygon, RunoutPathProps> => {
      const misses = k === 2
      const f = clamp(0.15 + 0.6 * ((r + 0.5 * (k % 2)) / Math.max(1, runs.length)) + (misses ? 0.1 : 0), 0.05, 0.95)
      const { i, d } = at(f)
      const [a, b] = [pts[i - 1], pts[i]]
      const len = metres(a, b) || 1
      // Along the route, and away from it to one side.
      const ux = ((b[0] - a[0]) * Math.cos(rad(a[1])) * ((R * Math.PI) / 180)) / len
      const uy = ((b[1] - a[1]) * ((R * Math.PI) / 180)) / len
      const side = (k + r) % 2 ? 1 : -1
      const [nx, ny] = [-uy * side, ux * side]
      // A path that misses the route starts and stops a little off it.
      const gap = misses ? widthM / 2 + model.track_buffer_m + 40 : 0
      const c = offset(pts[i], nx * gap, ny * gap)
      const ring = [
        offset(c, (-ux * widthM) / 2, (-uy * widthM) / 2),
        offset(c, (ux * widthM) / 2, (uy * widthM) / 2),
        offset(c, (ux * widthM) / 3 + nx * reachM, (uy * widthM) / 3 + ny * reachM),
        offset(c, nx * reachM * 1.1, ny * reachM * 1.1),
        offset(c, (-ux * widthM) / 3 + nx * reachM, (-uy * widthM) / 3 + ny * reachM),
      ]
      ring.push(ring[0])
      return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: {
          id: `${run.id}-${k + 1}`,
          run: run.id,
          alpha_deg: run.alphaDeg,
          problems: run.problems,
          max_release_slope_deg: 38,
          release_aspects: filters.aspects ? run.aspects.slice(0, 2) : ['NE', 'SW'],
          area_m2: Math.round(widthM * reachM * 0.7),
          crossings: misses ? [] : [{ from_m: Math.max(0, d - crossM / 2), to_m: Math.min(total, d + crossM / 2) }],
        },
      }
    })
  })
  const allAspects = new Set(runs.flatMap((r) => r.aspects))

  const s = at(0.7)
  const steep: Feature<LineString, RunoutSteepProps>[] = [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pts.slice(s.i - 1, Math.min(pts.length, s.i + 3)) },
      properties: { from_m: s.d, to_m: Math.min(total, s.d + 120), max_slope_deg: 34, aspects: ['NE'] },
    },
  ]

  const findings: RunoutFinding[] = [
    ...paths.filter((p) => p.properties.crossings.length).map((p) => ({
      kind: 'runout_path' as const,
      severity: 'flag' as const,
      reason: 'problem_path' as const,
      from_m: p.properties.crossings[0].from_m,
      to_m: p.properties.crossings[0].to_m,
      problems: p.properties.problems,
      path_id: p.properties.id,
    })),
    {
      kind: 'steep_slope' as const,
      severity: 'flag' as const,
      reason: allAspects.has('NE') ? ('problem_aspect' as const) : ('avalanche_terrain' as const),
      from_m: steep[0].properties.from_m,
      to_m: steep[0].properties.to_m,
      problems: allAspects.has('NE') ? req.problems.flatMap((p, i) => (aspectsOf(p).includes('NE') ? [i] : [])) : [],
      max_slope_deg: 34,
      aspects: ['NE'],
    },
  ].sort((x, y) => x.from_m - y.from_m)

  return {
    ...base,
    findings,
    paths: { type: 'FeatureCollection', features: paths },
    steep: { type: 'FeatureCollection', features: steep },
    route: { length_m: Math.round(total) },
  }
}
