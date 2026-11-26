import { describe, expect, it } from 'vitest'
import { DEFAULT_DFA } from './dfa'
import { DEFAULT_MODEL } from './runoutModel'
import { sampleRunout, MOCK_RUN_MS } from './sampleVertex'
import type { RouteGeoJSON } from './types'
import {
  ALL_FILTERS,
  layeredPaths,
  MERGED,
  MERGED_COLOR,
  newProblem,
  PROBLEM_COLORS,
  shortenPositions,
  vertexLayers,
  vertexRequest,
} from './vertex'

const route: RouteGeoJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[-107, 38.9], [-107.005, 38.902], [-107.01, 38.905], [-107.02, 38.91]] },
    },
  ],
}

const done = (req: ReturnType<typeof vertexRequest>) => sampleRunout(req, new Date(Date.now() - MOCK_RUN_MS - 1).toISOString(), true)

describe('Vertex problems and layers', () => {
  it('gives each new problem the first free colour', () => {
    const a = newProblem([])
    const b = newProblem([a])
    const c = newProblem([b])
    expect([a.color, b.color, c.color]).toEqual([PROBLEM_COLORS[0], PROBLEM_COLORS[1], PROBLEM_COLORS[0]])
    expect(a.id).not.toBe(b.id)
  })

  it('draws each problem as its own layer, and hides the ones turned off', () => {
    const ps = [newProblem([], { aspects: ['N'] })]
    ps.push(newProblem(ps, { problem_type: 'Persistent slab', aspects: ['E'] }))
    const run = done(vertexRequest(route, ps, DEFAULT_MODEL, ALL_FILTERS, 'flowpy'))
    const layers = vertexLayers(run, ps)
    expect(layers.map((l) => [l.key, l.color, l.paths])).toEqual([
      [ps[0].id, ps[0].color, 2],
      [ps[1].id, ps[1].color, 2],
    ])
    const all = layeredPaths(run, ps, [])
    expect(all.features.map((f) => f.properties?.color)).toEqual([ps[0].color, ps[0].color, ps[1].color, ps[1].color])
    const one = layeredPaths(run, ps, [ps[0].id])
    expect(one.features.every((f) => f.properties?.layer === ps[1].id)).toBe(true)
  })

  it('draws a merged run as one layer', () => {
    const ps = [newProblem([], { aspects: ['N'] })]
    ps.push(newProblem(ps, { aspects: ['E'] }))
    const run = done(vertexRequest(route, ps, DEFAULT_MODEL, { ...ALL_FILTERS, multi_run: false }, 'flowpy'))
    expect(vertexLayers(run, ps).map((l) => l.key)).toEqual([MERGED])
    expect(layeredPaths(run, ps, []).features.every((f) => f.properties?.color === MERGED_COLOR)).toBe(true)
    expect(layeredPaths(run, ps, [MERGED]).features).toEqual([])
  })

  it('sends the problems, settings, filters, and engine', () => {
    const p = newProblem([], { problem_type: 'Wind slab', size: 'D2', aspects: ['N', 'NE'] })
    const req = vertexRequest(route, [p], DEFAULT_MODEL, { ...ALL_FILTERS, reach_track: false }, 'avaframe')
    expect(req.problems).toEqual([{ problem_type: 'Wind slab', size: 'D2', cells: ['N:ALP', 'NE:ALP'] }])
    expect(req.filters.reach_track).toBe(false)
    expect(req.engine).toBe('avaframe')
  })

  it('shortens long lists of positions only', () => {
    const short = shortenPositions(route) as RouteGeoJSON
    expect((short.features[0].geometry as { coordinates: unknown[] }).coordinates).toEqual([
      [-107, 38.9],
      '… 2 more positions …',
      [-107.02, 38.91],
    ])
    expect(shortenPositions({ aspects: ['N', 'NE', 'E', 'SE'], n: [1, 2, 3, 4] })).toEqual({
      aspects: ['N', 'NE', 'E', 'SE'],
      n: [1, 2, 3, 4],
    })
  })

  it('sends dfa settings only with the com1dfa engine', () => {
    const ps = [newProblem([], { aspects: ['N'] })]
    expect(vertexRequest(route, ps, DEFAULT_MODEL, ALL_FILTERS, 'avaframe', DEFAULT_DFA)).not.toHaveProperty('dfa')
    expect(vertexRequest(route, ps, DEFAULT_MODEL, ALL_FILTERS, 'com1dfa').dfa).toEqual(DEFAULT_DFA)
    const dfa = { ...DEFAULT_DFA, friction_model: 'Voellmy' as const, xsi: 2000 }
    const run = done(vertexRequest(route, ps, DEFAULT_MODEL, ALL_FILTERS, 'com1dfa', dfa))
    expect(run.engine).toBe('com1dfa')
    expect(run.dfa).toEqual(dfa)
    expect(run.default_dfa).toEqual(DEFAULT_DFA)
  })
})
