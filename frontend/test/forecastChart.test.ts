import { describe, expect, it } from 'vitest'
import type { Hourly, RouteDayForecast } from '../src/api/types'
import { chartHours, columnHeads, dayTitle, hourLabel, pointSummary, routeSummary, windowTotals } from '../src/map/forecastChart'
import { samplePointForecast } from '../src/api/sampleConditions'

// The forecast chart both forecast cards share: hours counted from an
// anchor on the spot's own clock, the windows either side of it, and the
// card's sentence of fact.

/** Hours from 2026-11-18T00:00 to 2026-11-23T23:00, local: 0.5″ of snow an hour on the 19th, 0.01″ of rain on the 23rd. */
function series(): Hourly {
  const h: Hourly = { time: [], snow_in: [], rain_in: [], temp_f: [], wind_mph: [], gust_mph: [], wind_from_deg: [] }
  for (let i = 0; i < 6 * 24; i++) {
    const d = new Date(Date.UTC(2026, 10, 18) + i * 3_600_000)
    const day = d.getUTCDate()
    h.time.push(d.toISOString().slice(0, 16))
    h.snow_in.push(day === 19 ? 0.5 : 0)
    h.rain_in.push(day === 23 ? 0.01 : 0)
    h.temp_f.push(20 + d.getUTCHours())
    h.wind_mph.push(10)
    h.gust_mph.push(day === 21 ? 40 : 20)
    h.wind_from_deg.push(270)
  }
  return h
}

describe('forecast chart', () => {
  it('counts hours from the trip day, keeping 72 either side', () => {
    const hours = chartHours(series(), '2026-11-21T00:00')
    expect([hours[0].t, hours[hours.length - 1].t, hours.length]).toEqual([-72, 71, 144])
    const totals = windowTotals(hours)
    expect(totals.before).toEqual({ snow: 12, rain: 0, hours: 72 })
    expect(totals.anchor).toEqual({ snow: 0, rain: 0, hours: 24 })
    expect(totals.after).toEqual({ snow: 0, rain: 0.24, hours: 48 })
  })

  it('stops where the forecast does', () => {
    const totals = windowTotals(chartHours(series(), '2026-11-22T00:00'))
    expect(totals.after.hours).toBe(24)
    expect(totals.before.hours).toBe(72)
  })

  it('names the columns by day for a trip, by hours for now', () => {
    expect(columnHeads('2026-11-21T00:00', 'day').map((c) => `${c.head} ${c.sub}`)).toEqual([
      'Wed Nov 18', 'Thu Nov 19', 'Fri Nov 20', 'Sat Nov 21', 'Sun Nov 22', 'Mon Nov 23',
    ])
    expect(columnHeads('2026-11-18T14:00', 'now').map((c) => `${c.head} ${c.sub}`)).toEqual([
      '72–48 h ago', '48–24 h ago', '24–0 h ago', '0–24 h ahead', '24–48 h ahead', '48–72 h ahead',
    ])
    expect(hourLabel('2026-11-21T00:00', -35, 'day')).toBe('Thu 13:00')
    expect(hourLabel('2026-11-18T14:00', -15, 'now')).toBe('23:00 · 15 h ago')
    expect(dayTitle('2026-11-21')).toBe('Sat, Nov 21')
  })

  it('says what fell and what blows, from the hours the chart draws, without a judgment', () => {
    const day = { sky: 'clear', gust_mph: 45, wind_from_deg: 270, hourly: series() } as RouteDayForecast
    expect(routeSummary(day, '2026-11-21')).toBe('12″ of snow in the 72 h before, then clear on the day. W gusts to 45 mph at the summit.')
    expect(routeSummary({ ...day, gust_mph: null }, '2026-11-23')).toBe('No snow in the 72 h before; clear on the day.')
    expect(pointSummary(series(), '2026-11-19T12:00')).toBe('6.0″ of snow in the past 72 h, 6.0″ in the next 72 h.')
    expect(pointSummary(series(), '2026-11-18T00:00')).toBe('No snow in the past 72 h; 12″ in the next 72 h.')
    expect(pointSummary(series(), '2026-11-22T00:00')).toBe('12″ of snow in the past 72 h, none in the next 72 h.')
    expect(pointSummary(series(), '2026-11-23T00:00')).toBe('No snow in the past 72 h or the next 72 h.')
  })

  it('mocks the point with 144 hours split at now', () => {
    const f = samplePointForecast(39.8, -105.78, 2810)
    expect(f.hourly.time).toHaveLength(144)
    expect(f.hourly.time[72]).toBe(f.valid_from)
    expect(f.periods.map((p) => p.from_hour)).toEqual([-72, -48, -24, 0, 24, 48])
    expect(f.temp_now_f).toBe(f.hourly.temp_f[72])
  })
})
