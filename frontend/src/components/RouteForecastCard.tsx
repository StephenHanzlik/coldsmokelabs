import { useEffect, useMemo, useState } from 'react'
import { api } from '../api/client'
import { formatDate } from '../api/format'
import { FT_PER_M, ProfilePoint, routeProfile } from '../api/routeFile'
import { ROUTE_POINT_LABEL } from '../api/routeForecast'
import type { RouteForecast, RouteForecastPoint, TripRoute } from '../api/types'
import { compassPoint, feet, precip } from '../map/pointForecast'
import Icon from './Icon'
import { useWidth } from './RouteProfile'
import WeatherIcon, { SKY_LABELS, WindArrow } from './WeatherIcon'

// The planned route's forecast on the trip's day, under Plan's overview
// card: the route's profile with the freezing level drawn across it and its
// three forecast points marked (trailhead, middle, and high point), then a
// row for each point. The points and the forecast come from the backend
// (GET /api/trips/{id}/routes/planned/forecast); the profile is drawn here
// from the route itself, as RouteProfile draws it. Until 3.0 has a planned
// route there's nothing to forecast, and the card says where it comes from.

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; forecast: RouteForecast | null }

const MI = 1609.344
const HEIGHT = 120
const PAD = { left: 40, right: 8, top: 16, bottom: 20 }

