import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { testSeedSql } from '../scripts/testSeedSql'
import { RECORDS, SAMPLES } from '../src/api/sampleCommunity'
import { fromCommunityRow } from '../src/api/community'
import { TEST_USERS, testCommunityRows, testTrips } from '../src/api/testData'

describe('test data', () => {
  it('has four clearly marked test accounts', () => {
    expect(TEST_USERS).toHaveLength(4)
    for (const u of TEST_USERS) {
      expect(u.username).toMatch(/^test_[a-z]+$/)
      expect(u.email).toMatch(/@example\.com$/)
      expect(u.id).toMatch(/^7e57/)
    }
  })

  it('shares only debriefed trips, each with routes', () => {
    const shared = testTrips().filter((t) => t.share)
    expect(shared.length).toBe(SAMPLES.filter((s) => s.status === 'debriefed').length)
    for (const t of shared) {
      expect(t.status).toBe('debriefed')
      expect(t.routes.length).toBeGreaterThan(0)
    }
  })

  it('round-trips each field record through database rows', () => {
    const byTitle = new Map(SAMPLES.map((s) => [s.title, s.id]))
    for (const row of testCommunityRows()) {
      const want = RECORDS[byTitle.get(row.title)!] ?? []
      const got = fromCommunityRow(row).field_record
      expect(got.map((e) => [e.kind, e.code, e.title, e.where, e.why])).toEqual(want.map((e) => [e.kind, e.code, e.title, e.where, e.why]))
    }
  })

  it('matches the committed test_data.sql (run `npm run seed:sql` after changing it)', () => {
    const committed = readFileSync(new URL('../../backend/db/seed/test_data.sql', import.meta.url), 'utf8')
    expect(committed === testSeedSql()).toBe(true)
  })
})
