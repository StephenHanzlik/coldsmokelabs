import { describe, expect, it } from 'vitest'
import { DEFAULT_MODEL, MODEL_SPECS, fromPos, lean, leanWord, specsFor, specsForAll, toPos } from './RunoutModelSettings'

const spec = (key: string) => MODEL_SPECS.find((s) => s.key === key)!

describe('model settings scale', () => {
  it('covers every setting the model takes', () => {
    expect(MODEL_SPECS.map((s) => s.key).sort()).toEqual(Object.keys(DEFAULT_MODEL).sort())
  })

  it('shows only the problem’s size class', () => {
    const keys = specsFor({ problem_type: 'Persistent slab', size: 'D2' }).map((s) => s.key)
    expect(keys).toContain('alpha_d3_deg')
    expect(keys).toContain('max_z_delta_d3_m')
    expect(keys.filter((k) => /_d\d_/.test(k))).toHaveLength(2)
  })

  it('shows the loose floor and the wet exponent only for those types', () => {
    const keys = (problem_type: string) => specsFor({ problem_type, size: 'D2' }).map((s) => s.key)
    expect(keys('Wind slab')).toEqual(expect.arrayContaining(['release_slope_min_deg', 'exponent']))
    expect(keys('Wind slab')).not.toContain('loose_release_slope_min_deg')
    expect(keys('Wind slab')).not.toContain('wet_exponent')
    expect(keys('Wet loose')).toEqual(expect.arrayContaining(['loose_release_slope_min_deg', 'wet_exponent']))
    expect(keys('Wet loose')).not.toContain('release_slope_min_deg')
    expect(keys('Wet loose')).not.toContain('exponent')
  })

  it('puts larger paths to the right, whichever way the number runs', () => {
    // A lower alpha runs farther: the slider's right end is its smallest angle.
    expect(toPos(spec('alpha_d4_deg'), 14)).toBe(1)
    expect(toPos(spec('alpha_d4_deg'), 34)).toBe(0)
    // More energy runs farther.
    expect(toPos(spec('max_z_delta_d4_m'), 500)).toBe(1)
    // A lower flux limit lets thinner branches go on.
    expect(toPos(spec('flux_threshold'), 0.00001)).toBeCloseTo(1)
  })

  it('reads back each default from its own position', () => {
    for (const s of MODEL_SPECS) {
      const v = DEFAULT_MODEL[s.key]
      expect(fromPos(s, toPos(s, v))).toBeCloseTo(v, 6)
    }
  })

  it('pins values past the slider at its ends', () => {
    expect(toPos(spec('track_buffer_m'), 100)).toBe(1)
    expect(toPos(spec('alpha_d2_deg'), 40)).toBe(0)
  })

  it('says how far a value leans from the default', () => {
    const s = spec('alpha_d4_deg')
    expect(lean(s, 20, 20)).toBe(0)
    expect(lean(s, 14, 20)).toBe(1)
    expect(lean(s, 34, 20)).toBe(-1)
    expect(leanWord(0)).toBe('Default')
    expect(leanWord(0.2)).toBe('A bit larger')
    expect(leanWord(-0.5)).toBe('Smaller')
    expect(leanWord(-0.9)).toBe('Much smaller')
  })
})

describe('specsForAll', () => {
  it('shows every setting any of the problems reads, once', () => {
    const keys = specsForAll([
      { problem_type: 'Wind slab', size: 'D2' },
      { problem_type: 'Wet loose', size: 'D3' },
    ]).map((s) => s.key)
    expect(keys).toContain('alpha_d2_deg')
    expect(keys).toContain('alpha_d3_deg')
    expect(keys).toContain('exponent')
    expect(keys).toContain('wet_exponent')
    expect(keys).toContain('loose_release_slope_min_deg')
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('leaves out the spread settings for com1DFA, which reads none of them', () => {
    const ps = [
      { problem_type: 'Wind slab', size: 'D2' },
      { problem_type: 'Wet loose', size: 'D3' },
    ]
    const flowpy = specsForAll(ps, 'avaframe').map((s) => s.key)
    const com1dfa = specsForAll(ps, 'com1dfa').map((s) => s.key)
    for (const k of ['exponent', 'wet_exponent', 'flux_threshold'] as const) {
      expect(flowpy).toContain(k)
      expect(com1dfa).not.toContain(k)
    }
    expect(com1dfa).toEqual(flowpy.filter((k) => !['exponent', 'wet_exponent', 'flux_threshold'].includes(k)))
  })
})
