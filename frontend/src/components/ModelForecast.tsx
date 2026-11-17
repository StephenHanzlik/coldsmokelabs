import type { PointForecast } from '../api/types'
import { compassPoint } from '../map/conditionLayers'
import Icon from './Icon'

// Open-Meteo's week at a clicked point, under the NWS forecast on the
// Weather page: a day per row, with the elevation the model was downscaled
// to, since that's what makes it a mountain forecast.

function dayName(date: string, i: number): string {
  if (i === 0) return 'Today'
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' })
}

const deg = (v: number | null) => (v != null ? `${Math.round(v)}°` : '–')
const inches = (v: number | null) => (v == null ? '–' : v < 0.05 ? '0' : `${v.toFixed(1)}″`)

export default function ModelForecast({
  forecast,
  error,
  clickedElevationFt,
}: {
  forecast: PointForecast | null
  error: string | null
  /** USGS's elevation at the clicked point, when NWS's lookup has it. */
  clickedElevationFt: number | null
}) {
  if (error) {
    return (
      <div className="model-forecast">
        <h4>Mountain forecast</h4>
        <p className="callout callout-error">{error}</p>
      </div>
    )
  }
  if (!forecast) return <p className="muted">Fetching the Open-Meteo forecast…</p>

  const ele = forecast.elevation_ft
  const off = ele != null && clickedElevationFt != null && Math.abs(ele - clickedElevationFt) > 300
  const total = forecast.daily.reduce((sum, d) => sum + (d.snow_in ?? 0), 0)

  return (
    <div className="model-forecast">
      <h4>Mountain forecast</h4>
      <p className="help">
        Open-Meteo’s model blend
        {ele != null && <>, downscaled to {Math.round(ele).toLocaleString('en-US')} ft</>}
        {off && clickedElevationFt != null && (
          <> (USGS puts this point at {Math.round(clickedElevationFt).toLocaleString('en-US')} ft)</>
        )}
        . {total >= 0.05 ? `${total.toFixed(1)}″ of snow over the week.` : 'No snow in the week ahead.'}
      </p>
      <table className="model-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Snow</th>
            <th scope="col">High</th>
            <th scope="col">Low</th>
            <th scope="col">Gust</th>
            <th scope="col">Wind from</th>
          </tr>
        </thead>
        <tbody>
          {forecast.daily.map((d, i) => (
            <tr key={d.date}>
              <th scope="row">{dayName(d.date, i)}</th>
              <td className={d.snow_in != null && d.snow_in >= 0.05 ? 'is-snow' : ''}>{inches(d.snow_in)}</td>
              <td>{deg(d.high_f)}</td>
              <td>{deg(d.low_f)}</td>
              <td>{d.gust_max_mph != null ? `${Math.round(d.gust_max_mph)} mph` : '–'}</td>
              <td>{d.wind_dir_deg != null ? compassPoint(d.wind_dir_deg) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="help">
        {forecast.model === 'sample' ? (
          forecast.attribution
        ) : (
          <a className="source-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
            Weather data by Open-Meteo.com
            <Icon name="external" size={11} />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </p>
    </div>
  )
}
