import type { Feature, FeatureCollection, Point, Polygon } from 'geojson'
import type { ForecastCell, ForecastGrid, RoadStation, SnotelStation } from '../api/types'

// The Weather map's data layers, as data: what each forecast variable is
// called and how it's coloured, and the GeoJSON the map draws. The hooks
// that fetch and draw them are in useConditionLayers.ts.
//
// Colours keep clear of the slope bands (yellow to black), the avalanche
// problem palette, and lime: snow is a blue ramp, wind a slate one, and
// temperature and freezing level run from blue (cold) through white at
// freezing to a warm brown.

export type GridVariable = 'snow_72h_in' | 'snow_24h_in' | 'temp_f' | 'gust_max_24h_mph' | 'freezing_level_ft'

export interface GridVariableDef {
  key: GridVariable
  /** The select's option, and the key's title. */
  label: string
  unit: string
  /** [value, colour] stops for the fill, ascending. */
  stops: [number, string][]
  /** The label drawn on each cell, and the ends of the key's ramp. */
  format: (v: number) => string
  /** Leave dry cells unlabelled: a field of zeros says less than the pale fill. */
  quietZero?: boolean
}

const SNOW = ['#f4f7fa', '#d4e3f0', '#9cc0e0', '#5b8fc7', '#2f5fa3', '#1d2f6b']
const inches = (v: number) => (v < 0.05 ? '0' : v < 10 ? `${v.toFixed(1)}″` : `${Math.round(v)}″`)

export const GRID_VARIABLES: GridVariableDef[] = [
  {
    key: 'snow_72h_in',
    label: 'Snow, next 72 h',
    unit: 'in',
    stops: [0, 1, 4, 8, 14, 24].map((v, i) => [v, SNOW[i]]),
    format: inches,
    quietZero: true,
  },
  {
    key: 'snow_24h_in',
    label: 'Snow, next 24 h',
    unit: 'in',
    stops: [0, 0.5, 2, 4, 8, 14].map((v, i) => [v, SNOW[i]]),
    format: inches,
    quietZero: true,
  },
  {
    key: 'temp_f',
    label: 'Temperature now',
    unit: '°F',
    stops: [
      [-10, '#2a3f7a'],
      [10, '#5b8fc7'],
      [25, '#c7dcef'],
      [32, '#f3f3f1'],
      [40, '#e8cfa6'],
      [55, '#b87a3d'],
    ],
    format: (v) => `${Math.round(v)}°`,
  },
  {
    key: 'gust_max_24h_mph',
    label: 'Strongest gust, next 24 h',
    unit: 'mph',
    stops: [
      [0, '#f3f4f2'],
      [15, '#d9dde6'],
      [30, '#a7b0c8'],
      [45, '#6f7aa3'],
      [60, '#454c7d'],
      [80, '#262a52'],
    ],
    format: (v) => String(Math.round(v)),
  },
  {
    key: 'freezing_level_ft',
    label: 'Freezing level now',
    unit: 'ft',
    stops: [
      [4000, '#2a3f7a'],
      [7000, '#6f96c9'],
      [10000, '#dfe8f1'],
      [13000, '#e8cfa6'],
      [16000, '#b87a3d'],
    ],
    format: (v) => `${(v / 1000).toFixed(1)}k`,
  },
]

export const gridVariable = (key: GridVariable): GridVariableDef =>
  GRID_VARIABLES.find((v) => v.key === key) ?? GRID_VARIABLES[0]

export const isGridVariable = (v: unknown): v is GridVariable => GRID_VARIABLES.some((d) => d.key === v)

/** MapLibre's fill-color for a variable: a linear ramp through its stops. */
export function fillColor(def: GridVariableDef): unknown[] {
  return ['interpolate', ['linear'], ['get', 'value'], ...def.stops.flat()]
}

export interface CellProps {
  value: number
  label: string
}

/**
 * The grid as one square per point, filling its cell, for one variable.
 * Points with no value for it are left out, so the map shows a gap rather
 * than a guess.
 */
export function gridFeatures(grid: ForecastGrid, key: GridVariable): FeatureCollection<Polygon, CellProps> {
  const def = gridVariable(key)
  const dLat = grid.lat_step / 2
  const dLon = grid.lon_step / 2
  const features: Feature<Polygon, CellProps>[] = []
  for (const c of grid.cells) {
    const value = c[key as keyof ForecastCell]
    if (typeof value !== 'number') continue
    const [w, e, s, n] = [c.lon - dLon, c.lon + dLon, c.lat - dLat, c.lat + dLat]
    features.push({
      type: 'Feature',
      properties: { value, label: def.quietZero && value < 0.05 ? '' : def.format(value) },
      geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    })
  }
  return { type: 'FeatureCollection', features }
}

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
