import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AVALANCHE_CENTERS, CENTER_BOUNDS, CENTER_STATES, centersIn, defaultCenter } from '../src/api/avalancheCenters'
import { US_STATES } from '../src/api/states'

// The backend checks a trip's center against its own copy of the list. The
// two have to match, or the form offers a center the API refuses.
const BACKEND = new URL('../../backend/internal/httpapi/avalanche_centers.json', import.meta.url)

describe('avalanche centers', () => {
  it('match the backend list', () => {
    expect(JSON.parse(readFileSync(BACKEND, 'utf8'))).toEqual(AVALANCHE_CENTERS)
  })

  it('has a box for every center, west of east and south of north', () => {
    expect(Object.keys(CENTER_BOUNDS).sort()).toEqual(AVALANCHE_CENTERS.map((c) => c.id).sort())
    for (const [w, s, e, n] of Object.values(CENTER_BOUNDS)) {
      expect(w).toBeLessThan(e)
      expect(s).toBeLessThan(n)
    }
  })

  it('have unique, id-shaped ids and real states', () => {
    const ids = AVALANCHE_CENTERS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    // Matches the trips_avalanche_center_format constraint (migration 0008).
    for (const id of ids) expect(id).toMatch(/^[a-z]{2,12}$/)
    const codes = new Set(US_STATES.map(([code]) => code))
    for (const c of AVALANCHE_CENTERS) for (const s of c.states) expect(codes).toContain(s)
  })

  it('give every plannable state a default center', () => {
    expect(CENTER_STATES.map(([code]) => code)).toEqual(['AK', 'AZ', 'CA', 'CO', 'ID', 'MT', 'NV', 'NH', 'NM', 'NY', 'OR', 'UT', 'WA', 'WY'])
    for (const [code] of CENTER_STATES) expect(defaultCenter(code)).not.toBeNull()
    expect(defaultCenter('CO')).toBe('caic')
    expect(defaultCenter('KS')).toBeNull()
  })

  // Centers whose zones cross a state line are offered on both sides of it,
  // after the state's own centers.
  it('offer centers from across a state line where their zones reach', () => {
    const ids = (state: string) => centersIn(state).map((c) => c.id)
    expect(ids('OR')).toEqual(['coaa', 'wac', 'soaix', 'nwac']) // NWAC's Mt Hood zone
    expect(ids('NV')).toEqual(['sac']) // the Nevada side of Tahoe
    expect(ids('MT')).toEqual(['gnfac', 'fac', 'wcmac', 'ipac'])
    expect(ids('ID').slice(0, 3)).toEqual(['snfac', 'pac', 'ipac'])
    expect(ids('ID')).toEqual(expect.arrayContaining(['gnfac', 'wcmac', 'uac', 'btac']))
    expect(ids('WY')).toEqual(['btac', 'ewyaix', 'gnfac'])
  })

  it('start every state on one of its own centers', () => {
    for (const [code] of CENTER_STATES) {
      const own = AVALANCHE_CENTERS.filter((c) => c.states[0] === code)
      if (own.length) expect(own.map((c) => c.id)).toContain(defaultCenter(code))
    }
  })
})
