import { describe, expect, it } from 'vitest'
import type { ForecastBand, RoadStation, SnotelStation } from '../src/api/types'
import { ageText, compassPoint, isStale, roadLabel, snotelLabel, stationFeatures } from '../src/map/conditionLayers'
import { pointElevation } from '../src/map/terrainElevation'
import { freezingLineAfter, localHour, precip, precipWords } from '../src/map/pointForecast'
import { samplePointForecast, sampleRoadWeather, sampleSnotel } from '../src/api/sampleConditions'

// A flat tile of one elevation, the shape the terrain reader hands back.
const flat = (m: number) => async () => new Float64Array(256 * 256).fill(m)

describe('point forecast', () => {
  it('reads the clicked point’s ground elevation from the terrain tiles', async () => {
    expect(await pointElevation(-105.7756, 39.7975, flat(3451.2))).toBe(3451.2)
    expect(await pointElevation(-105.7756, 39.7975, async () => null)).toBeNull()
  })

  it('samples bands around the point, as the backend builds them', () => {
    const f = samplePointForecast(38.8763, -107.0379, 3250)
    expect(f.elevation_source).toBe('point')
    expect(f.bands.map((b) => b.elevation_ft)).toEqual([13500, 12000, 10663, 9000, 7500])
    expect(f.bands.filter((b) => b.is_point).map((b) => b.elevation_ft)).toEqual([10663])
    // Colder higher up: snow on top, rain at the bottom.
    expect(f.bands[0].high_24h_f!).toBeLessThan(f.bands[4].high_24h_f!)
    expect(f.bands[0].sky).toBe('snow')
    expect(f.bands[4].sky).toBe('rain')
    expect(samplePointForecast(38.8763, -107.0379).elevation_source).toBe('model')
  })

  it('draws the freezing level between the bands it falls between', () => {
    const bands = [13500, 12000, 10663, 9000, 7500].map((elevation_ft) => ({ elevation_ft }) as ForecastBand)
    expect(freezingLineAfter(bands, 10039)).toBe(2) // under 10,663 ft
    expect(freezingLineAfter(bands, 14200)).toBe(-1) // above them all
    expect(freezingLineAfter(bands, 6000)).toBe(4) // below them all
    expect(freezingLineAfter(bands, null)).toBeNull()
  })

  it('reads snow, rain, both, or a trace', () => {
    expect(precip(0.5, 0)).toEqual({ kind: 'snow', snow: '0.5″', rain: null })
    expect(precip(0, 0.09)).toEqual({ kind: 'rain', snow: null, rain: '0.09″' })
    expect(precip(1.2, 0.05)).toEqual({ kind: 'mixed', snow: '1.2″', rain: '0.05″' })
    expect(precip(14.4, 0).snow).toBe('14″')
    expect(precip(0.05, 0.01).kind).toBe('none')
    expect(precipWords(1.7, 0.08)).toBe('1.7″ snow, 0.08″ rain')
    expect(precipWords(0, 0)).toBeNull()
    expect(localHour('2026-11-16T21:00')).toBe('9 PM')
    expect(localHour('2026-11-17T00:00')).toBe('12 AM')
  })

  it('serves sample stations only in view', () => {
    expect(sampleSnotel([-106, 39.5, -105.5, 40]).stations.map((s) => s.name)).toEqual([
      'Berthoud Summit',
      'Loveland Basin',
      'Jones Pass',
    ])
    expect(sampleRoadWeather([-110, 30, -109, 31]).stations).toHaveLength(0)
  })
})

describe('stations', () => {
  const snotel = (over: Partial<SnotelStation> = {}): SnotelStation => ({
    triplet: '335:CO:SNTL',
    name: 'Berthoud Summit',
    state: 'CO',
    elevation_ft: 11300,
    lat: 39.8,
    lon: -105.78,
    url: '',
    observed_at: new Date().toISOString(),
    swe_in: 7.4,
    swe_change_24h_in: 0.4,
    snow_depth_in: 44,
    snow_depth_change_24h_in: 6,
    air_temp_f: 18.4,
    ...over,
  })

  it('labels SNOTEL with depth and the day’s change, else temperature', () => {
    expect(snotelLabel(snotel())).toBe('44″ +6')
    expect(snotelLabel(snotel({ snow_depth_change_24h_in: -2.4 }))).toBe('44″ -2')
    expect(snotelLabel(snotel({ snow_depth_change_24h_in: 0.2 }))).toBe('44″')
    expect(snotelLabel(snotel({ snow_depth_in: null }))).toBe('18°')
    expect(snotelLabel(snotel({ snow_depth_in: null, air_temp_f: null }))).toBe('')
  })

  it('labels road stations with temperature, and gusts from 15 mph', () => {
    const road = { air_temp_f: 27.3, wind_gust_mph: 18 } as RoadStation
    expect(roadLabel(road)).toBe('27° G18')
    expect(roadLabel({ ...road, wind_gust_mph: 9 })).toBe('27°')
    expect(roadLabel({ ...road, air_temp_f: null })).toBe('G18')
  })

  it('fades readings older than three hours, and those with none', () => {
    const now = Date.parse('2026-11-17T03:00:00Z')
    expect(isStale('2026-11-17T01:00:00Z', now)).toBe(false)
    expect(isStale('2026-11-16T23:00:00Z', now)).toBe(true)
    expect(isStale(null, now)).toBe(true)
    const fc = stationFeatures([snotel({ observed_at: '2026-11-16T20:00:00Z' })], (s) => s.triplet, snotelLabel, (s) => s.observed_at, now)
    expect(fc.features[0].properties).toEqual({ id: '335:CO:SNTL', label: '44″ +6', stale: true })
    expect(fc.features[0].geometry.coordinates).toEqual([-105.78, 39.8])
  })

  it('names wind directions and ages', () => {
    expect([0, 44, 90, 200, 270, 359, -90].map(compassPoint)).toEqual(['N', 'NE', 'E', 'S', 'W', 'N', 'W'])
    const now = Date.parse('2026-11-17T03:00:00Z')
    expect(ageText('2026-11-17T02:35:00Z', now)).toBe('25 min ago')
    expect(ageText('2026-11-16T22:00:00Z', now)).toBe('5 h ago')
    expect(ageText('2026-11-14T03:00:00Z', now)).toBe('3 days ago')
  })
})
