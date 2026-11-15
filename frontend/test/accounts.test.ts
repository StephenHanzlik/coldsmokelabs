import { describe, expect, it } from 'vitest'
import { roseAvatarPattern } from '../src/components/Avatar'
import { PROBLEM_COLORS } from '../src/components/Rose'
import { formatRoute, parseRoute } from '../src/api/route'

describe('roseAvatarPattern', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)

  it('is stable for an account', () => {
    const a = roseAvatarPattern(ids[7])
    const b = roseAvatarPattern(ids[7])
    expect(b.color).toBe(a.color)
    expect([...b.lit].sort()).toEqual([...a.lit].sort())
  })

  it('uses the rose colors, mirrored east to west, never empty or solid', () => {
    for (const id of ids) {
      const { color, lit } = roseAvatarPattern(id)
      expect(PROBLEM_COLORS).toContain(color)
      expect(lit.size).toBeGreaterThanOrEqual(5)
      expect(lit.size).toBeLessThan(24)
      for (const cell of lit) {
        const [a, b] = cell.split(':').map(Number)
        expect(lit.has(`${(8 - a) % 8}:${b}`)).toBe(true)
      }
    }
  })

  it('tells accounts apart', () => {
    const looks = new Set(ids.map((id) => {
      const { color, lit } = roseAvatarPattern(id)
      return color + [...lit].sort().join(',')
    }))
    expect(looks.size).toBeGreaterThan(190)
  })
})

describe('account routes', () => {
  it('round-trips', () => {
    for (const view of ['signin', 'signup', 'profile'] as const) {
      expect(parseRoute(formatRoute({ view }))).toEqual({ view })
    }
  })
})
