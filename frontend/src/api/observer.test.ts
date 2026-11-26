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
  sizeClassOf,
  sweepGrid,
} from './observer'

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
})
