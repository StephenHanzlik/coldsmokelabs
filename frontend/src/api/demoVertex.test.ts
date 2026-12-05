import { describe, expect, it } from 'vitest'
import { DEMO_VERTEX_PROBLEM, DEMO_VERTEX_ROUTE, demoRunout } from './demoVertex'
import { haversine } from './routeFile'
import { DEFAULT_MODEL, runFor } from './runoutModel'
import type { RoutePosition } from './types'
import sample from './demoVertexRun.json'

// The demo's sample run must fit what the demo shows: its route and its problem.
describe('the demo’s Runout modeling sample', () => {
  it('was run on the demo’s route', () => {
    const line = DEMO_VERTEX_ROUTE.features[0].geometry.coordinates as RoutePosition[]
    const length = line.slice(1).reduce((s, p, i) => s + haversine(line[i], p), 0)
    expect(length).toBeCloseTo(sample.route.length_m, 0)
  })

  it('was run for the demo’s problem, with the default model', () => {
    const { alphaDeg, maxZDeltaM } = runFor(DEFAULT_MODEL, DEMO_VERTEX_PROBLEM)
    expect(sample.source.runs).toHaveLength(1)
    expect(sample.source.runs[0]).toMatchObject({ alpha_deg: alphaDeg, max_z_delta_m: maxZDeltaM, aspects: DEMO_VERTEX_PROBLEM.aspects })
    expect(sample.model).toEqual(DEFAULT_MODEL)
    expect(sample.paths.features.every((f) => f.properties.problems.join() === '0')).toBe(true)
  })

  it('is pending until done, then the sample', () => {
    const at = '2026-12-05T12:00:00.000Z'
    expect(demoRunout(at, false, 6000)).toMatchObject({ status: 'pending', paths: null })
    const done = demoRunout(at, true, 6000)
    expect(done.status).toBe('done')
    expect(done.finished_at).toBe('2026-12-05T12:00:06.000Z')
    expect(done.paths?.features).toHaveLength(3)
  })
})
