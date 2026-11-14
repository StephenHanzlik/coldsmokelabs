import type { Trip } from './types'
import { stateName } from './states'

// The near-treeline elevation band that splits a route into the three bands
// the rose uses: below treeline (BTL), near treeline (NTL), and above
// treeline (ALP). A trip can set its own; otherwise it gets a rough default
// for its state.
//
// These defaults are deliberately rough starting points, in feet. Treeline
// moves a lot within a state, and each avalanche center draws its elevation
// bands its own way, so the UI labels them as defaults and asks people to
// match their forecast.
const STATE_DEFAULTS_FT: Record<string, [number, number]> = {
  AK: [1500, 2500],
  AZ: [10500, 11500],
  CA: [7000, 8500],
  CO: [11000, 12000],
  ID: [7000, 8500],
  MT: [7000, 8500],
  NH: [4000, 5000],
  NM: [11000, 12000],
  NV: [7000, 8500],
  OR: [5500, 7000],
  UT: [8000, 9500],
  WA: [4500, 6000],
  WY: [8000, 9500],
}

export const FT_PER_M = 3.28084
export const mToFt = (m: number) => m * FT_PER_M
export const ftToM = (ft: number) => ft / FT_PER_M

export type BandKey = 'BTL' | 'NTL' | 'ALP'

export interface TreelineBand {
  lowFt: number
  highFt: number
  // 'trip': set for this trip. 'default': the state's rough default.
  source: 'trip' | 'default'
  // For the "rough default for Colorado" label.
  stateLabel: string | null
}

export function defaultTreelineFt(state: string | null): [number, number] | null {
  return state ? STATE_DEFAULTS_FT[state] ?? null : null
}

// null when the trip hasn't set one and its state has no default.
export function treelineFor(trip: Trip): TreelineBand | null {
  const stateLabel = stateName(trip.state)
  if (trip.treeline_low_m != null && trip.treeline_high_m != null) {
    return {
      lowFt: Math.round(mToFt(trip.treeline_low_m)),
      highFt: Math.round(mToFt(trip.treeline_high_m)),
      source: 'trip',
      stateLabel,
    }
  }
  const d = defaultTreelineFt(trip.state)
  return d ? { lowFt: d[0], highFt: d[1], source: 'default', stateLabel } : null
}

export function bandOf(elevationFt: number, band: TreelineBand): BandKey {
  if (elevationFt >= band.highFt) return 'ALP'
  if (elevationFt >= band.lowFt) return 'NTL'
  return 'BTL'
}
