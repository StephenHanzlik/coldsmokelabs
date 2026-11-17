import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { testSeedSql } from '../scripts/testSeedSql'
import { RECORDS, SAMPLES } from '../src/api/sampleCommunity'
import { fromCommunityRow } from '../src/api/community'
import { TEST_USERS, testCommunityRows, testTrips } from '../src/api/testData'
import { PERSONAL_TEST_ACCOUNT, personalTestTrips } from '../src/api/personalTestData'
import { buildFieldRecord } from '../src/api/records'

describe('test data', () => {
  it('has four clearly marked test accounts', () => {
    expect(TEST_USERS).toHaveLength(4)
    for (const u of TEST_USERS) {
      expect(u.username).toMatch(/^test_[a-z]+$/)
      expect(u.email).toMatch(/@example\.com$/)
      expect(u.id).toMatch(/^7e57/)
    }
  })

  it('shares only submitted trips, each with routes', () => {
    const shared = testTrips().filter((t) => t.share)
    expect(shared.length).toBe(SAMPLES.filter((s) => s.status === 'submitted').length)
    for (const t of shared) {
      expect(t.status).toBe('submitted')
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

  it('gives the personal account one trip in each phase, with full maps and plans', () => {
    const trips = personalTestTrips()
    expect(trips.map((t) => t.status)).toEqual(['plan', 'tour', 'submitted'])
    expect(PERSONAL_TEST_ACCOUNT.password_hash).toMatch(/^\$argon2id\$/)
    for (const t of trips) {
      expect(t.owner_id).toBe(PERSONAL_TEST_ACCOUNT.id)
      expect(t.routes.some((r) => r.kind === 'planned')).toBe(true)
      expect(t.plan?.form.turnaround_at).toBeTruthy()
    }
    expect(trips.some((t) => (t.plan?.form.avoid_map_areas.length ?? 0) > 0)).toBe(true)
    // Terra Draw silently drops areas past its coordinate precision.
    for (const a of trips.flatMap((t) => t.plan?.form.avoid_map_areas ?? []))
      for (const [lon, lat] of a.rings.flat()) for (const v of [lon, lat]) expect((String(v).split('.')[1] ?? '').length).toBeLessThanOrEqual(6)
    // Every observation type, field note kind, and snow test type at least once.
    const obs = trips.flatMap((t) => t.observations)
    const tests = trips.flatMap((t) => t.snow_tests)
    for (const type of ['weather', 'terrain', 'avalanche', 'red_flag', 'general']) expect(obs.some((o) => o.observation_type === type)).toBe(true)
    for (const kind of ['plan_change', 'tactic']) expect(obs.some((o) => (o.data as { kind?: string }).kind === kind)).toBe(true)
    for (const type of ['compression_test', 'extended_column_test', 'propagation_saw_test', 'pit_profile']) expect(tests.some((s) => s.test_type === type)).toBe(true)
    const submitted = trips[2]
    expect(buildFieldRecord(submitted.observations, submitted.snow_tests).some((e) => e.kind === 'profile')).toBe(true)
    const ids = new Set([...submitted.observations, ...submitted.snow_tests].map((e) => e.id))
    for (const r of submitted.reflection!.decision_reflections!) for (const id of r.entry_ids) expect(ids.has(id)).toBe(true)
  })

  it('puts every point on a line: pins on the track, the turnaround on the plan, waypoints on their route', () => {
    for (const t of personalTestTrips()) {
      const lines = t.routes.map((r) => r.geojson.features.find((f) => f.geometry.type === 'LineString')!.geometry.coordinates as number[][])
      const vertices = new Set(lines.flat().map(([lon, lat]) => `${lon},${lat}`))
      const points: [number, number][] = [
        ...t.observations.filter((o) => o.latitude != null).map((o) => [o.longitude!, o.latitude!] as [number, number]),
        ...t.snow_tests.map((s) => [s.longitude!, s.latitude!] as [number, number]),
        ...t.routes.flatMap((r) =>
          r.geojson.features.filter((f) => f.geometry.type === 'Point').map((f) => (f.geometry.coordinates as number[]).slice(0, 2) as [number, number]),
        ),
      ]
      if (t.plan?.form.turnaround_at) points.push(t.plan.form.turnaround_at)
      for (const [lon, lat] of points) expect(vertices.has(`${lon},${lat}`)).toBe(true)
      // Entries with a place have one; only field notes don't.
      for (const o of t.observations) expect(o.latitude == null).toBe(!!(o.data as { kind?: string }).kind)
    }
  })

  it('matches the committed test_data.sql (run `npm run seed:sql` after changing it)', () => {
    const committed = readFileSync(new URL('../../backend/db/seed/test_data.sql', import.meta.url), 'utf8')
    expect(committed === testSeedSql()).toBe(true)
  })
})
