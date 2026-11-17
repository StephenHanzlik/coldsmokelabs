import type { BBox, ForecastCell, ForecastGrid, PointForecast, RoadStation, RoadWeatherResult, SnotelResult, SnotelStation } from './types'

// Made-up Weather map layers for mock mode, so the layers can be worked on
// with no backend. Values are invented: smooth fields for the forecast grid,
// and a few stations near the mock trips (Front Range and Crested Butte)
// with plausible readings. Every attribution says it's sample data.

const SAMPLE = 'Sample data (mock mode), not a forecast'

// The backend's lattice (internal/openmeteo): fixed multiples of a step, the
// finest that fits the view in MAX_CELLS points, longitude steps 1.3x wide.
const LAT_STEPS = [0.03, 0.06, 0.12, 0.25, 0.5]
const LON_RATIO = 1.3
export const MAX_CELLS = 160

export function lattice([w, s, e, n]: BBox): { latStep: number; lonStep: number; points: [number, number][] } | null {
  for (const step of LAT_STEPS) {
    const ls = step * LON_RATIO
    const i0 = Math.floor(s / step), i1 = Math.floor(n / step)
    const j0 = Math.floor(w / ls), j1 = Math.floor(e / ls)
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > MAX_CELLS) continue
    const points: [number, number][] = []
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) points.push([round4((i + 0.5) * step), round4((j + 0.5) * ls)])
    }
    return { latStep: step, lonStep: ls, points }
  }
  return null
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4
const round1 = (v: number) => Math.round(v * 10) / 10

// A smooth, repeatable stand-in for terrain: higher toward the Divide.
const fakeElevationFt = (lat: number, lon: number) =>
  Math.round(9000 + 2200 * Math.sin(lat * 9) * Math.cos(lon * 7) + 900 * Math.sin(lon * 23))

function sampleCell(lat: number, lon: number, validFrom: string): ForecastCell {
  const ele = fakeElevationFt(lat, lon)
  const snow72 = Math.max(0, round1(4 + (ele - 9000) / 300 + 3 * Math.sin(lat * 13 + lon * 3)))
  return {
    lat,
    lon,
    elevation_ft: ele,
    temp_f: round1(34 - (ele - 7000) / 330),
    snow_24h_in: round1(snow72 * 0.45),
    snow_72h_in: snow72,
    gust_max_24h_mph: Math.round(25 + (ele - 9000) / 120),
    freezing_level_ft: Math.round(9800 + 400 * Math.sin(lon * 5)),
    valid_from: validFrom,
  }
}

const thisHour = () => {
  const d = new Date()
  d.setUTCMinutes(0, 0, 0)
  return d.toISOString().replace(':00.000Z', 'Z')
}

export class ViewTooLargeError extends Error {}

export function sampleGrid(bbox: BBox): ForecastGrid {
  const l = lattice(bbox)
  if (!l) throw new ViewTooLargeError('zoom in to see the forecast grid')
  const validFrom = thisHour()
  return {
    model: 'sample',
    attribution: SAMPLE,
    lat_step: l.latStep,
    lon_step: l.lonStep,
    cells: l.points.map(([lat, lon]) => sampleCell(lat, lon, validFrom)),
  }
}

export function samplePointForecast(lat: number, lon: number): PointForecast {
  const ele = fakeElevationFt(lat, lon)
  const start = new Date()
  const daily = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getTime() + i * 86_400_000)
    const snow = Math.max(0, round1(3 * Math.sin(i * 1.7 + lat) + 1.5))
    return {
      date: d.toISOString().slice(0, 10),
      high_f: round1(30 - (ele - 9000) / 400 + 4 * Math.sin(i)),
      low_f: round1(12 - (ele - 9000) / 400 + 3 * Math.cos(i)),
      snow_in: snow,
      precip_in: Math.round((snow / 12) * 100) / 100,
      gust_max_mph: Math.round(30 + 12 * Math.sin(i * 2.3)),
      wind_dir_deg: Math.round((260 + 40 * Math.sin(i)) % 360),
    }
  })
  return {
    model: 'sample',
    attribution: SAMPLE,
    latitude: lat,
    longitude: lon,
    elevation_ft: ele,
    timezone: 'America/Denver',
    daily,
    hourly: [],
  }
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

