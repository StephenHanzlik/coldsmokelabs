import type { RouteGeoJSON, RouteLineFeature, RoutePosition, RouteWaypointFeature, TripStatus } from './types'

// Mock mode only. Made-up planned routes and recorded tracks for the sample
// trips (yours and the community's), generated from a few numbers per trip so
// each looks like a skin track up and a ski line down. The planned route is a
// clean loop; the recorded track wanders off it, carries timestamps, and puts
// the trip's field record (PIT-01, OBS-02, ...) on the map as waypoints. The
// sample trip still in Ride is the exception: its entries carry their own
// points instead (sampleTrackPoint), as real ones do, and draw as pins.

// Where a sample trip starts and how high it goes.
export interface SampleSite {
  id: string
  lat: number
  lng: number
  max_elevation_ft: number
  status: TripStatus
}

interface Stop {
  // Fraction of the way along the line, 0 to 1.
  at: number
  name: string
}

interface RouteSpec {
  // Degrees clockwise from north, trailhead to high point.
  heading: number
  miles: number
  gainFt: number
  // How far the skin track and the descent bow out to each side, as a
  // fraction of the one-way distance.
  bow: number
  descentBow: number
  // Where the party turned around on the way up, if short of the top.
  turnaroundAt?: number
  start: string
  hours: number
  planStops: Stop[]
  fieldStops: Stop[]
}

