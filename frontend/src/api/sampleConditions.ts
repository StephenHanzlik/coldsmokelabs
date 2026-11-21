import { IS_DEMO } from './demo'
import { midPoint, routeEnds, routeSamples } from './routeForecast'
import { CENTER_BOUNDS, avalancheCenter } from './avalancheCenters'
import type { BBox, ForecastZones, Hourly, Place, PointForecast, RouteDayForecast, RouteForecast, RouteGeoJSON, RoadStation, RoadWeatherResult, Sky, SnotelResult, SnotelStation } from './types'

// Made-up Conditions page data for mock mode, so it can be worked on with no
// backend. Values are invented: a point forecast that cools with elevation,
// and a few stations near the mock trips (Front Range and Crested Butte)
// with plausible readings. Every attribution says it's sample data.

// The demo runs on this data too (api/demo.ts), and says so in its own words.
const SAMPLE = IS_DEMO ? 'Sample weather for the demo. It’s made up, not a forecast.' : 'Sample data (mock mode), not a forecast'

const round1 = (v: number) => Math.round(v * 10) / 10
const round2 = (v: number) => Math.round(v * 100) / 100

// A smooth, repeatable stand-in for terrain: higher toward the Divide.
const fakeElevationFt = (lat: number, lon: number) =>
  Math.round(9000 + 2200 * Math.sin(lat * 9) * Math.cos(lon * 7) + 900 * Math.sin(lon * 23))

// --- A made-up storm, hour by hour -------------------------------------------

/**
 * When the made-up weather happens, in hours from the anchor (now, or the
 * trip day's midnight): a storm, a smaller one after it, and how warm it is
 * at 9,000 ft.
 */
interface Storm {
  stormAt: number
  secondAt: number
  warmF: number
}

const bump = (t: number, c: number, s: number) => Math.exp(-((t - c) ** 2) / (2 * s * s))
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** "2026-11-21T06:00" as wall-clock milliseconds, and back. */
const wallMs = (local: string) => Date.parse(`${local}:00Z`)
const wallTime = (ms: number) => new Date(ms).toISOString().slice(0, 16)

interface SampleHours {
  hourly: Hourly
  freezingFt: number[]
  cloud: number[]
}

/**
 * Hours from `from` to `to` around a local anchor at an elevation: about
 * 3.6 °F colder per 1,000 ft, so the storm is rain low and snow high, a
 * daily swing, more snow and wind higher up, and the wind backing west after
 * the front.
 */
function sampleHours(anchor: string, ft: number, storm: Storm, from = -72, to = 72): SampleHours {
  const a = wallMs(anchor)
  const anchorHour = new Date(a).getUTCHours()
  const dk = (ft - 9000) / 1000
  const out: SampleHours = {
    hourly: { time: [], snow_in: [], rain_in: [], temp_f: [], wind_mph: [], gust_mph: [], wind_from_deg: [] },
    freezingFt: [],
    cloud: [],
  }
  for (let t = from; t < to; t++) {
    const hod = (((anchorHour + t) % 24) + 24) % 24
    const water = 0.028 * bump(t, storm.stormAt, 9) + 0.012 * bump(t, storm.secondAt, 5)
    const tRef =
      storm.warmF +
      7 * Math.sin((2 * Math.PI * (hod - 9)) / 24) -
      7 * bump(t, storm.stormAt + 16, 16) +
      9 * sigmoid((t - (storm.secondAt - 22)) / 8)
    const temp = tRef - 3.6 * dk
    const w = water * (1 + 0.22 * dk)
    let snow = 0
    let rain = 0
    if (temp <= 32) snow = w * clamp(13 + (32 - temp) * 0.3, 10, 18)
    else if (temp <= 35) {
      snow = (w * 8 * (35 - temp)) / 3
      rain = (w * (temp - 32)) / 3
    } else rain = w
    const wind = (9 + 15 * bump(t, storm.stormAt, 12) + 13 * bump(t, storm.stormAt + 30, 12) + 8 * bump(t, storm.secondAt, 8)) * (1 + 0.32 * dk)
    const h = out.hourly
    h.time.push(wallTime(a + t * 3_600_000))
    h.snow_in.push(round2(snow))
    h.rain_in.push(Math.round(rain * 1000) / 1000)
    h.temp_f.push(Math.round(temp))
    h.wind_mph.push(Math.round(wind))
    h.gust_mph.push(Math.round(wind * 1.55 + 3))
    h.wind_from_deg.push(t < storm.stormAt + 8 ? 225 : t < storm.secondAt - 12 ? 280 : 245)
    out.freezingFt.push(Math.round((9000 + ((tRef - 32) / 3.6) * 1000) / 10) * 10)
    out.cloud.push(clamp(0.2 + 0.9 * bump(t, storm.stormAt, 16) + 0.6 * bump(t, storm.secondAt, 10), 0, 1))
  }
  return out
}

