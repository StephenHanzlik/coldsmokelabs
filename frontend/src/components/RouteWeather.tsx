import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../api/format'
import { routeProfile } from '../api/routeFile'
import { ROUTE_POINT_LABEL } from '../api/routeForecast'
import type { RouteForecast, RouteForecastPoint, RouteForecastRole, RouteGeoJSON } from '../api/types'
import { dayTitle, routeSummary } from '../map/forecastChart'
import { feet } from '../map/pointForecast'
import { BandDot, ForecastFoot, ForecastHead } from './ForecastCard'
import ForecastChart from './ForecastChart'
import { RouteStats } from './RouteMapField'
import RouteProfile, { ProfileMark } from './RouteProfile'

// A route under the Route planner's map, in two columns: the route (its
// distance, climb, and high point unless the page shows them itself, its
// profile, and whatever the page adds under it) and the weather around a day
// at three points on it: the summit, mid-route, and the trailhead. `load` fetches the points and their
// weather: a trip's planned route around the trip day
// (GET /api/trips/{id}/routes/planned/forecast), or the planner's own route
// around the day picked in `dayControl` (GET /api/conditions/route-forecast).
// The profile is drawn from the route itself, with the freezing level across
// it and each point marked. The chart (ForecastChart, shared with the
// Conditions map's point popup) runs from 72 hours before the day to 72
// after, at the point picked in the chips.

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; forecast: RouteForecast | null }

const BAND: Record<RouteForecastRole, 'top' | 'mid' | 'low'> = { high_point: 'top', mid_route: 'mid', trailhead: 'low' }
const MARK_CLASS: Record<RouteForecastRole, string> = { high_point: 'is-summit', mid_route: 'is-mid', trailhead: 'is-trailhead' }

/** "9.4k", for the chips. */
const kft = (ft: number) => `${(ft / 1000).toFixed(1)}k`

function Chips({ points, value, onChange }: { points: RouteForecastPoint[]; value: RouteForecastRole; onChange: (r: RouteForecastRole) => void }) {
  return (
    <div className="fc-chips" role="group" aria-label="Elevation">
      {points.map((p) => (
        <button key={p.role} type="button" className="fc-chip" aria-pressed={p.role === value} onClick={() => onChange(p.role)}>
          <BandDot band={BAND[p.role]} />
          {ROUTE_POINT_LABEL[p.role]}
          <span className="fc-chip-mono">{kft(p.elevation_ft)}</span>
        </button>
      ))}
    </div>
  )
}

export default function RouteWeather({
  route,
  load,
  loadKey,
  dayControl,
  showStats = true,
  pastNote = 'The trip day has passed.',
  noElevationsNote = 'The route has no elevations yet, so its forecast can’t be placed.',
  children,
}: {
  route: RouteGeoJSON
  /** Fetches the forecast: asked again whenever loadKey changes (a new route, its elevations, or a new day). */
  load: () => Promise<RouteForecast | null>
  loadKey: string
  /** Above the forecast: the planner's day. */
  dayControl?: ReactNode
  /** The distance, climb, and high point, when the page doesn't show them elsewhere. */
  showStats?: boolean
  pastNote?: string
  noElevationsNote?: string
  /** Under the profile, in the route's column. */
  children?: ReactNode
}) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [role, setRole] = useState<RouteForecastRole>('mid_route')
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    loadRef.current().then(
      (forecast) => live && setState({ status: 'loaded', forecast }),
      (e) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [loadKey, attempt])

  const profile = useMemo(() => routeProfile(route), [route])
  const f = state.status === 'loaded' ? state.forecast : null
  const ready = f?.status === 'ready'
  // Highest first, as the chips and the chart's elevations read.
  const points = useMemo(() => [...(f?.points ?? [])].sort((a, b) => b.elevation_ft - a.elevation_ft), [f])
  const marks: ProfileMark[] = points
    .filter((p) => p.distance_m != null)
    .map((p) => ({
      key: p.role,
      distM: p.distance_m!,
      ft: p.elevation_ft,
      className: `${MARK_CLASS[p.role]}${ready && p.role === role ? ' is-picked' : ''}`,
    }))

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
    body = <p className="rw-note">{noElevationsNote}</p>
  } else if (f.status === 'too_far') {
    body = <p className="rw-note">The forecast reaches 16 days out. It’s here from {formatDate(f.available_from ?? null)}.</p>
  } else if (f.status === 'past') {
    body = <p className="rw-note">{pastNote}</p>
  }

  const summit = points.find((p) => p.role === 'high_point')
  const picked = points.find((p) => p.role === role)
  const low = points[points.length - 1]

  return (
    <div className="route-weather">
      <div className="rw-route">
        {showStats && <RouteStats geojson={route} />}
        <RouteProfile points={profile} freezingFt={ready ? f.freezing_level_ft : null} marks={marks} />
        {children}
      </div>
      <div className="rw-weather">
      {dayControl}
      <section className="fc rw-forecast" aria-label="Weather on the route">
        {ready && f.date && summit?.forecast && picked?.forecast ? (
          <>
            <ForecastHead
              sky={summit.forecast.sky}
              kind="Weather on the route"
              title={dayTitle(f.date)}
              soft={` · ${low.elevation_ft.toLocaleString('en-US')}–${feet(summit.elevation_ft)}`}
              sub={routeSummary(summit.forecast, f.date)}
            />
            <Chips points={points} value={role} onChange={setRole} />
            <ForecastChart
              hourly={picked.forecast.hourly}
              anchor={`${f.date}T00:00`}
              mode="day"
              anchorLabel="Trip day"
              label={`${ROUTE_POINT_LABEL[role]}, ${feet(picked.elevation_ft)}.`}
            />
            <ForecastFoot model={f.model} attribution={f.attribution} />
          </>
        ) : (
          <>
            <p className="fc-kind">Weather on the route</p>
            {body}
          </>
        )}
      </section>
      </div>
    </div>
  )
}