const SPECS: Record<string, RouteSpec> = {
  'c-0218': {
    heading: 285,
    miles: 2.6,
    gainFt: 1650,
    bow: 0.1,
    descentBow: 0.16,
    turnaroundAt: 0.66,
    start: '2026-11-09T07:40:00-07:00',
    hours: 4.2,
    planStops: [{ at: 0.5, name: 'Ridge' }],
    fieldStops: [
      { at: 0.16, name: 'OBS-02 · Whumpf' },
      { at: 0.33, name: 'PIT-01 · ECTP 12' },
      { at: 0.5, name: 'Turnaround' },
    ],
  },
  'c-0215': {
    heading: 110,
    miles: 2.1,
    gainFt: 1300,
    bow: 0.14,
    descentBow: 0.12,
    start: '2026-11-07T08:15:00-07:00',
    hours: 3.6,
    planStops: [],
    fieldStops: [
      { at: 0.3, name: 'TEST-01 · CT 21' },
      { at: 0.48, name: 'OBS-03 · Shooting cracks' },
    ],
  },
  'c-0211': {
    heading: 165,
    miles: 2.3,
    gainFt: 2000,
    bow: 0.12,
    descentBow: 0.2,
    start: '2026-11-06T07:30:00-06:00',
    hours: 5.1,
    planStops: [],
    fieldStops: [
      { at: 0.28, name: 'Regroup' },
      { at: 0.4, name: 'PIT-01 · ECTN 18' },
    ],
  },
  'c-0209': {
    heading: 210,
    miles: 1.8,
    gainFt: 1100,
    bow: 0.16,
    descentBow: 0.1,
    start: '2026-11-05T09:00:00-08:00',
    hours: 3.4,
    planStops: [],
    fieldStops: [{ at: 0.62, name: 'OBS-02 · Rollerballs' }],
  },
  'c-0204': {
    heading: 25,
    miles: 1.6,
    gainFt: 1650,
    bow: 0.1,
    descentBow: 0.14,
    start: '2026-11-02T07:00:00-07:00',
    hours: 3.8,
    planStops: [],
    fieldStops: [
      { at: 0.3, name: 'TEST-01 · ECTX' },
      { at: 0.44, name: 'TEST-02 · PST End' },
    ],
  },
  'c-0201': {
    heading: 300,
    miles: 2.8,
    gainFt: 2400,
    bow: 0.12,
    descentBow: 0.22,
    start: '2026-11-22T07:00:00-07:00',
    hours: 5.5,
    planStops: [
      { at: 0.3, name: 'Check in: saddle' },
      { at: 0.5, name: 'East ridge' },
      { at: 0.72, name: 'Bail: low-angle trees' },
    ],
    fieldStops: [],
  },
  'c-0198': {
    heading: 60,
    miles: 1.9,
    gainFt: 2000,
    bow: 0.12,
    descentBow: 0.15,
    start: '2026-11-10T08:00:00-08:00',
    hours: 4.4,
    planStops: [],
    fieldStops: [
      { at: 0.25, name: 'OBS-01 · Cracking' },
      { at: 0.4, name: 'OBS-04 · Fresh slide' },
    ],
  },
  'c-0193': {
    heading: 95,
    miles: 2.0,
    gainFt: 1700,
    bow: 0.09,
    descentBow: 0.18,
    start: '2026-10-31T08:00:00-06:00',
    hours: 4.6,
    planStops: [],
    fieldStops: [
      { at: 0.36, name: 'PIT-01 · ECTN 22' },
      { at: 0.5, name: 'OBS-05 · Cornice' },
    ],
  },
  // Your own sample trips (api/yourReports.ts).
  'mock-trip-snoqualmie': {
    heading: 200,
    miles: 1.4,
    gainFt: 900,
    bow: 0.18,
    descentBow: 0.14,
    start: '2026-02-02T09:30:00-08:00',
    hours: 4.5,
    planStops: [],
    fieldStops: [{ at: 0.4, name: 'OBS-02 · Flat light' }],
  },
  'mock-trip-red-mountain': {
    heading: 70,
    miles: 1.9,
    gainFt: 1500,
    bow: 0.1,
    descentBow: 0.17,
    start: '2026-02-21T07:30:00-07:00',
    hours: 4.1,
    planStops: [],
    fieldStops: [
      { at: 0.32, name: 'TEST-01 · ECTN 15' },
      { at: 0.5, name: 'Ridge, 12:40' },
    ],
  },
  'mock-trip-teton': {
    heading: 15,
    miles: 1.5,
    gainFt: 1650,
    bow: 0.09,
    descentBow: 0.12,
    start: '2026-03-14T07:15:00-06:00',
    hours: 3.6,
    planStops: [],
    fieldStops: [
      { at: 0.38, name: 'TEST-01 · CT 24' },
      { at: 0.55, name: 'OBS-02 · Watched Twin Slides' },
    ],
  },
  'mock-trip-loveland': {
    heading: 250,
    miles: 2.2,
    gainFt: 1400,
    bow: 0.12,
    descentBow: 0.15,
    turnaroundAt: 0.6,
    start: '2026-11-08T08:30:00-07:00',
    hours: 3.9,
    planStops: [],
    // Its observations and tests are placed with sampleTrackPoint.
    fieldStops: [{ at: 0.5, name: 'Turned around: first bench' }],
  },
  'mock-trip-berthoud': {
    heading: 330,
    miles: 2.4,
    gainFt: 1500,
    bow: 0.1,
    descentBow: 0.16,
    start: '2026-11-21T07:30:00-07:00',
    hours: 4.5,
    planStops: [
      { at: 0.24, name: 'Check in: first bench' },
      { at: 0.5, name: 'Second bench' },
    ],
    fieldStops: [],
  },
}

// Small seeded random numbers, so each trip's track looks the same on every load.
function rng(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h += 0x6d2b79f5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const M_PER_FT = 0.3048
const MI_PER_DEG_LAT = 69

interface Sample {
  along: number
  lateral: number
  eleFt: number
}

function toPosition(trip: SampleSite, spec: RouteSpec, s: Sample): RoutePosition {
  const h = (spec.heading * Math.PI) / 180
  const north = s.along * Math.cos(h) - s.lateral * Math.sin(h)
  const east = s.along * Math.sin(h) + s.lateral * Math.cos(h)
  const lat = trip.lat + north / MI_PER_DEG_LAT
  const lng = trip.lng + east / (MI_PER_DEG_LAT * Math.cos((trip.lat * Math.PI) / 180))
  return [lng, lat, Math.round(s.eleFt * M_PER_FT * 10) / 10]
}

const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2

function ascent(spec: RouteSpec, base: number, t: number): Sample {
  const L = spec.miles
  // Switchbacks in the steep top half of the skin track.
  const zig = t > 0.55 ? 0.04 * L * Math.sin(12 * Math.PI * t) * ((t - 0.55) / 0.45) : 0
  return { along: t * L, lateral: spec.bow * L * Math.sin(Math.PI * t) + zig, eleFt: base + spec.gainFt * ease(t) }
}

function descent(spec: RouteSpec, base: number, t: number): Sample {
  const L = spec.miles
  return { along: t * L, lateral: -spec.descentBow * L * Math.sin(Math.PI * t), eleFt: base + spec.gainFt * ease(t) }
}

function waypoint(name: string, at: RoutePosition): RouteWaypointFeature {
  return { type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at } }
}

