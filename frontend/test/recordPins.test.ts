import { describe, expect, it } from 'vitest'
import { LABEL_STEP, staggerLabels } from '../src/map/pinStack'

describe('staggerLabels', () => {
  it('leaves lone pins alone', () => {
    expect(staggerLabels([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual([
      { dx: 0, dy: 0, index: 0, size: 1 },
      { dx: 0, dy: 0, index: 0, size: 1 },
    ])
  })

  it('stacks a pit and its tests at one point, centred on it', () => {
    const at = { x: 50, y: 50 }
    const out = staggerLabels([at, at, at, { x: 300, y: 50 }])
    expect(out.slice(0, 3).map((o) => o.dy)).toEqual([-LABEL_STEP, 0, LABEL_STEP])
    expect(out.slice(0, 3).every((o) => o.dx === 0 && o.size === 3)).toBe(true)
    expect(out[3].size).toBe(1)
  })

  it('lines a near group up to the right of its rightmost pin', () => {
    const out = staggerLabels([{ x: 0, y: 0 }, { x: 10, y: 10 }])
    // Both labels start level with the second pin's, and sit a step apart.
    expect(0 + out[0].dx).toBe(10 + out[1].dx)
    expect(10 + out[1].dy - (0 + out[0].dy)).toBe(LABEL_STEP)
  })

  it('chains neighbours into one group', () => {
    const out = staggerLabels([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }])
    expect(out.map((o) => o.size)).toEqual([3, 3, 3])
  })

  it('slides a column in from the map’s edge', () => {
    const at = { x: 50, y: 5 }
    const out = staggerLabels([at, at, at], 400)
    // The top label's centre sits half a label below the edge.
    expect(at.y + out[0].dy).toBe(LABEL_STEP / 2)
  })
})
