import { describe, expect, it } from 'vitest'
import { formatRoute, parseRoute } from './route'

describe('Route planner routes', () => {
  it('round-trips a trip with a tool', () => {
    for (const tool of ['areas', 'check-in', 'turnaround'] as const) {
      const hash = formatRoute({ view: 'route-planner', tripId: 't1', tool })
      expect(hash).toBe(`#/route-planner/t1/${tool}`)
      expect(parseRoute(hash)).toEqual({ view: 'route-planner', tripId: 't1', tool })
    }
  })

  it('ignores an unknown tool', () => {
    expect(parseRoute('#/route-planner/t1/nope')).toEqual({ view: 'route-planner', tripId: 't1' })
    expect(formatRoute({ view: 'route-planner', tripId: 't1' })).toBe('#/route-planner/t1')
  })

  it('remembers that Runout modeling opened it', () => {
    const hash = formatRoute({ view: 'route-planner', from: 'vertex' })
    expect(hash).toBe('#/route-planner?from=vertex')
    expect(parseRoute(hash)).toEqual({ view: 'route-planner', from: 'vertex' })
    expect(parseRoute('#/route-planner?from=elsewhere')).toEqual({ view: 'route-planner' })
  })
})

describe('Vertex routes', () => {
  it('lives at #/vertex, and its old address still opens it', () => {
    expect(formatRoute({ view: 'vertex' })).toBe('#/vertex')
    expect(parseRoute('#/vertex')).toEqual({ view: 'vertex' })
    expect(parseRoute('#/flowpy-playground')).toEqual({ view: 'vertex' })
  })
})
