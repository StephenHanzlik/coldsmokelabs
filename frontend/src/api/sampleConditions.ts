import { freezingPoint, routeEnds, routeSamples } from './routeForecast'
import type { BBox, Place, PointForecast, RouteDayForecast, RouteForecast, RouteGeoJSON, RoadStation, RoadWeatherResult, Sky, SnotelResult, SnotelStation } from './types'

// Made-up Conditions page data for mock mode, so it can be worked on with no
// backend. Values are invented: a point forecast that cools with elevation,
// and a few stations near the mock trips (Front Range and Crested Butte)
// with plausible readings. Every attribution says it's sample data.

const SAMPLE = 'Sample data (mock mode), not a forecast'

const round1 = (v: number) => Math.round(v * 10) / 10

// A smooth, repeatable stand-in for terrain: higher toward the Divide.
const fakeElevationFt = (lat: number, lon: number) =>
  Math.round(9000 + 2200 * Math.sin(lat * 9) * Math.cos(lon * 7) + 900 * Math.sin(lon * 23))

// The made-up weather at an elevation: colder higher up, about 4.5 °F per
// 1,000 ft, so the made-up storm is rain low and snow high. Shared by the
// point forecast and Plan's route forecast.
function sampleAt(ft: number) {
  const t = 52 - 4.5 * (ft / 1000 - 5)
  const frozen = t + 6 < 32
  const slushy = !frozen && t - 2 < 32
  const wet = 0.35 + (ft - 7000) / 40000
  return {
    sky: (frozen ? 'snow' : slushy ? 'mixed' : 'rain') as Sky,
    high_24h_f: Math.round(t + 6),
    low_24h_f: Math.round(t - 7),
    snow_24h_in: frozen ? round1(wet * 10) : slushy ? round1(wet * 4) : 0,
    snow_72h_in: frozen ? round1(wet * 18) : slushy ? round1(wet * 7) : 0,
    rain_24h_in: frozen ? 0 : Math.round(wet * (slushy ? 20 : 50)) / 100,
    rain_72h_in: frozen ? 0 : Math.round(wet * (slushy ? 35 : 90)) / 100,
    gust_mph: Math.round(25 + (ft - 7000) / 250),
  }
}

// Where the made-up temperature crosses 32 °F.
const SAMPLE_FREEZING_FT = Math.round(5000 + ((52 - 32) / 4.5) * 1000)

/**
 * The forecast at a point, as the backend answers it (internal/openmeteo):
 * at the point's elevation (metres, or a made-up one without it), each 24
 * hours from 48 hours ago to 72 ahead.
 */
export function samplePointForecast(lat: number, lon: number, elevationM?: number | null): PointForecast {
  const pointFt = elevationM != null ? Math.round(elevationM * 3.28084) : fakeElevationFt(lat, lon)
  const w = sampleAt(pointFt)
  return {
    model: 'sample',
    attribution: SAMPLE,
    latitude: lat,
    longitude: lon,
    timezone: 'America/Denver',
    valid_from: new Date().toISOString().slice(0, 13) + ':00',
    elevation_ft: pointFt,
    elevation_source: elevationM != null ? 'point' : 'model',
    temp_now_f: Math.round(52 - 4.5 * (pointFt / 1000 - 5)),
    // A storm building from yesterday, heaviest in the next 24 hours, then clearing and colder.
    periods: (
      [
        [-48, 0, 4, -10, 'partly'],
        [-24, 0.4, 2, -6, null],
        [0, 1, 0, 0, null],
        [24, 0.5, -3, -2, null],
        [48, 0, -6, -12, 'clear'],
      ] as const
    ).map(([from, share, warmer, calmer, dry]) => ({
      from_hour: from,
      to_hour: from + 24,
      snow_in: round1(w.snow_24h_in * share),
      rain_in: Math.round(w.rain_24h_in * share * 100) / 100,
      high_f: w.high_24h_f + warmer,
      low_f: w.low_24h_f + warmer,
      sky: dry ?? w.sky,
      gust_max_mph: w.gust_mph + calmer,
      wind_from_deg: 255 + calmer,
      freezing_level_ft: Math.round((SAMPLE_FREEZING_FT + warmer * 220) / 100) * 100,
    })),
  }
}

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * A planned route's forecast on the trip's day, as the backend answers it,
 * with the same made-up storm as the point forecast (sampleAt): colder higher
 * up, snow high and a mix low. The trailhead and summit first, then the
 * freezing level where the route crosses it. Beyond 16 days out it's too
 * far; before today, past.
 */
export function sampleRouteForecast(geojson: RouteGeoJSON, date: string | null): RouteForecast {
  const samples = routeSamples(geojson)
  if (samples.length === 0) return { status: 'no_elevations', freezing_level_ft: null, points: [] }
  const ends = routeEnds(samples)
  const today = localDate(new Date())
  const day = date ?? today
  const base = { date: day, timezone: 'America/Denver', model: 'sample', attribution: SAMPLE }
  const freezing = SAMPLE_FREEZING_FT
  const last = new Date()
  last.setDate(last.getDate() + 15)
  if (day > localDate(last)) {
    const [y, m, d] = day.split('-').map(Number)
    const from = new Date(y, m - 1, d - 15)
    return { ...base, status: 'too_far', available_from: localDate(from), freezing_level_ft: null, points: ends.map((p) => ({ ...p, forecast: null })) }
  }
  if (day < today) return { ...base, status: 'past', freezing_level_ft: null, points: ends.map((p) => ({ ...p, forecast: null })) }
  const at = (ft: number): RouteDayForecast => {
    const band = sampleAt(Math.round(ft))
    return {
      sky: band.sky,
      high_f: band.high_24h_f,
      low_f: band.low_24h_f,
      snow_in: band.snow_24h_in,
      rain_in: band.rain_24h_in,
      snow_before_72h_in: band.snow_72h_in,
      rain_before_72h_in: band.rain_72h_in,
      wind_mph: Math.round(12 + (ft - 9000) / 300),
      gust_mph: band.gust_mph,
      wind_from_deg: 265,
      freezing_level_ft: freezing,
    }
  }
  const [th, top] = ends.map((p) => ({ ...p, forecast: at(p.elevation_ft) }))
  const fl = freezingPoint(samples, freezing)
  const flBand = { ...fl.point, forecast: fl.onRoute ? at(freezing) : null }
  return { ...base, status: 'ready', freezing_level_ft: freezing, points: [th, flBand, top] }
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

// The profile cities mock mode knows, for where the Conditions map opens:
// the sample and test accounts' own, keyed "city|ST" in lower case.
const SAMPLE_PLACES: Record<string, Place> = {
  'crested butte|co': { name: 'Crested Butte', state: 'Colorado', latitude: 38.86971, longitude: -106.98782 },
  'golden|co': { name: 'Golden', state: 'Colorado', latitude: 39.75554, longitude: -105.2211 },
  'denver|co': { name: 'Denver', state: 'Colorado', latitude: 39.73915, longitude: -104.9847 },
  'fort collins|co': { name: 'Fort Collins', state: 'Colorado', latitude: 40.58526, longitude: -105.08442 },
  'salt lake city|ut': { name: 'Salt Lake City', state: 'Utah', latitude: 40.76078, longitude: -111.89105 },
  'bellingham|wa': { name: 'Bellingham', state: 'Washington', latitude: 48.75955, longitude: -122.48822 },
}

/** A profile city, from the few mock mode knows; null for any other. */
export function sampleHome(city: string, state: string | null): Place | null {
  return SAMPLE_PLACES[`${city.trim().toLowerCase()}|${(state ?? '').toLowerCase()}`] ?? null
}
