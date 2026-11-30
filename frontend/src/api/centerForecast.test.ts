import { describe, expect, it } from 'vitest'
import { NO_RATING_COLOR, UNRATED_COLOR, centerRatings, expiredCount, layerTime, ratingFit, zoneClock, zoneDate, zoneFill, zoneNoon, zoneRating, zonesForMap, zonesOfCenter } from './centerForecast'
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

  // Windows as the live feed gave them on 2026-11-30 (UTC, no zone mark).
  const windowed = (start: string | null, end: string | null, timezone: string, level = 2) => {
    const zone = sampleCenterZones('caic', now).features[0]
    return { ...zone, properties: { ...zone.properties, danger_level: level, start_date: start, end_date: end, timezone } }
  }
  // CAIC publishes at 4:30 p.m. for the next day.
  const caic = windowed('2026-11-30T23:30:00', '2026-12-01T23:30:00', 'America/Denver')
  // ESAC publishes at 7 a.m. for that day.
  const esac = windowed('2026-11-30T15:00:00', '2026-12-01T15:00:00', 'America/Los_Angeles')

  it('finds noon of a day on a zone’s clock, either side of daylight time', () => {
    expect(zoneNoon('2026-11-30', 'America/Denver').toISOString()).toBe('2026-11-30T19:00:00.000Z')
    expect(zoneNoon('2026-07-01', 'America/Denver').toISOString()).toBe('2026-07-01T18:00:00.000Z')
    expect(zoneNoon('2026-03-08', 'America/Los_Angeles').toISOString()).toBe('2026-03-08T19:00:00.000Z')
    expect(zoneDate(new Date('2026-12-01T05:00:00Z'), 'America/Denver')).toBe('2026-11-30')
  })

  it('matches an evening rating to the next day, not to today', () => {
    // 6 p.m. MST on Nov 30: CAIC's rating out is Dec 1's.
    const evening = new Date('2026-12-01T01:00:00Z')
    const r = zoneRating(caic, evening)
    expect(ratingFit(r, '2026-12-01', evening)).toBe('covers')
    expect(ratingFit(r, '2026-11-30', evening)).toBe('other')
    expect(ratingFit(r, '2026-12-03', evening)).toBe('other')
    expect(ratingFit(r, null, evening)).toBe('other')
  })

  it('matches a morning rating to its own day', () => {
    const morning = new Date('2026-11-30T16:00:00Z')
    const r = zoneRating(esac, morning)
    expect(ratingFit(r, '2026-11-30', morning)).toBe('covers')
    expect(ratingFit(r, null, morning)).toBe('covers')
    expect(ratingFit(r, '2026-12-01', morning)).toBe('other')
    expect(ratingFit(r, '2026-11-28', morning)).toBe('past')
  })

  it('takes a zone with no rating out as today’s word, and no other day’s', () => {
    const d = new Date('2026-11-30T18:00:00Z')
    const r = zoneRating(windowed(null, null, 'America/Denver', -1), d)
    expect(ratingFit(r, '2026-11-30', d)).toBe('covers')
    expect(ratingFit(r, '2026-12-02', d)).toBe('other')
    expect(ratingFit(r, '2026-11-29', d)).toBe('past')
  })

  it('fills a zone grey once its rating expires, as the map does', () => {
    const before = new Date('2026-12-01T20:00:00Z')
    const after = new Date('2026-12-02T00:00:00Z')
    expect(zoneFill(caic, before)).toBe(caic.properties.color)
    expect(zoneFill(caic, after)).toBe(NO_RATING_COLOR)
    expect(zoneFill(windowed(null, null, 'America/Denver', -1), before)).toBe(UNRATED_COLOR)
  })
})

describe('the Conditions map’s zones', () => {
  const zone = (danger_level: number, end: string | null, color = '#ff9933') => ({
    type: 'Feature' as const,
    geometry: { type: 'Polygon' as const, coordinates: [] },
    properties: {
      name: 'Salt Lake',
      center: 'Utah Avalanche Center',
      center_id: 'UAC',
      danger: 'considerable',
      danger_level,
      color,
      stroke: '#000000',
      timezone: 'America/Denver',
      start_date: end ? '2026-11-20T13:55:00' : null,
      end_date: end,
    },
  })
  const fc = (...features: ReturnType<typeof zone>[]): ForecastZones => ({ type: 'FeatureCollection', features })

  it('draws an expired rating grey, no rating blue, and Extreme with the red outline', () => {
    const at = new Date('2026-11-21T14:00:00Z')
    const drawn = zonesForMap(
      fc(zone(3, '2026-11-21T13:55:00'), zone(3, '2026-11-22T13:55:00'), zone(5, '2026-11-22T13:55:00', '#231f20'), zone(-1, null, '#888888')),
      at,
    )
    const p = drawn.features.map((f) => f.properties as unknown as Record<string, unknown>)
    expect(p.map((x) => [x.cs_level, x.cs_fill, x.cs_expired, x.cs_extreme, x.cs_index])).toEqual([
      [-1, NO_RATING_COLOR, true, false, 0],
      [3, '#ff9933', false, false, 1],
      [5, '#231f20', false, true, 2],
      [-1, UNRATED_COLOR, false, false, 3],
    ])
    expect(expiredCount(drawn, at)).toBe(1)
  })

  it('never draws an expired Extreme in red', () => {
    const p = zonesForMap(fc(zone(5, '2026-11-21T13:55:00')), new Date('2026-11-21T14:00:00Z')).features[0].properties as unknown as Record<string, unknown>
    expect(p.cs_extreme).toBe(false)
    expect(p.cs_fill).toBe(NO_RATING_COLOR)
  })

  it('shows a UTC layer time on the zone’s own clock', () => {
    // UAC's 13:55 UTC is 06:55 in Salt Lake City in November.
    expect(zoneClock(layerTime('2026-11-21T13:55:00')!, 'America/Denver')).toBe('11/21 06:55 MST')
    expect(zoneClock(layerTime('2026-11-21T02:00:00')!, 'America/Los_Angeles')).toBe('11/20 18:00 PST')
  })
})

describe('an off-season zone', () => {
  it('reads Off season while it has no rating, and its rating when it has one', () => {
    const base = sampleCenterZones('caic', now).features[0]
    const off = { ...base, properties: { ...base.properties, danger_level: -1, off_season: true } }
    expect(zoneRating(off, now).label).toBe('Off season')
    expect(zoneRating(off, now).offSeason).toBe(true)
    const rated = { ...base, properties: { ...base.properties, off_season: true } }
    expect(zoneRating(rated, now).offSeason).toBe(false)
  })
})
