import { PROBLEM_TYPES } from './planForm'

// An avalanche seen on the day, beyond the observation's own text and point:
// what kind it was, what set it off, how big, when it ran, its slope, and an
// outline drawn on the trip map from the crown down to the toe of the debris.
// It rides in observations.data.avalanche, as other extras ride in that
// column. Every field is optional: a slide seen across the valley may give
// only a size and an aspect.
//
// The outline's top and toe elevations and its length are read from the
// terrain tiles when it's drawn and kept with it, so the record shows them
// without fetching tiles. They're read again whenever the outline changes.

export interface AvalancheDetails {
  /** One of PROBLEM_TYPES, so it can be set against the plan's problems. */
  type?: string
  trigger?: string
  /** Destructive size, "D1" to "D5", halves included. */
  size?: string
  /** When it ran. */
  age?: string
  aspect?: string
  slope_angle_deg?: number
  crown_depth_cm?: number
  involvement?: string
  /** Crown to toe, as [lon, lat] rings (the first is the outline). */
  outline?: [number, number][][]
  /** Read from the outline: the highest and lowest ground, and how far apart they lie. */
  top_m?: number
  toe_m?: number
  length_m?: number
}

export const AVALANCHE_TYPES = PROBLEM_TYPES

export const AVALANCHE_TRIGGERS = [
  { value: 'natural', label: 'Natural' },
  { value: 'rider_accidental', label: 'Rider, by accident' },
  { value: 'rider_intentional', label: 'Rider, on purpose' },
  { value: 'remote', label: 'Remote' },
  { value: 'explosive', label: 'Explosives' },
  { value: 'unknown', label: 'Unknown' },
]

export const AVALANCHE_SIZES = ['D1', 'D1.5', 'D2', 'D2.5', 'D3', 'D3.5', 'D4', 'D4.5', 'D5']

export const AVALANCHE_AGES = [
  { value: 'today', label: 'Today' },
  { value: 'recent', label: 'In the last two days' },
  { value: 'older', label: 'Older' },
  { value: 'unknown', label: 'Unknown' },
]

export const AVALANCHE_INVOLVEMENT = [
  { value: 'none', label: 'No one caught' },
  { value: 'caught', label: 'Caught, not buried' },
  { value: 'partly_buried', label: 'Partly buried' },
  { value: 'fully_buried', label: 'Fully buried' },
]

const labelOf = (list: { value: string; label: string }[], v: string | undefined) => list.find((x) => x.value === v)?.label

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The avalanche details in an observation's data, if it holds any. */
export function avalancheOf(data: unknown): AvalancheDetails | null {
  if (!isObject(data) || !isObject(data.avalanche)) return null
  return data.avalanche as AvalancheDetails
}

/** The details with empty fields dropped, or undefined when nothing is left. */
export function cleanAvalanche(a: AvalancheDetails): AvalancheDetails | undefined {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(a)) {
    if (v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) continue
    if (Array.isArray(v) && v.length === 0) continue
    out[k] = v
  }
  if (!out.outline) {
    delete out.top_m
    delete out.toe_m
    delete out.length_m
  }
  return Object.keys(out).length ? (out as AvalancheDetails) : undefined
}

const ft = (m: number) => `${Math.round(m * 3.28084).toLocaleString('en-US')} ft`

/** The details as an entry's facts, in the order they're asked. */
export function avalancheFacts(a: AvalancheDetails): { label: string; value: string }[] {
  const facts: { label: string; value: string }[] = []
  if (a.type) facts.push({ label: 'Type', value: a.type })
  const trigger = labelOf(AVALANCHE_TRIGGERS, a.trigger)
  if (trigger) facts.push({ label: 'Trigger', value: trigger })
  if (a.size) facts.push({ label: 'Size', value: a.size })
  const age = labelOf(AVALANCHE_AGES, a.age)
  if (age) facts.push({ label: 'Ran', value: age })
  if (a.aspect) facts.push({ label: 'Aspect', value: a.aspect })
  if (a.slope_angle_deg != null) facts.push({ label: 'Slope', value: `${a.slope_angle_deg}°` })
  if (a.crown_depth_cm != null) facts.push({ label: 'Crown', value: `${a.crown_depth_cm} cm` })
  if (a.outline && a.top_m != null && a.toe_m != null) {
    facts.push({ label: 'Start zone', value: ft(a.top_m) })
    facts.push({ label: 'Toe', value: ft(a.toe_m) })
    facts.push({ label: 'Vertical fall', value: ft(a.top_m - a.toe_m) })
  }
  const who = labelOf(AVALANCHE_INVOLVEMENT, a.involvement)
  if (who) facts.push({ label: 'People', value: who })
  return facts
}

// --- The outline ---------------------------------------------------------------

const EARTH_R = 6371008.8
const RAD = Math.PI / 180

function haversineM([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
  const dLat = (lat2 - lat1) * RAD
  const dLon = (lon2 - lon1) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Points every `stepM` metres or closer along a closed ring, its corners included. */
export function ringSamples(ring: [number, number][], stepM = 20): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]
    const b = ring[i + 1]
    const n = Math.max(1, Math.ceil(haversineM(a, b) / stepM))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

export interface OutlineStats {
  top_m: number
  toe_m: number
  length_m: number
  /** Where the highest ground is, [lon, lat]: the start zone. */
  top_at: [number, number]
}

/** "Start zone 11,820 ft · 880 ft vertical · 2,100 ft long", for the form. */
export const outlineSummary = (s: OutlineStats) =>
  `Start zone ${ft(s.top_m)} · ${ft(s.top_m - s.toe_m)} vertical · ${ft(s.length_m)} long`

/**
 * The outline's highest and lowest ground and the distance between them on
 * the map, from the elevation at points around its edge. Null when an
 * elevation can't be read.
 */
export async function outlineStats(
  rings: [number, number][][],
  elevation: (lon: number, lat: number) => Promise<number | null>,
): Promise<OutlineStats | null> {
  const ring = rings[0]
  if (!ring || ring.length < 4) return null
  const pts = ringSamples(ring)
  const els = await Promise.all(pts.map(([lon, lat]) => elevation(lon, lat)))
  if (els.some((e) => e == null)) return null
  let hi = 0
  let lo = 0
  els.forEach((e, i) => {
    if ((e as number) > (els[hi] as number)) hi = i
    if ((e as number) < (els[lo] as number)) lo = i
  })
  const r = (v: number) => Math.round(v * 10) / 10
  return {
    top_m: r(els[hi] as number),
    toe_m: r(els[lo] as number),
    length_m: Math.round(haversineM(pts[hi], pts[lo])),
    top_at: pts[hi],
  }
}

/** Six decimal places, as every map shape keeps (Terra Draw drops anything finer). */
export const roundRings = (rings: [number, number][][]): [number, number][][] =>
  rings.map((ring) => ring.map(([lon, lat]) => [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] as [number, number]))
