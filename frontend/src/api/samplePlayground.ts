import type { Feature, LineString, Polygon } from 'geojson'
import type { RouteRunout, RunoutFinding, RunoutPathProps, RunoutPlaygroundRequest, RunoutSteepProps } from './types'

// Mock mode's Flow-Py playground: no Flow-Py, so a run makes up its paths.
// Each problem with aspects gets a path beside the route, and the general
// terrain run one more. Their length and width follow the settings, roughly
// as the model's would (lower alpha and more energy run farther, a lower
// exponent spreads wider, a wider track buffer crosses more of the route),
// so the sliders visibly do something. Nothing here is a real model.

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

export function sampleRunout(req: RunoutPlaygroundRequest, startedAt: string, done: boolean): RouteRunout {
  const { model, exposure } = req
  const base: RouteRunout = {
    status: done ? 'done' : 'pending',
    error: null,
    stale: false,
    started_at: startedAt,
    finished_at: done ? new Date(Date.parse(startedAt) + MOCK_RUN_MS).toISOString() : null,
    terrain_exposure: exposure,
    rules: exposure === 'limited' || exposure === 'committing' ? exposure : 'avoid',
    findings: [],
    paths: null,
    steep: null,
    model,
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

  // How far and how wide, from the settings.
  const reachM = clamp(model.max_z_delta_m * 1.4, 40, 700) * (21 / clamp(Math.min(model.alpha_long_deg, model.alpha_short_deg), 10, 40))
  const widthM = clamp(60 + 260 / Math.sqrt(model.exponent), 40, 400) * clamp(Math.log10(0.05 / model.flux_threshold) / 2.2, 0.4, 2)
  const crossM = widthM + 2 * model.track_buffer_m

  const runs = [
    ...req.problems.flatMap((p, i) => (p.cells.length ? [{ id: `p${i + 1}`, problems: [i], aspects: p.cells.map((c) => c.split(':')[0]) }] : [])),
    { id: 'terrain', problems: [] as number[], aspects: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] },
  ]

  const paths: Feature<Polygon, RunoutPathProps>[] = runs.map((run, k) => {
    const { i, d } = at(0.25 + (0.5 * k) / Math.max(1, runs.length - 1))
    const [a, b] = [pts[i - 1], pts[i]]
    const len = metres(a, b) || 1
    // Along the route, and away from it to one side.
    const ux = ((b[0] - a[0]) * Math.cos(rad(a[1])) * ((R * Math.PI) / 180)) / len
    const uy = ((b[1] - a[1]) * ((R * Math.PI) / 180)) / len
    const side = k % 2 ? 1 : -1
    const [nx, ny] = [-uy * side, ux * side]
    const c = pts[i]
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
        id: `${run.id}-1`,
        run: run.id,
        alpha_deg: run.problems.length ? model.alpha_long_deg : model.alpha_short_deg,
        problems: run.problems,
        max_release_slope_deg: 38,
        release_aspects: run.aspects.slice(0, 2),
        area_m2: Math.round(widthM * reachM * 0.7),
        crossings: [{ from_m: Math.max(0, d - crossM / 2), to_m: Math.min(total, d + crossM / 2) }],
      },
    }
  })

  const s = at(0.7)
  const steep: Feature<LineString, RunoutSteepProps>[] = [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pts.slice(s.i - 1, Math.min(pts.length, s.i + 3)) },
      properties: { from_m: s.d, to_m: Math.min(total, s.d + 120), max_slope_deg: 34, aspects: ['NE'] },
    },
  ]

  const warn = exposure === 'committing'
  const findings: RunoutFinding[] = [
    ...paths
      .filter((p) => exposure !== 'committing' || p.properties.problems.length)
      .map((p) => ({
        kind: 'runout_path' as const,
        severity: warn ? ('warn' as const) : ('flag' as const),
        reason: p.properties.problems.length ? ('problem_path' as const) : ('terrain_path' as const),
        from_m: p.properties.crossings[0].from_m,
        to_m: p.properties.crossings[0].to_m,
        problems: p.properties.problems,
        path_id: p.properties.id,
      })),
    ...(exposure === 'committing'
      ? []
      : [
          {
            kind: 'steep_slope' as const,
            severity: 'flag' as const,
            reason: exposure === 'limited' ? ('problem_aspect' as const) : ('avalanche_terrain' as const),
            from_m: steep[0].properties.from_m,
            to_m: steep[0].properties.to_m,
            problems: [],
            max_slope_deg: 34,
            aspects: ['NE'],
          },
        ]),
  ].sort((x, y) => x.from_m - y.from_m)

  return {
    ...base,
    findings,
    paths: { type: 'FeatureCollection', features: paths },
    steep: { type: 'FeatureCollection', features: steep },
    route: { length_m: Math.round(total) },
  }
}
