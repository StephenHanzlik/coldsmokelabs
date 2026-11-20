import { describe, expect, it } from 'vitest'
import { DEFAULT_MODEL, runFor, sizeClass } from './runoutModel'

// The same cases as the backend's TestSizeClass (internal/runout).
describe('sizeClass', () => {
  it.each([
    ['Wind slab', 'D1', 1],
    ['Wind slab', 'D1.5', 2],
    ['Storm slab', 'D1.5–2', 2],
    ['Storm slab', 'D2-D3', 3],
    ['Wet slab', 'large, D3', 3],
    ['Glide', 'size 12', 2],
    ['Persistent slab', 'D2', 3],
    ['Deep persistent slab', '', 3],
    ['Deep persistent slab', 'D4.5', 5],
  ])('%s %s is D%i', (problem_type, size, want) => {
    expect(sizeClass({ problem_type, size })).toBe(want)
  })

  it('runs with its class’s alpha and energy cap', () => {
    expect(runFor(DEFAULT_MODEL, { problem_type: 'Persistent slab', size: 'D2' })).toEqual({
      sizeClass: 3,
      alphaDeg: 23,
      maxZDeltaM: 50,
    })
  })
})