/** Hours i to j of a sample, summed up as the backend sums a period. */
function summarise(s: SampleHours, i: number, j: number) {
  const h = s.hourly
  const nums = (vs: (number | null)[]) => vs.slice(i, j).filter((v): v is number => v != null)
  const snow = round1(h.snow_in.slice(i, j).reduce((a, v) => a + v, 0))
  const rain = round2(h.rain_in.slice(i, j).reduce((a, v) => a + v, 0))
  const cloud = s.cloud.slice(i, j).reduce((a, v) => a + v, 0) / Math.max(1, j - i)
  const gusts = nums(h.gust_mph)
  const top = i + h.gust_mph.slice(i, j).indexOf(Math.max(...gusts))
  const sky: Sky =
    snow >= 0.1 && rain >= 0.02 ? 'mixed' : snow >= 0.1 ? 'snow' : rain >= 0.02 ? 'rain' : cloud > 0.65 ? 'cloudy' : cloud > 0.33 ? 'partly' : 'clear'
  return {
    snow,
    rain,
    high: Math.max(...nums(h.temp_f)),
    low: Math.min(...nums(h.temp_f)),
    wind: Math.max(...nums(h.wind_mph)),
    gust: Math.max(...gusts),
    dir: h.wind_from_deg[top],
    freezing: Math.max(...s.freezingFt.slice(i, j)),
    sky,
  }
}

