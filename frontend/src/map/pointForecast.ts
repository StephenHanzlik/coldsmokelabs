export { compassPoint } from './conditionLayers'

// What the point forecast popup says, kept apart from its markup so it can
// be tested: how snow and rain amounts read.

export const feet = (v: number) => `${Math.round(v).toLocaleString('en-US')} ft`

export interface Precip {
  kind: 'snow' | 'rain' | 'mixed' | 'none'
  /** "1.7″", or null without snow. */
  snow: string | null
  /** "0.08″", or null without rain. */
  rain: string | null
}

/** Snow and rain for one period. Traces (under 0.1″ of snow, 0.02″ of rain) read as none. */
export function precip(snowIn: number, rainIn: number): Precip {
  const snow = snowIn >= 0.1 ? `${snowIn < 10 ? snowIn.toFixed(1) : Math.round(snowIn)}″` : null
  const rain = rainIn >= 0.02 ? `${rainIn.toFixed(2)}″` : null
  const kind = snow && rain ? 'mixed' : snow ? 'snow' : rain ? 'rain' : 'none'
  return { kind, snow, rain }
}

/** The same in words: "1.7″ snow, 0.08″ rain". Null when nothing falls. */
export function precipWords(snowIn: number, rainIn: number): string | null {
  const p = precip(snowIn, rainIn)
  const parts = [p.snow && `${p.snow} snow`, p.rain && `${p.rain} rain`].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}