function Profile({ points, marks, freezingFt }: { points: ProfilePoint[]; marks: RouteForecastPoint[]; freezingFt: number | null }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const geo = useMemo(() => {
    if (points.length < 2) return null
    const ft = points.map((p) => p.eleM * FT_PER_M)
    const minFt = Math.min(...ft)
    const maxFt = Math.max(...ft)
    const pad = Math.max(150, (maxFt - minFt) * 0.12)
    return { ft, lo: minFt - pad, hi: maxFt + pad, totalMi: points[points.length - 1].distM / MI }
  }, [points])
  if (!geo) return null

  const innerW = Math.max(0, width - PAD.left - PAD.right)
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const x = (mi: number) => PAD.left + (geo.totalMi > 0 ? (mi / geo.totalMi) * innerW : 0)
  const y = (ftv: number) => PAD.top + (1 - (ftv - geo.lo) / (geo.hi - geo.lo)) * innerH
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.distM / MI).toFixed(1)} ${y(geo.ft[i]).toFixed(1)}`).join(' ')
  const bottom = PAD.top + innerH
  const area = `${line} L${x(geo.totalMi).toFixed(1)} ${bottom} L${PAD.left} ${bottom} Z`
  const step = [500, 1000, 2000].find((s) => (geo.hi - geo.lo) / s <= 3) ?? 2000
  const ticks: number[] = []
  for (let t = Math.ceil(geo.lo / step) * step; t <= geo.hi; t += step) ticks.push(t)
  const fl = freezingFt != null && freezingFt > geo.lo && freezingFt < geo.hi ? freezingFt : null
  // Off the chart: said in words under it instead.
  const offChart =
    freezingFt != null && fl == null ? `Freezing level ${feet(freezingFt)}, ${freezingFt >= geo.hi ? 'above' : 'below'} the whole route.` : null
  const label = `Planned route profile, ${geo.totalMi.toFixed(1)} miles${fl != null ? `, freezing level ${feet(fl)}` : ''}.`

  return (
    <div className="rf-profile" ref={ref}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={label}>
          <defs>
            <clipPath id="rf-above">
              <rect x={PAD.left} y={PAD.top} width={innerW} height={fl != null ? Math.max(0, y(fl) - PAD.top) : 0} />
            </clipPath>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + innerW} y1={y(t)} y2={y(t)} className="rp-grid" />
              <text x={PAD.left - 5} y={y(t) + 3.5} textAnchor="end" className="rf-tick">
                {t >= 1000 ? `${t / 1000}k` : t}
              </text>
            </g>
          ))}
          <text x={PAD.left} y={HEIGHT - 5} className="rf-tick">
            0 mi
          </text>
          <text x={PAD.left + innerW} y={HEIGHT - 5} textAnchor="end" className="rf-tick">
            {geo.totalMi.toFixed(1)} mi
          </text>
          <path d={area} className="rp-area" />
          {fl != null && <path d={area} className="rf-snow" clipPath="url(#rf-above)" />}
          <path d={line} className="rp-line" />
          {fl != null && (
            <g>
              <line x1={PAD.left} x2={PAD.left + innerW} y1={y(fl)} y2={y(fl)} className="rf-freeze" />
              <text x={PAD.left + innerW} y={y(fl) - 4} textAnchor="end" className="rf-freeze-label">
                Freezing level {feet(fl)}
              </text>
            </g>
          )}
          {marks.map((m) => (
            <circle key={m.role} cx={x(m.distance_m / MI)} cy={y(m.elevation_ft)} r={4.5} className={`rf-mark is-${m.role}`} />
          ))}
        </svg>
      )}
      {offChart && <p className="rf-freeze-note">{offChart}</p>}
    </div>
  )
}

function Amount({ snowIn, rainIn }: { snowIn: number; rainIn: number }) {
  const p = precip(snowIn, rainIn)
  if (p.kind === 'none') return <span className="rf-none">No snow</span>
  return (
    <span className={`rf-amt is-${p.kind}`}>
      {[p.snow && `${p.snow} snow`, p.rain && `${p.rain} rain`].filter(Boolean).join(', ')}
    </span>
  )
}

function PointRow({ point }: { point: RouteForecastPoint }) {
  const f = point.forecast
  return (
    <li className="rf-row">
      <span className="rf-key">
        <i className={`rf-dot is-${point.role}`} aria-hidden="true" />
        {ROUTE_POINT_LABEL[point.role]}
        <span className="rf-ele">{feet(point.elevation_ft)}</span>
      </span>
      {f && (
        <>
          <span className="rf-sky" title={SKY_LABELS[f.sky]}>
            <WeatherIcon sky={f.sky} size={20} />
            <span className="sr-only">{SKY_LABELS[f.sky]}</span>
          </span>
          <span className="rf-temp">
            {f.high_f ?? '–'}° / {f.low_f ?? '–'}°
          </span>
          <span className="rf-detail">
            <span>
              <Amount snowIn={f.snow_in} rainIn={f.rain_in} /> on the day,{' '}
              {precip(f.snow_before_72h_in, f.rain_before_72h_in).snow ?? 'none'} in the 72 h before
            </span>
            {f.wind_mph != null && (
              <span className="rf-wind">
                {f.wind_from_deg != null && <WindArrow fromDeg={f.wind_from_deg} size={12} />}
                Wind {f.wind_from_deg != null && `${compassPoint(f.wind_from_deg)} `}
                {f.wind_mph} mph{f.gust_mph != null && `, gusts ${f.gust_mph}`}
              </span>
            )}
          </span>
        </>
      )}
    </li>
  )
}

export default function RouteForecastCard({ tripId, route }: { tripId: string; route: TripRoute | null }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // Asked again whenever the route is replaced or its elevations come in.
  const routeKey = route ? `${route.updated_at}:${route.elevation_lookup ?? ''}` : null

  useEffect(() => {
    if (!routeKey) return
    let live = true
    setState({ status: 'loading' })
    api.getRouteForecast(tripId).then(
      (forecast) => live && setState({ status: 'loaded', forecast }),
      (e) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [tripId, routeKey, attempt])

  const profile = useMemo(() => (route ? routeProfile(route.geojson) : []), [route])
  const f = state.status === 'loaded' ? state.forecast : null

  let body
  if (!route) {
    body = <p className="rf-note">Add the planned route in 3.0 for the forecast at its trailhead, middle, and high point.</p>
  } else if (state.status === 'loading') {
    body = <p className="rf-note">Loading the forecast…</p>
  } else if (state.status === 'error') {
    body = (
      <p className="rf-note rf-error" role="alert">
        The forecast couldn’t be loaded. {state.message}{' '}
        <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </p>
    )
  } else if (!f) {
    body = <p className="rf-note">Add the planned route in 3.0 for the forecast at its trailhead, middle, and high point.</p>
  } else if (f.status === 'no_elevations') {
    body = <p className="rf-note">The route has no elevations yet, so its forecast points can’t be placed.</p>
  } else {
    body = (
      <>
        <Profile points={profile} marks={f.points} freezingFt={f.status === 'ready' ? f.freezing_level_ft : null} />
        {f.status === 'ready' ? (
          <ul className="rf-rows">
            {f.points.map((p) => (
              <PointRow key={p.role} point={p} />
            ))}
          </ul>
        ) : (
          <p className="rf-note">
            {f.status === 'too_far'
              ? `The forecast reaches 16 days out. It’s here from ${formatDate(f.available_from ?? null)}.`
              : 'The trip day has passed.'}
          </p>
        )}
        {f.status === 'ready' && (
          <p className="rf-foot">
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
        )}
      </>
    )
  }

  const date = f && f.date ? formatDate(f.date) : null
  return (
    <section className="route-forecast" aria-labelledby={`rf-${tripId}`}>
      <div className="rf-head">
        <h2 className="rf-title" id={`rf-${tripId}`}>
          Route forecast
        </h2>
        {date && <span className="rf-date">{date}</span>}
      </div>
      {body}
    </section>
  )
}
