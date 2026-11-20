import { describe, expect, it } from 'vitest'
import { RUNOUT_PHRASES, formatElapsed, nextPhrase } from './RunoutWorking'

describe('RunoutWorking', () => {
  it('never shows the same phrase twice in a row', () => {
    const n = RUNOUT_PHRASES.length
    for (let cur = 0; cur < n; cur++) {
      for (const r of [0, 0.3, 0.5, 0.999]) {
        const next = nextPhrase(cur, n, () => r)
        expect(next).not.toBe(cur)
        expect(next).toBeGreaterThanOrEqual(0)
        expect(next).toBeLessThan(n)
      }
    }
  })

  it('formats how long the check has run', () => {
    expect(formatElapsed(-500)).toBe('0s')
    expect(formatElapsed(42_900)).toBe('42s')
    expect(formatElapsed(65_000)).toBe('1m 05s')
    expect(formatElapsed(390_000)).toBe('6m 30s')
  })
})