const stopsOn = (coords: RoutePosition[], stops: Stop[]) =>
  stops.map((s) => waypoint(s.name, coords[Math.min(coords.length - 1, Math.round(s.at * (coords.length - 1)))]))

export interface SampleRoutes {
  planned: RouteGeoJSON
  // null for a trip shared from its plan, before anyone has been out.
  recorded: RouteGeoJSON | null
}

export function sampleRoutes(trip: SampleSite): SampleRoutes | null {
  const spec = SPECS[trip.id]
  if (!spec) return null
  const base = trip.max_elevation_ft - spec.gainFt
  const N = 56

  // Planned: up the skin track, down the ski line.
  const planSamples: Sample[] = []
  for (let i = 0; i <= N; i++) planSamples.push(ascent(spec, base, i / N))
  for (let i = N; i >= 0; i--) planSamples.push(descent(spec, base, i / N))
  const planCoords = planSamples.map((s) => toPosition(trip, spec, s))
  const planned: RouteGeoJSON = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { name: 'Planned route' }, geometry: { type: 'LineString', coordinates: planCoords } },
      ...(trip.status === 'planning' ? stopsOn(planCoords, spec.planStops) : []),
    ],
  }

  if (trip.status === 'planning') return { planned, recorded: null }

  // Recorded: the same idea, wandering off the plan. A turnaround comes back
  // down beside the up-track instead of taking the planned ski line.
  const rand = rng(trip.id)
  const top = spec.turnaroundAt ?? 1
  const rec: Sample[] = []
  const up = Math.round(N * top)
  for (let i = 0; i <= up; i++) rec.push(ascent(spec, base, i / N))
  if (spec.turnaroundAt) {
    for (let i = up; i >= 0; i--) {
      const s = ascent(spec, base, i / N)
      rec.push({ ...s, lateral: s.lateral + 0.03 * spec.miles })
    }
  } else {
    for (let i = N; i >= 0; i--) rec.push(descent(spec, base, i / N))
  }
  let drift = 0
  const recCoords = rec.map((s, i) => {
    drift = drift * 0.85 + (rand() - 0.5) * 0.02 * spec.miles
    const edge = i === 0 || i === rec.length - 1 ? 0 : 1
    return toPosition(trip, spec, { ...s, lateral: s.lateral + drift * edge, eleFt: s.eleFt + (rand() - 0.5) * 12 })
  })
  const startMs = Date.parse(spec.start)
  const upShare = 0.62
  const coordTimes = recCoords.map((_, i) => {
    const half = rec.length / 2
    const frac = i < half ? (i / half) * upShare : upShare + ((i - half) / half) * (1 - upShare)
    return new Date(startMs + frac * spec.hours * 3_600_000).toISOString()
  })
  const recordedLine: RouteLineFeature = {
    type: 'Feature',
    properties: { name: 'Recorded track', coordTimes },
    geometry: { type: 'LineString', coordinates: recCoords },
  }
  const recorded: RouteGeoJSON = { type: 'FeatureCollection', features: [recordedLine, ...stopsOn(recCoords, spec.fieldStops)] }

  return { planned, recorded }
}

/** A point [lon, lat] this far (0 to 1) along a sample trip's recorded track, for placing its entries. */
export function sampleTrackPoint(trip: SampleSite, at: number): [number, number] | null {
  const line = sampleRoutes(trip)?.recorded?.features[0]
  if (!line || line.geometry.type !== 'LineString') return null
  const coords = line.geometry.coordinates
  const [lon, lat] = coords[Math.min(coords.length - 1, Math.round(at * (coords.length - 1)))]
  return [lon, lat]
}
