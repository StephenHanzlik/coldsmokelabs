import type { ForecastPeriod, PointForecast } from '../api/types'
import { compassPoint, feet, precip, precipWords } from '../map/pointForecast'
import Icon from './Icon'
import WeatherIcon, { AmountGlyph, SKY_LABELS, WindArrow } from './WeatherIcon'

// The forecast for a clicked point, in a popup on the Conditions map, at the
// ground's elevation there: the point up top (its elevation, the temperature
// now, and the next 24 hours' weather in words), then a column for each 24 hours from 48 hours ago to
// 72 ahead, each with its weather icon, snow, rain, high and low, wind, and
// freezing level. All from Open-Meteo, adjusted to the point's elevation.

export type PointForecastState =
  | { status: 'loading'; elevationFt: number | null }
  | { status: 'error'; message: string }
  | { status: 'ready'; forecast: PointForecast }

/** A period's snow or rain with its glyph, or a dash for none (traces included). */
function Amount({ kind, inches, split }: { kind: 'snow' | 'rain'; inches: number; split: boolean }) {
  const p = precip(kind === 'snow' ? inches : 0, kind === 'rain' ? inches : 0)
  const text = kind === 'snow' ? p.snow : p.rain
  const at = split ? 'is-split ' : ''
  if (!text) return <td className={`${at}is-none`}>–</td>
  return (
    <td className={`${at}is-${kind}`}>
      <AmountGlyph kind={kind} />
      {text}
    </td>
  )
}

const deg = (v: number | null) => (v == null ? '–' : `${v}°`)

/** "48–24 h" for -48 to -24, "0–24 h" for 0 to 24. */
const spanLabel = (p: ForecastPeriod) => `${Math.abs(p.from_hour)}–${Math.abs(p.to_hour)} h`

/** A freezing level as thousands of feet, "9.4k", to fit the column. */
const kft = (v: number | null) => (v == null ? '–' : `${(v / 1000).toFixed(1)}k`)

export default function PointForecastCard({ state }: { state: PointForecastState }) {
  if (state.status === 'loading') {
    return (
      <div className="pf" aria-busy="true">
        <p className="pf-kind">Forecast at this point</p>
        <p className="pf-title">{state.elevationFt != null ? feet(state.elevationFt) : 'Reading the elevation…'}</p>
        <p className="pf-note">Loading the forecast…</p>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="pf">
        <p className="pf-kind">Forecast at this point</p>
        <p className="pf-error" role="alert">
          {state.message}
        </p>
      </div>
    )
  }

  const f = state.forecast
  const periods = f.periods
  const pastCount = periods.filter((p) => p.to_hour <= 0).length
  // The first column of the next periods gets a rule on its left, where now falls.
  const cls = (p: ForecastPeriod, extra = '') => `${p.from_hour === 0 ? 'is-split ' : ''}${extra}`.trim() || undefined
  // The next 24 hours, for the line up top.
  const next24 = periods.find((p) => p.from_hour === 0)
  const next24Words = next24 && precipWords(next24.snow_in, next24.rain_in)

  return (
    <div className="pf">
      <div className="pf-head">
        {next24 && <WeatherIcon sky={next24.sky} size={34} />}
        <div>
          <p className="pf-kind">Forecast at this point</p>
          <p className="pf-title">
            {feet(f.elevation_ft)}
            {f.temp_now_f != null && <span className="pf-now"> · {f.temp_now_f}°F now</span>}
          </p>
          {next24 && (
            <p className="pf-sub">
              {SKY_LABELS[next24.sky]}
              {next24Words ? `: ${next24Words} in the next 24 h` : ' for the next 24 h'}
            </p>
          )}
        </div>
      </div>

      <table className="pf-periods">
        <thead>
          <tr className="pf-groups">
            <td />
            {pastCount > 0 && (
              <th scope="colgroup" colSpan={pastCount}>
                Past
              </th>
            )}
            {periods.length > pastCount && (
              <th scope="colgroup" colSpan={periods.length - pastCount} className="is-split">
                Next
              </th>
            )}
          </tr>
          <tr>
            <td />
            {periods.map((p) => (
              <th key={p.from_hour} scope="col" className={cls(p)}>
                {spanLabel(p)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="pf-skies">
            <th scope="row">
              <span className="sr-only">Weather</span>
            </th>
            {periods.map((p) => (
              <td key={p.from_hour} className={cls(p)}>
                <WeatherIcon sky={p.sky} size={22} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Snow</th>
            {periods.map((p) => (
              <Amount key={p.from_hour} kind="snow" inches={p.snow_in} split={p.from_hour === 0} />
            ))}
          </tr>
          <tr>
            <th scope="row">Rain</th>
            {periods.map((p) => (
              <Amount key={p.from_hour} kind="rain" inches={p.rain_in} split={p.from_hour === 0} />
            ))}
          </tr>
          <tr>
            <th scope="row">High</th>
            {periods.map((p) => (
              <td key={p.from_hour} className={cls(p)}>
                {deg(p.high_f)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Low</th>
            {periods.map((p) => (
              <td key={p.from_hour} className={cls(p)}>
                {deg(p.low_f)}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Gusts</th>
            {periods.map((p) => (
              <td
                key={p.from_hour}
                className={cls(p, 'pf-wind-cell')}
                title={p.wind_from_deg != null ? `From ${compassPoint(p.wind_from_deg)}` : undefined}
              >
                {p.wind_from_deg != null && <WindArrow fromDeg={p.wind_from_deg} size={11} />}
                {p.gust_max_mph ?? '–'}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Freezing</th>
            {periods.map((p) => (
              <td key={p.from_hour} className={cls(p)}>
                {kft(p.freezing_level_ft)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      {f.model !== 'sample' && (
        <p className="pf-note pf-source">
          <a className="source-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Open-Meteo
            <Icon name="external" size={11} />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}
    </div>
  )
}
