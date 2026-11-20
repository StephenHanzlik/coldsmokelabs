import { describe, expect, it } from 'vitest'
import { SLOPE, round10, runPer100, runoutEnd } from './energyLine'

// TN-01's caption and table quote these numbers; keep them true.
describe('energy line', () => {
  it('stops about 140 m short of the skin track at 23°', () => {
    expect(round10(SLOPE.trackX - runoutEnd(23))).toBe(140)
  })

  it('runs across the skin track at 21°', () => {
    expect(runoutEnd(21)).toBeGreaterThanOrEqual(SLOPE.trackX)
  })

  it('runs farther as alpha drops', () => {
    for (let a = 19; a <= 32; a++) expect(runoutEnd(a - 1)).toBeGreaterThanOrEqual(runoutEnd(a))
  })

  it('gives the rule of thumb table', () => {
    expect([20, 23, 25, 30].map(runPer100)).toEqual([275, 236, 214, 173])
  })
})
