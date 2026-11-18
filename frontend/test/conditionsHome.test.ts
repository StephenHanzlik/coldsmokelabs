import { describe, expect, it } from 'vitest'
import { sampleHome } from '../src/api/sampleConditions'
import { TEST_USERS } from '../src/api/testData'
import { PERSONAL_TEST_ACCOUNT } from '../src/api/personalTestData'

// Mock mode opens the Conditions map on the signed-in account's city, from
// a short list; every sample and test account's city should be on it.
describe('sampleHome', () => {
  it('knows every mock account’s city', () => {
    for (const u of [...TEST_USERS, PERSONAL_TEST_ACCOUNT, { city: 'Crested Butte', state: 'CO' }]) {
      expect(sampleHome(u.city, u.state), `${u.city}, ${u.state}`).not.toBeNull()
    }
  })

  it('matches the state as well as the city', () => {
    expect(sampleHome(' golden ', 'CO')?.state).toBe('Colorado')
    expect(sampleHome('Golden', 'IL')).toBeNull()
    expect(sampleHome('Golden', null)).toBeNull()
  })
})
