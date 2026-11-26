import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanDFA, DEFAULT_DFA, DFA_SPECS, dfaInRange, dfaSpecsFor, FRICTION_MODELS } from '../src/api/dfa'

// The service's copy (com1dfa-service/app/dfa.py): each setting's default
// and range, and the friction models.
const service = readFileSync(new URL('../../com1dfa-service/app/dfa.py', import.meta.url), 'utf8')

describe('com1DFA settings', () => {
  it('match the service’s defaults, ranges, and friction models', () => {
    const settings = Object.fromEntries(
      [...service.matchAll(/^\s+"(\w+)": \(([-\d.e]+), ([-\d.e]+), ([-\d.e]+)\),$/gm)].map((m) => [
        m[1],
        [Number(m[2]), Number(m[3]), Number(m[4])],
      ]),
    )
    expect(Object.keys(settings).sort()).toEqual(DFA_SPECS.map((s) => s.key).sort())
    for (const s of DFA_SPECS) expect([DEFAULT_DFA[s.key], s.min, s.max], s.key).toEqual(settings[s.key])

    const models = service.match(/^FRICTION_MODELS = \(([^)]*)\)/m)?.[1].match(/"(\w+)"/g)?.map((m: string) => m.slice(1, -1))
    expect(models).toEqual(FRICTION_MODELS.map((f) => f.id))
    expect(service).toContain(`friction_model="${DEFAULT_DFA.friction_model}"`)
  })

  it('shows only what the friction model reads', () => {
    const keys = (m: Parameters<typeof dfaSpecsFor>[0]) => dfaSpecsFor(m).map((s) => s.key)
    expect(keys('samosATAuto')).not.toContain('mu')
    expect(keys('samosAT')).toContain('mu')
    expect(keys('samosAT')).not.toContain('xsi')
    expect(keys('Voellmy')).toEqual(expect.arrayContaining(['mu', 'xsi']))
  })

  it('reads stored settings back, defaults for anything bad', () => {
    expect(cleanDFA(null)).toEqual(DEFAULT_DFA)
    expect(cleanDFA({ friction_model: 'Voellmy', mu: 0.3, xsi: 99, t_end_s: '60' })).toEqual({
      ...DEFAULT_DFA,
      friction_model: 'Voellmy',
      mu: 0.3,
    })
    expect(cleanDFA({ friction_model: 'wetSnow' }).friction_model).toBe('samosATAuto')
    expect(dfaInRange(DEFAULT_DFA)).toBe(true)
    expect(dfaInRange({ ...DEFAULT_DFA, mu: 2 })).toBe(false)
  })
})
