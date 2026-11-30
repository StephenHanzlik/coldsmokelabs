import { describe, expect, it } from 'vitest'
import {
  SAMPLE_EVENTS,
  SWEEP_SIZE,
  cachedScore,
  defaultParams,
  emptyStore,
  leader,
  observedOf,
  overlap,
  scoredRuns,
  setScores,
  simulate,
  sizeClassOf,
  startMask,
  sweepGrid,
  type Ring,
} from './observer'
import type { TileReader } from '../map/terrainElevation'

// Synthetic z13 tiles: a plane falling to the south at `deg`, at about this latitude.
const LAT = 39.8
const plane =
  (deg: number): TileReader =>
  async (z, _x, y) => {
    const mpp = ((40075016.686 / (256 * 2 ** z)) * Math.cos((LAT * Math.PI) / 180))
    const out = new Float64Array(256 * 256)
    for (let r = 0; r < 256; r++) out.fill(5000 - Math.tan((deg * Math.PI) / 180) * (y * 256 + r) * mpp, r * 256, r * 256 + 256)
    return out
  }

const square: Ring = [
  [-105.76, 39.8],
  [-105.758, 39.8],
  [-105.758, 39.799],
  [-105.76, 39.799],
  [-105.76, 39.8],
]

describe('Observer mockup', () => {
  it('builds the sample events on their fall lines', () => {
    expect(SAMPLE_EVENTS.length).toBeGreaterThanOrEqual(12)
    for (const ev of SAMPLE_EVENTS) {
      expect(ev.rel?.length).toBeGreaterThan(4)
      expect(ev.obs?.length).toBeGreaterThan(4)
      const o = observedOf(ev)!
      expect(o.drop_m).toBeGreaterThan(50)
      expect(o.alpha_deg).toBeGreaterThan(14)
      expect(o.alpha_deg).toBeLessThan(35)
    }
  })

  it('scores an outline against itself as a full overlap', () => {
    const ev = SAMPLE_EVENTS[0]
    expect(overlap(ev.obs!, ev.obs!).iou).toBeCloseTo(1, 5)
  })

  it('overshoots with a lower alpha and falls short with a higher one', () => {
    const ev = SAMPLE_EVENTS[0]
    const p = defaultParams(ev.size)
    const low = cachedScore(ev, { ...p, flow: { ...p.flow, alpha: 17 } })!
    const high = cachedScore(ev, { ...p, flow: { ...p.flow, alpha: 31 } })!
    expect(low.dl_m).toBeGreaterThan(0)
    expect(high.dl_m).toBeLessThan(0)
  })

  it('finds a best fit in the sweep near the event’s own alpha', () => {
    for (const ev of SAMPLE_EVENTS) {
      const best = sweepGrid('com4flowpy')
        .map((p) => ({ p, s: cachedScore(ev, p)! }))
        .reduce((b, x) => (x.s.iou > b.s.iou ? x : b))
      const obs = observedOf(ev)!
      expect(Math.abs(best.s.alpha_deg - obs.alpha_deg)).toBeLessThan(2)
      expect(best.s.iou).toBeGreaterThan(0.6)
    }
  })

  it('gives every sample event a full sweep and some ad-hoc runs', () => {
    const runs = scoredRuns(SAMPLE_EVENTS[1], emptyStore())
    expect(runs.filter((r) => r.source === 'sweep')).toHaveLength(SWEEP_SIZE)
    expect(runs.filter((r) => r.source === 'adhoc').length).toBeGreaterThanOrEqual(3)
  })

  it('scores each set across a size class', () => {
    const d2 = SAMPLE_EVENTS.filter((e) => sizeClassOf(e.size) === 2)
    const t = Date.now()
    const l = leader(setScores(d2, 'com4flowpy', emptyStore()))!
    const ld = leader(setScores(d2, 'com1dfa', emptyStore()))!
    console.log(`D2: ${d2.length} events, ${Date.now() - t} ms; leader α ${l.params.flow.alpha} exp ${l.params.flow.exponent} ${l.iou.toFixed(3)}; dfa μ ${ld.params.dfa.mu} ξ ${ld.params.dfa.xsi} ${ld.iou.toFixed(3)}`)
    expect(l.n).toBe(d2.length)
    expect(l.iou).toBeGreaterThan(0.5)
  })

  it('finds the release on a 35° slope all in the start cells, and none of it on flat ground', async () => {
    const steep = await startMask(square, plane(35))
    expect(steep.rel_cells).toBeGreaterThan(10)
    expect(steep.share).toBe(1)
    expect(steep.top_m).not.toBeNull()
    const flat = await startMask([...square.slice(0, 4).map(([a, b]) => [a + 0.01, b] as [number, number]), [square[0][0] + 0.01, square[0][1]]], plane(5))
    expect(flat.share).toBe(0)
    expect(flat.top_m).toBeNull()
  })

  it('runs further from start cells above the crown, and shorter from below it', () => {
    const ev = SAMPLE_EVENTS[0]
    const p = defaultParams(ev.size)
    const z0 = ev.line![0][2]
    const base = simulate(ev, p)!.toe
    expect(simulate(ev, { ...p, release: { kind: 'mask', top_m: z0 + 40 } })!.toe).toBeGreaterThan(base)
    expect(simulate(ev, { ...p, release: { kind: 'mask', top_m: z0 - 40 } })!.toe).toBeLessThan(base)
  })
})
