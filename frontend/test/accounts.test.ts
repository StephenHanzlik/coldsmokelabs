import { describe, expect, it } from 'vitest'
import { monogram } from '../src/components/Avatar'
import { PROBLEM_COLORS } from '../src/components/Rose'
import { formatRoute, parseRoute } from '../src/api/route'

describe('monogram', () => {
  const id = '00000000-0000-4000-8000-000000000007'

  it('is the first letter or digit of the username, uppercased', () => {
    expect(monogram({ id, username: 'skin_track' }).letter).toBe('S')
    expect(monogram({ id, username: '_9lives' }).letter).toBe('9')
  })

  it('keeps its rose color when the username changes', () => {
    const a = monogram({ id, username: 'skin_track' })
    const b = monogram({ id, username: 'dawn_patrol' })
    expect(PROBLEM_COLORS).toContain(a.color)
    expect(b.color).toBe(a.color)
  })

  it('spreads accounts across all four colors', () => {
    const colors = new Set(Array.from({ length: 40 }, (_, i) => monogram({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, username: 'a' }).color))
    expect(colors.size).toBe(4)
  })
})
describe('account routes', () => {
  it('round-trips', () => {
    for (const view of ['signin', 'profile'] as const) {
      expect(parseRoute(formatRoute({ view }))).toEqual({ view })
    }
    expect(parseRoute('#/signup')).toEqual({ view: 'signin' })
  })
})
