import { describe, expect, it } from 'vitest'
import { avalancheFacts, avalancheOf, cleanAvalanche, outlineStats, ringSamples, roundRings } from '../src/api/avalanche'
import { buildFieldRecord } from '../src/api/records'
import type { Observation } from '../src/api/types'

// A slide about 400 m long running south, downhill from its crown at the top.
const OUTLINE: [number, number][][] = [
  [
    [-106.0, 39.004],
    [-105.999, 39.004],
    [-105.9993, 39.0],
    [-106.0003, 39.0],
    [-106.0, 39.004],
  ],
]
// Ground that falls 0.5 m for each metre south of the crown's latitude.
const slope = (_lon: number, lat: number) => Promise.resolve(3500 - (39.004 - lat) * 111_195 * 0.5)

const obs = (data: unknown, extra: Partial<Observation> = {}): Observation =>
  ({
    id: 'o1',
    trip_id: 't',
    created_by: 'u',
    observation_type: 'avalanche',
    observed_at: '2026-01-10T17:00:00Z',
    latitude: 39.004,
    longitude: -106.0,
    elevation_m: null,
    notes: 'Fresh slide on the east face',
    data,
    created_at: '',
    updated_at: '',
    ...extra,
  }) as Observation

describe('outlineStats', () => {
  it('reads the start zone, the toe, and the length from the outline’s edge', async () => {
    const s = await outlineStats(OUTLINE, slope)
    expect(s).not.toBeNull()
    expect(s!.top_m).toBe(3500)
    expect(s!.toe_m).toBeCloseTo(3500 - 222.4, 0)
    expect(s!.top_at[1]).toBe(39.004)
    expect(s!.length_m).toBeGreaterThan(440)
    expect(s!.length_m).toBeLessThan(460)
  })

  it('gives up when an elevation can’t be read', async () => {
    expect(await outlineStats(OUTLINE, () => Promise.resolve(null))).toBeNull()
  })

  it('samples every 20 m or closer along the edge', () => {
    const pts = ringSamples(OUTLINE[0])
    expect(pts.length).toBeGreaterThan(40)
    expect(pts[0]).toEqual(OUTLINE[0][0])
  })
})

describe('avalanche details', () => {
  it('drops empty fields, and the outline’s readings without an outline', () => {
    expect(cleanAvalanche({ type: '', size: 'D2', top_m: 3000, outline: undefined })).toEqual({ size: 'D2' })
    expect(cleanAvalanche({ type: '', trigger: '' })).toBeUndefined()
  })

  it('rounds the outline to six decimal places', () => {
    expect(roundRings([[[-106.12345678, 39.98765432]]])).toEqual([[[-106.123457, 39.987654]]])
  })

  it('reads only an object under data.avalanche', () => {
    expect(avalancheOf({ avalanche: { size: 'D1' } })).toEqual({ size: 'D1' })
    expect(avalancheOf({ avalanche: [] })).toBeNull()
    expect(avalancheOf(null)).toBeNull()
  })

  it('lists the facts in the form’s order, in feet', () => {
    const facts = avalancheFacts({
      type: 'Wind slab',
      trigger: 'rider_accidental',
      size: 'D2',
      age: 'today',
      aspect: 'NE',
      crown_depth_cm: 40,
      outline: OUTLINE,
      top_m: 3500,
      toe_m: 3300,
    })
    expect(facts.map((f) => f.label)).toEqual(['Type', 'Trigger', 'Size', 'Ran', 'Aspect', 'Crown', 'Start zone', 'Toe', 'Vertical fall'])
    expect(facts.find((f) => f.label === 'Vertical fall')!.value).toBe('656 ft')
  })
})

describe('the field record', () => {
  it('carries an avalanche’s facts and outline', () => {
    const [e] = buildFieldRecord([obs({ avalanche: { size: 'D2', outline: OUTLINE } })], [])
    expect(e.facts).toEqual([{ label: 'Size', value: 'D2' }])
    expect(e.outline).toEqual(OUTLINE)
  })

  it('ignores avalanche details on another type of observation', () => {
    const [e] = buildFieldRecord([obs({ avalanche: { size: 'D2' } }, { observation_type: 'weather' })], [])
    expect(e.facts).toBeUndefined()
    expect(e.outline).toBeUndefined()
  })
})
