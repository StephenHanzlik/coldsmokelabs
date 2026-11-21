import { describe, expect, it } from 'vitest'
import { demoOffsetDays, demoSeed } from './demoData'

describe('demo seed', () => {
  const now = new Date(2026, 11, 3, 9, 0) // Thursday, December 3, 2026, local time
  const seed = demoSeed('owner', now)

  it('has a trip in every phase', () => {
    expect(seed.trips.map((t) => t.status).sort()).toEqual(['plan', 'reflect', 'submitted', 'tour'])
  })

  it('moves the planned trip to the coming Saturday, at least two days out', () => {
    const plan = seed.trips.find((t) => t.status === 'plan')!
    expect(plan.start_date).toBe('2026-12-05')
    for (let d = 0; d < 7; d++) {
      const day = new Date(2026, 11, 1 + d)
      const start = Date.parse('2026-11-22T00:00:00Z') + demoOffsetDays(day) * 86_400_000
      const ahead = (start - Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())) / 86_400_000
      expect(new Date(start).getUTCDay()).toBe(6)
      expect(ahead).toBeGreaterThanOrEqual(2)
      expect(ahead).toBeLessThan(9)
    }
  })

  it('keeps every trip’s plan date on its trip day, and past trips in the past', () => {
    for (const p of seed.plans) {
      const trip = seed.trips.find((t) => t.id === p.tripId)!
      expect(p.form.date).toBe(trip.start_date)
    }
    for (const t of seed.trips.filter((x) => x.status !== 'plan')) expect(t.start_date! < '2026-12-03').toBe(true)
  })

  it('belongs to the demo owner, everything on it included', () => {
    expect(seed.trips.every((t) => t.owner_id === 'owner')).toBe(true)
    expect([...seed.observations, ...seed.tests].every((e) => e.created_by === 'owner')).toBe(true)
    const ids = new Set(seed.trips.map((t) => t.id))
    expect([...seed.observations, ...seed.tests, ...seed.routes, ...seed.reflections].every((e) => ids.has(e.trip_id))).toBe(true)
  })

  it('has a reflection begun but not submitted for the Reflect trip', () => {
    const t = seed.trips.find((x) => x.status === 'reflect')!
    const r = seed.reflections.find((x) => x.trip_id === t.id)!
    expect(r.summary).toBeTruthy()
    expect(r.submitted_at).toBeNull()
  })
})