const SNOTEL: Omit<SnotelStation, 'observed_at'>[] = [
  { triplet: '335:CO:SNTL', name: 'Berthoud Summit', state: 'CO', elevation_ft: 11300, lat: 39.8, lon: -105.78, url: '', swe_in: 4.6, swe_change_24h_in: 0.4, snow_depth_in: 27, snow_depth_change_24h_in: 5, air_temp_f: 14.2 },
  { triplet: '602:CO:SNTL', name: 'Loveland Basin', state: 'CO', elevation_ft: 11400, lat: 39.67, lon: -105.9, url: '', swe_in: 5.1, swe_change_24h_in: 0.3, snow_depth_in: 31, snow_depth_change_24h_in: 4, air_temp_f: 12.8 },
  { triplet: '505:CO:SNTL', name: 'Jones Pass', state: 'CO', elevation_ft: 10400, lat: 39.76, lon: -105.91, url: '', swe_in: 3.9, swe_change_24h_in: 0.2, snow_depth_in: 22, snow_depth_change_24h_in: 3, air_temp_f: 16.5 },
  { triplet: '380:CO:SNTL', name: 'Butte', state: 'CO', elevation_ft: 10160, lat: 38.89, lon: -106.95, url: '', swe_in: 3.2, swe_change_24h_in: 0, snow_depth_in: 18, snow_depth_change_24h_in: -1, air_temp_f: 19.1 },
  { triplet: '737:CO:SNTL', name: 'Schofield Pass', state: 'CO', elevation_ft: 10700, lat: 39.02, lon: -107.05, url: '', swe_in: 6.4, swe_change_24h_in: 0.6, snow_depth_in: 35, snow_depth_change_24h_in: 7, air_temp_f: 11.3 },
]

export function sampleSnotel([w, s, e, n]: BBox): SnotelResult {
  return {
    attribution: SAMPLE,
    partial: false,
    stations: SNOTEL.filter((st) => st.lat >= s && st.lat <= n && st.lon >= w && st.lon <= e).map((st, i) => ({
      ...st,
      observed_at: hoursAgo(i === 3 ? 30 : 0.5),
    })),
  }
}

const ROAD: Omit<RoadStation, 'observed_at'>[] = [
  { id: 'sample-1', source: 'Sample', state: 'CO', name: 'US-40 : Berthoud Pass', route: 'US-40', elevation_ft: 11307, lat: 39.798, lon: -105.777, air_temp_f: 15.4, surface_temp_f: 18.1, wind_avg_mph: 22, wind_gust_mph: 41, wind_dir_deg: 290, relative_humidity_pct: 78 },
  { id: 'sample-2', source: 'Sample', state: 'CO', name: 'I-70 : Eisenhower Tunnel West', route: 'I-70', elevation_ft: 11013, lat: 39.68, lon: -105.93, air_temp_f: 13.9, surface_temp_f: 21.6, wind_avg_mph: 15, wind_gust_mph: 33, wind_dir_deg: 270, relative_humidity_pct: 81 },
  { id: 'sample-3', source: 'Sample', state: 'CO', name: 'CO-135 : Crested Butte', route: 'CO-135', elevation_ft: 8885, lat: 38.87, lon: -106.98, air_temp_f: 24.8, surface_temp_f: 29.0, wind_avg_mph: 4, wind_gust_mph: 11, wind_dir_deg: 200, relative_humidity_pct: 64 },
]

export function sampleRoadWeather([w, s, e, n]: BBox): RoadWeatherResult {
  const stations = ROAD.filter((st) => st.lat >= s && st.lat <= n && st.lon >= w && st.lon <= e).map((st) => ({
    ...st,
    observed_at: hoursAgo(0.25),
  }))
  return { stations, sources: [{ name: 'Sample', state: 'CO', url: '', ok: true, count: stations.length }] }
}
