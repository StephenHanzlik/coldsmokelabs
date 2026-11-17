import { describe, expect, it } from 'vitest'
import type { ForecastGrid, RoadStation, SnotelStation } from '../src/api/types'
import {
  GRID_VARIABLES,
  ageText,
  compassPoint,
  fillColor,
  gridFeatures,
  isGridVariable,
  isStale,
  roadLabel,
  snotelLabel,
  stationFeatures,
} from '../src/map/conditionLayers'
import { MAX_CELLS, lattice, sampleGrid, sampleRoadWeather, sampleSnotel } from '../src/api/sampleConditions'

const cell = (over: Partial<ForecastGrid['cells'][number]> = {}): ForecastGrid['cells'][number] => ({
  lat: 39.795,
  lon: -105.768,
  elevation_ft: 11300,
  temp_f: 23,
  snow_24h_in: 4.2,
  snow_72h_in: 9.4,
  gust_max_24h_mph: 40,
  freezing_level_ft: 6562,
  valid_from: '2026-11-17T03:00Z',
  ...over,
})

describe('forecast grid', () => {
  it('draws each point as a square filling its cell', () => {
    const grid: ForecastGrid = { model: 'best_match', attribution: '', lat_step: 0.03, lon_step: 0.039, cells: [cell()] }
    const fc = gridFeatures(grid, 'snow_72h_in')
    expect(fc.features).toHaveLength(1)
    const ring = fc.features[0].geometry.coordinates[0]
    expect(ring).toHaveLength(5)
    expect(ring[0][0]).toBeCloseTo(-105.768 - 0.0195)
    expect(ring[2][1]).toBeCloseTo(39.795 + 0.015)
    expect(fc.features[0].properties).toEqual({ value: 9.4, label: '9.4″' })
  })

  it('leaves out points with no value for the variable', () => {
    const grid: ForecastGrid = { model: '', attribution: '', lat_step: 0.03, lon_step: 0.039, cells: [cell(), cell({ temp_f: null })] }
    expect(gridFeatures(grid, 'temp_f').features).toHaveLength(1)
    expect(gridFeatures(grid, 'snow_24h_in').features).toHaveLength(2)
  })

  it('leaves dry cells unlabelled on the snow maps only', () => {
    const grid: ForecastGrid = { model: '', attribution: '', lat_step: 0.03, lon_step: 0.039, cells: [cell({ snow_72h_in: 0, temp_f: 0 })] }
    expect(gridFeatures(grid, 'snow_72h_in').features[0].properties.label).toBe('')
    expect(gridFeatures(grid, 'temp_f').features[0].properties.label).toBe('0°')
  })

  it('labels each variable in its own unit', () => {
    const labels = Object.fromEntries(GRID_VARIABLES.map((v) => [v.key, v.format(cell()[v.key] as number)]))
    expect(labels).toEqual({
      snow_72h_in: '9.4″',
      snow_24h_in: '4.2″',
      temp_f: '23°',
      gust_max_24h_mph: '40',
      freezing_level_ft: '6.6k',
    })
    expect(GRID_VARIABLES[0].format(0.01)).toBe('0')
    expect(GRID_VARIABLES[0].format(14.6)).toBe('15″')
  })

  it('colours by ascending stops', () => {
    for (const v of GRID_VARIABLES) {
      const values = v.stops.map(([x]) => x)
      expect([...values].sort((a, b) => a - b)).toEqual(values)
      expect(fillColor(v).slice(0, 3)).toEqual(['interpolate', ['linear'], ['get', 'value']])
    }
    expect(isGridVariable('temp_f')).toBe(true)
    expect(isGridVariable('dew_point')).toBe(false)
  })
})

// The mock's lattice must match the backend's (internal/openmeteo), so mock
// mode behaves like the real thing as the map zooms.
describe('sample lattice', () => {
  it('picks the finest spacing that fits, as the backend does', () => {
    const small = lattice([-105.9, 39.7, -105.7, 39.9])!
    expect(small.latStep).toBe(0.03)
    expect(small.points.length).toBeLessThanOrEqual(MAX_CELLS)
    const state = lattice([-109, 37, -102, 41])!
    expect(state.latStep).toBeGreaterThan(0.12)
    expect(lattice([-125, 31, -100, 49])).toBeNull()
    expect(() => sampleGrid([-125, 31, -100, 49])).toThrow()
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
