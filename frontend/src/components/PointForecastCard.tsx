import { Fragment } from 'react'
import type { PointForecast } from '../api/types'
import { compassPoint, feet, freezingLineAfter, localHour, precip, precipWords } from '../map/pointForecast'
import Icon from './Icon'
import WeatherIcon, { AmountGlyph, SKY_LABELS, WindArrow } from './WeatherIcon'

// The forecast for a clicked point, in a popup on the Conditions map: the point
// itself up top (its elevation, the sky, the temperature now, and the wind),
// then the bands from ridge to valley around it over the next 24 and 72
// hours, with the freezing level drawn where it falls among them. All from
// Open-Meteo, adjusted to each band's elevation.

export type PointForecastState =
  | { status: 'loading'; elevationFt: number | null }
  | { status: 'error'; message: string }
  | { status: 'ready'; forecast: PointForecast }

function FreezingLine({ ft, where }: { ft: number; where?: 'above' | 'below' }) {
  return (
    <tr className="pf-freeze" aria-label={`Freezing level ${feet(ft)}`}>
      <td colSpan={5}>
        <span>
          {where === 'above' ? 'Freezing level above, ' : where === 'below' ? 'Freezing level below, ' : 'Freezing level '}
          {feet(ft)}
        </span>
      </td>
    </tr>
  )
}

/**
 * One band's snow and rain for a period, as glyphs and figures: the snow
 * amount with a flake, or the rain amount with a drop, and a lone drop
 * after the snow when some falls as rain too (the point's line has both
 * figures).
 */
function Amount({ snowIn, rainIn }: { snowIn: number; rainIn: number }) {
  const p = precip(snowIn, rainIn)
  if (p.kind === 'none') return <td className="pf-amt is-none">–</td>
  const label = precipWords(snowIn, rainIn) ?? ''
  return (
    <td className={`pf-amt is-${p.kind}`} aria-label={label} title={label}>
      {p.snow ? (
        <>
          <AmountGlyph kind="snow" />
          {p.snow}
          {p.rain && <AmountGlyph kind="rain" />}
        </>
      ) : (
        <>
          <AmountGlyph kind="rain" />
          {p.rain}
        </>
      )}
    </td>
  )
}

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
  const point = f.bands.find((b) => b.is_point) ?? f.bands[0]
  const line = freezingLineAfter(f.bands, f.freezing_level_ft)
  const next24 = precipWords(point.snow_24h_in, point.rain_24h_in)
  const w = f.wind

  return (
    <div className="pf">
      <div className="pf-head">
        <WeatherIcon sky={point.sky} size={34} />
        <div>
          <p className="pf-kind">Forecast at this point</p>
          <p className="pf-title">
            {feet(f.elevation_ft)}
            {point.temp_now_f != null && <span className="pf-now"> · {point.temp_now_f}°F now</span>}
          </p>
          <p className="pf-sub">
            {SKY_LABELS[point.sky]}
            {next24 ? `: ${next24} in the next 24 h` : ' for the next 24 h'}
          </p>
        </div>
      </div>

      {(w.now_mph != null || w.gust_max_24h_mph != null) && (
        <p className="pf-wind">
          {w.from_deg != null && <WindArrow fromDeg={w.from_deg} />}
          <span>
            Wind{w.from_deg != null && ` from ${compassPoint(w.from_deg)}`}
            {w.now_mph != null && `, ${w.now_mph} mph`}
            {w.gust_max_24h_mph != null && `, gusts to ${w.gust_max_24h_mph}`}
          </span>
        </p>
      )}

      <table className="pf-bands">
        <thead>
          <tr>
            <th scope="col">Elevation</th>
            <th scope="col">
              <span className="sr-only">Sky</span>
            </th>
            <th scope="col">Hi / Lo</th>
            <th scope="col">24 h</th>
            <th scope="col">72 h</th>
          </tr>
        </thead>
        <tbody>
          {line === -1 && f.freezing_level_ft != null && <FreezingLine ft={f.freezing_level_ft} where="above" />}
          {f.bands.map((b, i) => {
            return (
              <Fragment key={b.elevation_ft}>
                <tr className={b.is_point ? 'is-point' : ''}>
                  <th scope="row">
                    {feet(b.elevation_ft)}
                    {b.is_point && <span className="sr-only"> (this point)</span>}
                  </th>
                  <td className="pf-sky">
                    <WeatherIcon sky={b.sky} size={18} />
                  </td>
                  <td>
                    {b.high_24h_f ?? '–'}° / {b.low_24h_f ?? '–'}°
                  </td>
                  <Amount snowIn={b.snow_24h_in} rainIn={b.rain_24h_in} />
                  <Amount snowIn={b.snow_72h_in} rainIn={b.rain_72h_in} />
                </tr>
                {line === i && f.freezing_level_ft != null && (
                  <FreezingLine ft={f.freezing_level_ft} where={i === f.bands.length - 1 ? 'below' : undefined} />
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>

      <p className="pf-note">
        {f.model === 'sample' ? (
          f.attribution
        ) : (
          <>
            From {localHour(f.valid_from)}, adjusted to each elevation; storm totals can read light up high.{' '}
            <a className="source-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
              Open-Meteo
              <Icon name="external" size={11} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        )}
      </p>
    </div>
  )
}
