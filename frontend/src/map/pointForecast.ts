import type { ForecastBand } from '../api/types'

export { compassPoint } from './conditionLayers'

// What the point forecast popup says, kept apart from its markup so it can
// be tested: where the freezing level falls among the bands, and how a
// band's snow or rain reads.

export const feet = (v: number) => `${Math.round(v).toLocaleString('en-US')} ft`

/**
 * Where the freezing level line goes among bands listed highest first: after
 * band i, so between it and the next one down. -1 puts it above the top
 * band, bands.length - 1 below the bottom one, and null means no line.
 */
export function freezingLineAfter(bands: ForecastBand[], freezingFt: number | null): number | null {
  if (freezingFt == null || bands.length === 0) return null
  for (let i = 0; i < bands.length; i++) if (bands[i].elevation_ft < freezingFt) return i - 1
  return bands.length - 1
}

export interface Precip {
  kind: 'snow' | 'rain' | 'mixed' | 'none'
  /** "1.7″", or null without snow. */
  snow: string | null
  /** "0.08″", or null without rain. */
  rain: string | null
}

/** A band's snow and rain for one period. Traces (under 0.1″ of snow, 0.02″ of rain) read as none. */
export function precip(snowIn: number, rainIn: number): Precip {
  const snow = snowIn >= 0.1 ? `${snowIn < 10 ? snowIn.toFixed(1) : Math.round(snowIn)}″` : null
  const rain = rainIn >= 0.02 ? `${rainIn.toFixed(2)}″` : null
  const kind = snow && rain ? 'mixed' : snow ? 'snow' : rain ? 'rain' : 'none'
  return { kind, snow, rain }
}

/** The same in words, for the point's own line: "1.7″ snow, 0.08″ rain". Null when nothing falls. */
export function precipWords(snowIn: number, rainIn: number): string | null {
  const p = precip(snowIn, rainIn)
  const parts = [p.snow && `${p.snow} snow`, p.rain && `${p.rain} rain`].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

/** "9 PM" from Open-Meteo's local "2026-11-16T21:00". */
export function localHour(iso: string): string {
  const h = Number(iso.slice(11, 13))
  if (Number.isNaN(h)) return ''
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`
}
