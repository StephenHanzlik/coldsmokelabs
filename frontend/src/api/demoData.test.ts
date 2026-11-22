import { describe, expect, it } from 'vitest'
import { demoSeed } from './demoData'
import { RED_LADY_ID } from './demoRedLady'
import type { DecisionReflection, RouteLineFeature } from './types'

describe('demo seed', () => {
  const seed = demoSeed('owner')

  it('has a trip in every phase', () => {
    expect(seed.trips.map((t) => t.status).sort()).toEqual(['plan', 'reflect', 'submitted', 'tour'])
  })

  it('puts every trip on a Saturday from January to March 2025, sheets in date order', () => {
    for (const t of seed.trips) {
      expect(t.start_date! >= '2025-01-01' && t.start_date! <= '2025-03-31', t.title).toBe(true)
      expect(new Date(`${t.start_date}T12:00:00Z`).getUTCDay(), t.title).toBe(6)
    }
    const byCreated = [...seed.trips].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((t) => t.id)
    const byDay = [...seed.trips].sort((a, b) => a.start_date!.localeCompare(b.start_date!)).map((t) => t.id)
    expect(byCreated).toEqual(byDay)
    expect(byDay[0]).toBe(RED_LADY_ID)
  })

  it('keeps every trip’s plan date on its trip day', () => {
    for (const p of seed.plans) {
      const trip = seed.trips.find((t) => t.id === p.tripId)!
      expect(p.form.date).toBe(trip.start_date)
    }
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

  it('keeps each trip to one of each map item, and shows every kind across the four', () => {
    const seen = new Set<string>()
    for (const t of seed.trips) {
      const form = seed.plans.find((p) => p.tripId === t.id)?.form
      const obs = seed.observations.filter((o) => o.trip_id === t.id && o.latitude != null)
      const tests = seed.tests.filter((x) => x.trip_id === t.id)
      const counts: Record<string, number> = {
        observation: obs.length,
        'test or profile': tests.length,
        area: form?.avoid_map_areas.length ?? 0,
        turnaround: form?.turnaround_at ? 1 : 0,
        'check-in': form?.check_ins.length ?? 0,
      }
      for (const [kind, n] of Object.entries(counts)) {
        expect(n, `${t.title}: ${kind}`).toBeLessThanOrEqual(1)
        if (n) seen.add(kind)
      }
      tests.forEach((x) => seen.add(x.test_type === 'pit_profile' ? 'profile' : 'test'))
    }
    expect([...seen].sort()).toEqual(['area', 'check-in', 'observation', 'profile', 'test', 'test or profile', 'turnaround'])
  })

  describe('Red Lady Bowl', () => {
    const trip = seed.trips.find((t) => t.id === RED_LADY_ID)!
    const lineOf = (kind: 'planned' | 'recorded') =>
      seed.routes.find((r) => r.trip_id === RED_LADY_ID && r.kind === kind)!.geojson.features[0] as RouteLineFeature
    const track = lineOf('recorded')
    const times = track.properties.coordTimes!
    const placed = [...seed.observations, ...seed.tests].filter((e) => e.trip_id === RED_LADY_ID && e.latitude != null)

    it('is the submitted trip, with its reflection and plan', () => {
      expect(trip.status).toBe('submitted')
      expect(seed.reflections.find((r) => r.trip_id === RED_LADY_ID)!.decision_reflections).toHaveLength(2)
      expect(seed.plans.find((p) => p.tripId === RED_LADY_ID)!.form.avalanche_problems).toHaveLength(2)
    })

    it('moves the track’s times to the trip day, starting at 08:02 MST', () => {
      expect(times).toHaveLength(track.geometry.coordinates.length)
      expect(times[0]).toBe(`${trip.start_date}T15:02:35.000Z`)
    })

    it('puts every placed entry on a track vertex, at the time the track was there', () => {
      expect(placed.length).toBe(2)
      expect(seed.observations.filter((o) => o.trip_id === RED_LADY_ID && o.latitude == null)).toHaveLength(0)
      for (const e of placed) {
        const i = track.geometry.coordinates.findIndex(([lon, lat]) => lon === e.longitude && lat === e.latitude)
        expect(i, e.id).toBeGreaterThanOrEqual(0)
        const at = 'observed_at' in e ? e.observed_at : e.recorded_at
        expect(Math.abs(Date.parse(at) - Date.parse(times[i]!)), e.id).toBeLessThanOrEqual(60_000)
      }
    })

    it('links each decision to entries that exist', () => {
      const ids = new Set([...seed.observations, ...seed.tests].map((e) => e.id))
      for (const d of seed.reflections.find((r) => r.trip_id === RED_LADY_ID)!.decision_reflections as DecisionReflection[]) {
        for (const id of d.entry_ids) expect(ids.has(id), id).toBe(true)
      }
    })

    it('puts the turnaround and check-ins on the planned route', () => {
      const planned = lineOf('planned').geometry.coordinates
      const form = seed.plans.find((p) => p.tripId === RED_LADY_ID)!.form
      for (const [lon, lat] of [form.turnaround_at!, ...form.check_ins.map((c) => c.at)]) {
        expect(planned.some((p) => p[0] === lon && p[1] === lat)).toBe(true)
      }
    })
  })
})