const localHour = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:00`

/**
 * The forecast at a point, as the backend answers it (internal/openmeteo):
 * at the point's elevation (metres, or a made-up one without it), every
 * hour from 72 hours ago to 72 ahead, and each 24 hours of that summed up.
 * A storm that peaked overnight, and a smaller one coming.
 */
export function samplePointForecast(lat: number, lon: number, elevationM?: number | null): PointForecast {
  const pointFt = elevationM != null ? Math.round(elevationM * 3.28084) : fakeElevationFt(lat, lon)
  const now = localHour(new Date())
  const s = sampleHours(now, pointFt, { stormAt: -16, secondAt: 44, warmF: 31 })
  return {
    model: 'sample',
    attribution: SAMPLE,
    latitude: lat,
    longitude: lon,
    timezone: 'America/Denver',
    valid_from: now,
    elevation_ft: pointFt,
    elevation_source: elevationM != null ? 'point' : 'model',
    temp_now_f: s.hourly.temp_f[72],
    periods: [0, 1, 2, 3, 4, 5].map((k) => {
      const p = summarise(s, k * 24, k * 24 + 24)
      return {
        from_hour: k * 24 - 72,
        to_hour: k * 24 - 48,
        snow_in: p.snow,
        rain_in: p.rain,
        high_f: p.high,
        low_f: p.low,
        sky: p.sky,
        gust_max_mph: p.gust,
        wind_from_deg: p.dir,
        freezing_level_ft: p.freezing,
      }
    }),
    hourly: s.hourly,
  }
}

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * A planned route's forecast around the trip's day, as the backend answers
 * it: the trailhead, mid-route, and summit, each with every hour from 72
 * before the day's midnight to 72 after, and the day summed up. A storm
 * two days before, clearing and windy on the day, and a smaller one after.
 * Beyond 16 days out it's too far; before today, past.
 */
export function sampleRouteForecast(geojson: RouteGeoJSON, date: string | null): RouteForecast {
  const samples = routeSamples(geojson)
  if (samples.length === 0) return { status: 'no_elevations', freezing_level_ft: null, points: [] }
  const [th, top] = routeEnds(samples)
  const placed = [th, midPoint(samples, th, top), top]
  const today = localDate(new Date())
  const day = date ?? today
  const base = { date: day, timezone: 'America/Denver', model: 'sample', attribution: SAMPLE }
  const last = new Date()
  last.setDate(last.getDate() + 15)
  if (day > localDate(last)) {
    const [y, m, d] = day.split('-').map(Number)
    const from = new Date(y, m - 1, d - 15)
    return { ...base, status: 'too_far', available_from: localDate(from), freezing_level_ft: null, points: placed.map((p) => ({ ...p, forecast: null })) }
  }
  if (day < today) return { ...base, status: 'past', freezing_level_ft: null, points: placed.map((p) => ({ ...p, forecast: null })) }
  const at = (ft: number): RouteDayForecast => {
    const s = sampleHours(`${day}T00:00`, ft, { stormAt: -40, secondAt: 58, warmF: 29 })
    const d = summarise(s, 72, 96)
    const before = summarise(s, 0, 72)
    const tour = summarise(s, 78, 90)
    return {
      sky: d.sky,
      high_f: d.high,
      low_f: d.low,
      snow_in: d.snow,
      rain_in: d.rain,
      snow_before_72h_in: before.snow,
      rain_before_72h_in: before.rain,
      wind_mph: tour.wind,
      gust_mph: tour.gust,
      wind_from_deg: tour.dir,
      freezing_level_ft: tour.freezing,
      hourly: s.hourly,
    }
  }
  const points = placed.map((p) => ({ ...p, forecast: at(p.elevation_ft) }))
  const freezing = Math.max(...points.map((p) => p.forecast.freezing_level_ft ?? -Infinity))
  return { ...base, status: 'ready', freezing_level_ft: Number.isFinite(freezing) ? freezing : null, points }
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

/**
 * Mock mode's ratings for a center, made up: the center's box cut into a
 * west zone at Considerable and an east one at Moderate, issued three hours
 * ago and expiring in 21. The advice is the standard advice for each rating.
 */
export function sampleCenterZones(centerId: string, now = new Date()): ForecastZones {
  const center = avalancheCenter(centerId)
  const box = CENTER_BOUNDS[centerId]
  if (!center || !box) return { type: 'FeatureCollection', features: [] }
  const [w, s, e, n] = box
  const mid = (w + e) / 2
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString().slice(0, 19)
  const zone = (
    id: number,
    name: string,
    west: number,
    east: number,
    level: 2 | 3,
    south = s,
    north = n,
  ): ForecastZones['features'][number] => ({
    type: 'Feature',
    id,
    geometry: { type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
    properties: {
      name,
      center: center.name,
      center_id: center.id.toUpperCase(),
      center_link: center.url,
      danger: level === 3 ? 'considerable' : 'moderate',
      danger_level: level,
      travel_advice:
        level === 3
          ? 'Dangerous avalanche conditions. Careful snowpack evaluation, cautious route-finding and conservative decision-making essential.'
          : 'Heightened avalanche conditions on specific terrain features. Evaluate snow and terrain carefully; identify features of concern.',
      color: level === 3 ? '#ff9933' : '#f4e500',
      stroke: '#484848',
      link: center.url,
      timezone: 'America/Denver',
      start_date: at(-3),
      end_date: at(21),
      warning: { product: null },
    },
  })
  return {
    type: 'FeatureCollection',
    // CAIC's zones share one name in the live feed, so the mock's do too (the zone picker shows a map for them).
    features:
      centerId === 'caic'
        ? [zone(9001, 'CAIC zone', w, mid, 3), zone(9002, 'CAIC zone', mid, e, 2)]
        : [zone(9001, 'Sample zone west', w, mid, 3), zone(9002, 'Sample zone east', mid, e, 2)],
  }
}
