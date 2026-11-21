import { describe, expect, it } from 'vitest'
import type { ForecastZones } from '../api/types'
import { warningCount, expiredCount, zoneRating } from '../api/centerForecast'
import { PREVIEW_CENTER, previewZones } from './zonePreview'

const zone = (center_id: string, name: string) => ({
  type: 'Feature' as const,
  geometry: { type: 'Polygon' as const, coordinates: [] },
  properties: { name, center: 'C', center_id, danger: 'no rating', danger_level: -1, color: '#888888', stroke: '#104efb', timezone: 'America/Denver', start_date: null, end_date: null },
})

describe('zone preview', () => {
  const now = Date.parse('2026-11-21T18:00:00Z')
  const fc: ForecastZones = {
    type: 'FeatureCollection',
    features: [zone('CAIC', 'Front Range'), ...Array.from({ length: 12 }, (_, i) => zone(PREVIEW_CENTER, `Zone ${i}`))],
  }
  const out = previewZones(fc, now)
  const at = new Date(now)
  const ratings = out.features.slice(1, 11).map((f) => zoneRating(f, at))

  it('gives the preview center every state, and leaves the rest alone', () => {
    expect(out.features[0]).toBe(fc.features[0])
    expect(ratings.map((r) => r.label)).toEqual(['Low', 'Moderate', 'Considerable', 'High', 'Extreme', 'High', 'Extreme', 'No rating', 'No rating', 'Off season'])
    expect(ratings.map((r) => r.warning)).toEqual([false, false, false, false, false, true, true, false, false, false])
    expect(ratings[7].expired).toBe(true)
    expect(out.features[11]).toBe(fc.features[11])
    expect(warningCount(out, at)).toBe(2)
    expect(expiredCount(out, at)).toBe(1)
  })

  it('names each zone after its state', () => {
    expect(out.features[5].properties.name).toBe('Zone 4 (preview: Extreme)')
  })
})
