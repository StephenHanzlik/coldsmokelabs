import { describe, expect, it } from 'vitest'
import { centerRatings, layerTime, ratingDay, zoneRating, zonesOfCenter } from './centerForecast'
import { sampleCenterZones } from './sampleConditions'
import type { ForecastZones, RouteGeoJSON } from './types'

const now = new Date('2026-11-21T18:00:00Z')

const route = (lon: number, lat: number): RouteGeoJSON => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[lon, lat, 3000], [lon + 0.01, lat, 3100]] } }],
})

describe('centerForecast', () => {
  it('reads the layer’s dates as UTC', () => {
    expect(layerTime('2026-11-20T15:00:00')?.toISOString()).toBe('2026-11-20T15:00:00.000Z')
    expect(layerTime('2026-11-20T15:00:00Z')?.toISOString()).toBe('2026-11-20T15:00:00.000Z')
    expect(layerTime(null)).toBeNull()
    expect(layerTime('soon')).toBeNull()
  })

  it('keeps one center’s zones, whatever the case of its id', () => {
    const fc: ForecastZones = { type: 'FeatureCollection', features: [...sampleCenterZones('caic', now).features, ...sampleCenterZones('uac', now).features] }
    expect(zonesOfCenter(fc, 'caic').features.map((f) => f.properties.center_id)).toEqual(['CAIC', 'CAIC'])
  })

  it('shows the zone the route starts in, else every zone with the highest first', () => {
    const zones = sampleCenterZones('caic', now)
    // Berthoud Pass is in the east half of CAIC's box: Moderate.
    const east = centerRatings(zones, route(-105.78, 39.8), now)
    expect(east.onRoute).toBe(true)
    expect(east.ratings.map((r) => r.label)).toEqual(['Moderate'])
    const none = centerRatings(zones, null, now)
    expect(none.onRoute).toBe(false)
    expect(none.ratings.map((r) => r.label)).toEqual(['Considerable', 'Moderate'])
    // A route outside every zone falls back to the whole center.
    expect(centerRatings(zones, route(-90, 30), now).onRoute).toBe(false)
  })

  it('drops a rating and its advice once it expires', () => {
    const zone = sampleCenterZones('caic', now).features[0]
    const later = new Date(now.getTime() + 22 * 3_600_000)
    expect(zoneRating(zone, now)).toMatchObject({ level: 3, label: 'Considerable', expired: false })
    expect(zoneRating(zone, later)).toMatchObject({ level: null, label: 'No rating', advice: null, expired: true })
  })

  it('reads a zone with no rating as No rating, with its advice', () => {
    const zone = sampleCenterZones('caic', now).features[0]
    const unrated = { ...zone, properties: { ...zone.properties, danger: 'no rating', danger_level: -1, start_date: null, end_date: null } }
    expect(zoneRating(unrated, now)).toMatchObject({ level: null, label: 'No rating', expired: false })
    expect(zoneRating(unrated, now).advice).toBeTruthy()
  })

  it('tells today, a later day, and a past day apart', () => {
    const d = new Date(2026, 10, 21, 9, 0)
    expect(ratingDay(null, d)).toBe('today')
    expect(ratingDay('2026-11-21', d)).toBe('today')
    expect(ratingDay('2026-11-28', d)).toBe('later')
    expect(ratingDay('2026-11-20', d)).toBe('past')
  })
})
