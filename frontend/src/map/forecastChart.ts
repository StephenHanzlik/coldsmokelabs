import type { Hourly, RouteDayForecast, Sky } from '../api/types'
import { compassPoint } from './conditionLayers'

// What the forecast chart and the card around it say, kept apart from the
// markup so it can be tested. Both forecast cards (Plan's weather on the
// route and the Conditions map's point popup) draw 72 hours before an anchor
// and 72 after it: the trip day's midnight in Plan, now on the map. Times
// are the spot's own local clock ("2026-11-21T06:00"), compared as wall
// clock times so the browser's time zone never shifts them.

/** Where the chart's hours are counted from: the trip day, or now. */
export type ChartAnchor = 'day' | 'now'

export interface ChartHour {
  /** Hours from the anchor, -72 up to 71. */
  t: number
  snow: number
  rain: number
  temp: number | null
  wind: number | null
  gust: number | null
  dir: number | null
}

const HOUR = 3_600_000
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A local time as wall-clock milliseconds. */
export const wallMs = (local: string) => Date.parse(`${local.length === 10 ? `${local}T00:00` : local}:00Z`)

/** The hours from 72 before the anchor to 72 after, as far as the series has them. */
export function chartHours(h: Hourly, anchor: string): ChartHour[] {
  const a = wallMs(anchor)
  const out: ChartHour[] = []
  h.time.forEach((time, i) => {
    const t = Math.round((wallMs(time) - a) / HOUR)
    if (t < -72 || t >= 72) return
    out.push({
      t,
      snow: h.snow_in[i] ?? 0,
      rain: h.rain_in[i] ?? 0,
      temp: h.temp_f[i] ?? null,
      wind: h.wind_mph[i] ?? null,
      gust: h.gust_mph[i] ?? null,
      dir: h.wind_from_deg[i] ?? null,
    })
  })
  return out
}

export interface WindowTotal {
  snow: number
  rain: number
  /** Hours the series has in the window; 0 past the end of the forecast. */
  hours: number
}

/** Snow and rain in the 72 hours before the anchor, its 24 hours, and the 48 after. */
export function windowTotals(hours: ChartHour[]): { before: WindowTotal; anchor: WindowTotal; after: WindowTotal } {
  const total = (from: number, to: number): WindowTotal => {
    const hs = hours.filter((h) => h.t >= from && h.t < to)
    return {
      snow: Math.round(hs.reduce((a, h) => a + h.snow, 0) * 10) / 10,
      rain: Math.round(hs.reduce((a, h) => a + h.rain, 0) * 100) / 100,
      hours: hs.length,
    }
  }
  return { before: total(-72, 0), anchor: total(0, 24), after: total(24, 72) }
}

/** The six 24-hour columns' heads, oldest first: day names, or hours ago and ahead. */
export function columnHeads(anchor: string, mode: ChartAnchor): { head: string; sub: string }[] {
  const a = wallMs(anchor)
  return [-72, -48, -24, 0, 24, 48].map((from) => {
    if (mode === 'now') {
      const span = `${Math.abs(from)}–${Math.abs(from + 24)}`
      return from < 0 ? { head: span, sub: 'h ago' } : { head: span, sub: 'h ahead' }
    }
    const d = new Date(a + from * HOUR)
    return { head: DAYS[d.getUTCDay()], sub: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` }
  })
}

/** An hour on the chart: "Thu 13:00" for a trip, "23:00 · 14 h ago" for now. */
export function hourLabel(anchor: string, t: number, mode: ChartAnchor): string {
  const d = new Date(wallMs(anchor) + t * HOUR)
  const clock = `${String(d.getUTCHours()).padStart(2, '0')}:00`
  if (mode === 'day') return `${DAYS[d.getUTCDay()]} ${clock}`
  if (t === 0) return `${clock} · now`
  return `${clock} · ${t < 0 ? `${-t} h ago` : `in ${t} h`}`
}

/** "Sat, Nov 21" from "2026-11-21". */
export function dayTitle(date: string): string {
  const d = new Date(wallMs(date))
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

const SKY_WORDS: Record<Sky, string> = {
  clear: 'clear',
  partly: 'partly cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  rain: 'rain',
  snow: 'snow',
  mixed: 'rain and snow',
  thunder: 'thunderstorms',
}

const snowText = (v: number) => (v >= 0.1 ? `${v < 10 ? v.toFixed(1) : Math.round(v)}″` : null)

/**
 * One sentence of fact for Plan's card, from the summit's day: "9.8″ of
 * snow in the 72 h before, then clear on the day. W gusts to 45 mph at the
 * summit." The snow is summed from the same hours the chart draws, so the
 * two always agree. Never a judgment.
 */
export function routeSummary(day: RouteDayForecast, date: string): string {
  const before = snowText(windowTotals(chartHours(day.hourly, `${date}T00:00`)).before.snow)
  const first = before ? `${before} of snow in the 72 h before, then ${SKY_WORDS[day.sky]} on the day.` : `No snow in the 72 h before; ${SKY_WORDS[day.sky]} on the day.`
  if (day.gust_mph == null) return first
  const from = day.wind_from_deg != null ? `${compassPoint(day.wind_from_deg)} gusts` : 'Gusts'
  return `${first} ${from} to ${day.gust_mph} mph at the summit.`
}

/** The point's sentence, from the chart's hours: "7.2″ of snow in the past 72 h, 0.7″ in the next 72 h." */
export function pointSummary(hourly: Hourly, now: string): string {
  const w = windowTotals(chartHours(hourly, now))
  const past = snowText(w.before.snow)
  const next = snowText(Math.round((w.anchor.snow + w.after.snow) * 10) / 10)
  if (!past && !next) return 'No snow in the past 72 h or the next 72 h.'
  if (!past) return `No snow in the past 72 h; ${next} in the next 72 h.`
  return `${past} of snow in the past 72 h, ${next ?? 'none'} in the next 72 h.`
}
