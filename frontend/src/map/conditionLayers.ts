import type { FeatureCollection, Point } from 'geojson'
import type { RoadStation, SnotelStation } from '../api/types'

// The Conditions map's station layers, as data: what each station says on the
// map, when its reading counts as old, and the GeoJSON the map draws. The
// hooks that fetch and draw them are in useConditionLayers.ts.

/** A reading older than this is drawn faded, and its popup says how old it is. */
export const STALE_MS = 3 * 3_600_000

export const isStale = (observedAt: string | null, now = Date.now()) =>
  !observedAt || now - new Date(observedAt).getTime() > STALE_MS

export interface StationProps {
  id: string
  label: string
  stale: boolean
}

const signed = (v: number) => (v > 0 ? `+${v}` : String(v))

/** What a SNOTEL station says on the map: its snow depth and the day's change, or its temperature. */
export function snotelLabel(s: SnotelStation): string {
  if (s.snow_depth_in != null) {
    const depth = `${Math.round(s.snow_depth_in)}″`
    const change = s.snow_depth_change_24h_in
    return change != null && Math.round(change) !== 0 ? `${depth} ${signed(Math.round(change))}` : depth
  }
  if (s.air_temp_f != null) return `${Math.round(s.air_temp_f)}°`
  return ''
}

/** What a road station says on the map: its air temperature, and the gust if there's one worth noting. */
export function roadLabel(s: RoadStation): string {
  const parts: string[] = []
  if (s.air_temp_f != null) parts.push(`${Math.round(s.air_temp_f)}°`)
  if (s.wind_gust_mph != null && s.wind_gust_mph >= 15) parts.push(`G${Math.round(s.wind_gust_mph)}`)
  return parts.join(' ')
}

export function stationFeatures<T extends { lat: number; lon: number }>(
  stations: T[],
  id: (s: T) => string,
  label: (s: T) => string,
  observedAt: (s: T) => string | null,
  now = Date.now(),
): FeatureCollection<Point, StationProps> {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature',
      properties: { id: id(s), label: label(s), stale: isStale(observedAt(s), now) },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** A wind direction (where it blows from) as a compass point. */
export const compassPoint = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]

/** "25 min ago", "3 h ago", "2 days ago". */
export function ageText(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000))
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}
