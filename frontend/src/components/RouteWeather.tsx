import { useEffect, useMemo, useState } from 'react'
import { api } from '../api/client'
import { formatDate } from '../api/format'
import { routeProfile } from '../api/routeFile'
import { ROUTE_POINT_LABEL } from '../api/routeForecast'
import type { RouteDayForecast, RouteForecast, RouteForecastPoint, RouteForecastRole, TripRoute } from '../api/types'
import { compassPoint, feet, precip } from '../map/pointForecast'
import Icon from './Icon'
import { RouteStats } from './RouteMapField'
import RouteProfile, { ProfileMark } from './RouteProfile'
import WeatherIcon, { AmountGlyph, SKY_LABELS, WindArrow } from './WeatherIcon'

// The planned route under Plan's Route and terrain section's map: its distance, climb, and high
// point, its profile, and the weather on the trip's day in bands from the
// top down: the summit, the freezing level, and the trailhead. The bands and
// their weather come from the backend (GET
// /api/trips/{id}/routes/planned/forecast); the profile is drawn from the
// route itself, with the freezing level across it and each band marked where
// the route reaches it.

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; forecast: RouteForecast | null }

const MARK_CLASS: Record<RouteForecastRole, string> = {
  trailhead: 'is-trailhead',
  freezing_level: 'is-freezing',
  high_point: 'is-summit',
}

function Amount({ snowIn, rainIn }: { snowIn: number; rainIn: number }) {
  const p = precip(snowIn, rainIn)
  if (p.kind === 'none') return <span className="rw-none">None</span>
  const label = [p.snow && `${p.snow} snow`, p.rain && `${p.rain} rain`].filter(Boolean).join(', ')
  return (
    <span className={`rw-amt is-${p.kind}`} title={label}>
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">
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
      </span>
    </span>
  )
}

function Wind({ f }: { f: RouteDayForecast }) {
  if (f.wind_mph == null) return <span className="rw-none">–</span>
  return (
    <span className="rw-wind">
      {f.wind_from_deg != null && <WindArrow fromDeg={f.wind_from_deg} size={12} />}
      {f.wind_from_deg != null && `${compassPoint(f.wind_from_deg)} `}
      {f.wind_mph}
      {f.gust_mph != null && `–${f.gust_mph}`} mph
    </span>
  )
}

/** Why a band has no weather: a freezing level off the route, or its request failed. */
function bandNote(p: RouteForecastPoint, summitFt: number): string {
  if (p.role === 'freezing_level' && p.distance_m == null) {
    return p.elevation_ft > summitFt ? 'Above the whole route' : 'Below the whole route'
  }
  return 'The forecast here couldn’t be loaded.'
}

function BandTable({ points }: { points: RouteForecastPoint[] }) {
  const rows = [...points].sort((a, b) => b.elevation_ft - a.elevation_ft)
  const summitFt = points.find((p) => p.role === 'high_point')?.elevation_ft ?? 0
  return (
    <table className="rw-table">
      <thead>
        <tr>
          <th scope="col">Band</th>
          <th scope="col">
            <span className="sr-only">Sky</span>
          </th>
          <th scope="col">Hi / Lo</th>
          <th scope="col">On the day</th>
          <th scope="col">72 h before</th>
          <th scope="col">Wind</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const f = p.forecast
          return (
            <tr key={p.role} className={MARK_CLASS[p.role]}>
              <th scope="row">
                <span className="rw-row-key">
                  <i className={`rw-dot ${MARK_CLASS[p.role]}`} aria-hidden="true" />
                  <span>
                    {ROUTE_POINT_LABEL[p.role]}
                    <small>{feet(p.elevation_ft)}</small>
                  </span>
                </span>
              </th>
              {f ? (
                <>
                  <td className="rw-sky" title={SKY_LABELS[f.sky]}>
                    <WeatherIcon sky={f.sky} size={18} />
                    <span className="sr-only">{SKY_LABELS[f.sky]}</span>
                  </td>
                  <td className="rw-temp">
                    {f.high_f ?? '–'}° / {f.low_f ?? '–'}°
                  </td>
                  <td>
                    <Amount snowIn={f.snow_in} rainIn={f.rain_in} />
                  </td>
                  <td className="rw-before">
                    <Amount snowIn={f.snow_before_72h_in} rainIn={f.rain_before_72h_in} />
                  </td>
                  <td>
                    <Wind f={f} />
                  </td>
                </>
              ) : (
                <td colSpan={5} className="rw-row-note">
                  {bandNote(p, summitFt)}
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// day is the trip's date: the backend forecasts that day, so a new date asks again.
export default function RouteWeather({ tripId, day, route }: { tripId: string; day: string | null; route: TripRoute }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // Asked again whenever the route is replaced or its elevations come in.
  const routeKey = `${route.updated_at}:${route.elevation_lookup ?? ''}`

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    api.getRouteForecast(tripId).then(
      (forecast) => live && setState({ status: 'loaded', forecast }),
      (e) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [tripId, day, routeKey, attempt])

  const profile = useMemo(() => routeProfile(route.geojson), [route])
  const f = state.status === 'loaded' ? state.forecast : null
  const ready = f?.status === 'ready'
  const marks: ProfileMark[] = (f?.points ?? [])
    .filter((p) => p.distance_m != null)
    .map((p) => ({ key: p.role, distM: p.distance_m!, ft: p.elevation_ft, className: MARK_CLASS[p.role] }))

  let body
  if (state.status === 'loading') {
    body = <p className="rw-note">Loading the forecast…</p>
  } else if (state.status === 'error') {
    body = (
      <p className="rw-note rw-error" role="alert">
        The forecast couldn’t be loaded. {state.message}{' '}
        <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </p>
    )
  } else if (!f || f.status === 'no_elevations') {
    body = <p className="rw-note">The route has no elevations yet, so its forecast can’t be placed.</p>
  } else if (f.status === 'too_far') {
    body = <p className="rw-note">The forecast reaches 16 days out. It’s here from {formatDate(f.available_from ?? null)}.</p>
  } else if (f.status === 'past') {
    body = <p className="rw-note">The trip day has passed.</p>
  } else {
    body = (
      <>
        <BandTable points={f.points} />
        <p className="rw-foot">
          {f.model === 'sample' ? (
            f.attribution
          ) : (
            <>
              Adjusted to each elevation; storm totals can read light up high.{' '}
              <a className="source-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
                Open-Meteo
                <Icon name="external" size={11} />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </>
          )}
        </p>
      </>
    )
  }

  return (
    <div className="route-weather">
      <RouteStats geojson={route.geojson} />
      <RouteProfile points={profile} freezingFt={ready ? f.freezing_level_ft : null} marks={marks} />
      <section className="rw-section" aria-labelledby={`rw-${tripId}`}>
        <div className="rw-head">
          <h3 className="rw-title" id={`rw-${tripId}`}>
            Weather on the route
          </h3>
          {f?.date && <span className="rw-date">{formatDate(f.date)} · touring hours</span>}
        </div>
        {body}
      </section>
    </div>
  )
}
