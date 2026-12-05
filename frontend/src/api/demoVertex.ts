import { RED_LADY_PLANNED } from './redLadyBowl'
import type { RouteGeoJSON, RoutePosition, RouteRunout } from './types'
import type { VertexProblem } from './vertex'
import sample from './demoVertexRun.json'

// Runout modeling in the demo: always the Red Lady Bowl plan (the demo's
// submitted trip's planned route, api/demoRedLady.ts), with no Route planner
// to change it, and always the same answer: a real Flow-Py run on that
// route (demoVertexRun.json, as GET /api/vertex/run answered it on
// December 5, 2026) of one problem, a persistent slab, D3, on E slopes,
// with the default model. The page opens on that problem every time.

export const DEMO_VERTEX_ROUTE: RouteGeoJSON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Red Lady Bowl' },
      geometry: { type: 'LineString', coordinates: RED_LADY_PLANNED as RoutePosition[] },
    },
  ],
}

export const DEMO_VERTEX_PROBLEM: Pick<VertexProblem, 'problem_type' | 'size' | 'aspects'> = {
  problem_type: 'Persistent slab',
  size: 'D3',
  aspects: ['E'],
}

const SAMPLE = sample as unknown as RouteRunout

/** The sample run, started at `at`: pending until `done`, then the answer. */
export function demoRunout(at: string, done: boolean, runMs: number): RouteRunout {
  return done
    ? { ...SAMPLE, started_at: at, finished_at: new Date(Date.parse(at) + runMs).toISOString() }
    : { ...SAMPLE, status: 'pending', started_at: at, finished_at: null, findings: [], paths: null, steep: null }
}
