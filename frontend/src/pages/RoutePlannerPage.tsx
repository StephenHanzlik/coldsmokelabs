import { ChangeEvent, ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { api, isNotFound } from '../api/client'
import { DRAWN_ROUTE_NAME, drawnPoints, drawnRouteGeoJSON } from '../api/drawnRoute'
import { formatTripDay } from '../api/format'
import type { PlanningForm } from '../api/planForm'
import { loadPlanDraft, syncPlanDraft } from '../api/planStore'
import { formatRoute, navigate } from '../api/route'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile } from '../api/routeFile'
import { placeRoutePoints } from '../api/routeForecast'
import { PlannerDraft, emptyPlannerDraft, hasPlannerWork, loadPlannerDraft, localDay, savePlannerDraft } from '../api/routePlanner'
import type { MapArea, MapPoint, RouteGeoJSON, Trip, TripRoute } from '../api/types'
import AreaList from '../components/AreaList'
import CheckInList from '../components/CheckInList'
import { Field } from '../components/Form'
import { RouteStats, useRouteGpxUrl } from '../components/RouteMapField'
import RouteWeather from '../components/RouteWeather'
import { DEFAULT_CENTER } from '../map/PickMap'
import TopoMap, { FIT, TopoView } from '../map/TopoMap'
import { withTerrainElevations } from '../map/terrainElevation'
import { useCheckInPins } from '../map/useCheckInPins'
import { DrawMode, areaAcres, areaCode, formatAcres, useDrawAreas } from '../map/useDrawAreas'
import { LinePoint, useDrawLine } from '../map/useDrawLine'
import { useHome } from '../map/useHome'
import { boundsOf, routeParts, useRouteLayers } from '../map/useRouteLayers'
import { TURNAROUND_CODE, TurnaroundPin, useTurnaroundPin } from '../map/useTurnaroundPin'

// The Route planner: one large map, as on the Conditions page, for working
// out a trip before there is one. The page scrolls past the map to the
// route's details, so the map zooms with Ctrl or ⌘ and scroll, as Plan's
// does (and with plain scroll in full screen). A tool bar over the map says what a click
// does: draw the route (one line; a new one replaces it), outline slopes to
// avoid, place check-ins, or place the turnaround. The map has Slope angle,
// 3D, and Satellite. Under it, at full width, the route's figures and the
// actions, then its profile and the lists of what's on the map beside the
// forecast card for a day, at the summit, mid-route, and trailhead. Start a
// trip carries it all into New trip: the route as the trip's planned route,
// and the rest into its plan. Download GPX takes the route to a phone or to
// an existing trip's Plan. It's all kept in this browser only
// (api/routePlanner.ts) until then.
//
// #/route-planner/<tripId> (Plan's Conditions section's link) shows a trip's
// planned route and what its plan put on the map, with the trip day's
// forecast, read-only: a trip's route changes only in Plan.

/** How close the planner opens on the profile's city: closer than Conditions, since a route is drawn here. */
const HOME_ZOOM = 11

/** Fitting a route: clear of the chips, and of the slope key that shows under them. */
const PLANNER_FIT = { ...FIT, padding: { ...FIT.padding, top: 84 } }

type Tool = 'route' | 'areas' | 'check-in' | 'turnaround'

const TOOLS: { id: Tool; label: string }[] = [
  { id: 'route', label: 'Route' },
  { id: 'areas', label: 'Slopes to avoid' },
  { id: 'check-in', label: 'Check-in' },
  { id: 'turnaround', label: 'Turnaround' },
]

/** Every position of a route's lines and waypoints, for fitting the map to it. */
function routeBounds(geojson: RouteGeoJSON | null) {
  if (!geojson) return null
  const { lines, waypoints } = routeParts(geojson)
  return boundsOf([...lines.flatMap((l) => l.geometry.coordinates), ...waypoints.map((w) => w.geometry.coordinates)])
}

/** Everything the planner has put on the map, for opening on it. */
function draftBounds(d: PlannerDraft) {
  const route = routeBounds(d.geojson) as [[number, number], [number, number]] | null
  return boundsOf([
    ...(route ?? []),
    ...d.areas.flatMap((a) => a.rings[0] ?? []),
    ...(d.turnaround ? [d.turnaround.at] : []),
    ...d.check_ins.map((p) => p.at),
  ])
}

const turnaroundTitle = (title: string, time: string) => [title.trim(), time].filter(Boolean).join(' · ')

export default function RoutePlannerPage({ tripId }: { tripId?: string }) {
  return tripId ? <TripRouteView tripId={tripId} /> : <Planner />
}

function Planner() {
  const ids = useId()
  const [draft, setDraftState] = useState<PlannerDraft>(() => loadPlannerDraft())
  const [tool, setTool] = useState<Tool>('route')
  // Drawing a new route over the one there is; it replaces the old once it's finished.
  const [redrawing, setRedrawing] = useState(false)
  const [reshapingAreas, setReshapingAreas] = useState(false)
  const [elevating, setElevating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const file = useRef<HTMLInputElement>(null)
  // Only the newest line's elevations are kept.
  const commits = useRef(0)

  // Every change is kept in this browser at once.
  function change(patch: Partial<PlannerDraft>) {
    setDraftState((cur) => savePlannerDraft({ ...cur, ...patch }))
  }

  // A drawn route can be reshaped; a file's route is shown as it came.
  const savedLine = useMemo(() => drawnPoints(draft.geojson), [draft.geojson])
  const [line, setLine] = useState<LinePoint[] | null>(savedLine)
  const hasRoute = !!draft.geojson
  const lineMode: DrawMode = tool !== 'route' ? 'off' : !hasRoute || redrawing ? 'draw' : savedLine ? 'edit' : 'off'
  const areaMode: DrawMode = tool !== 'areas' ? 'off' : reshapingAreas ? 'edit' : 'draw'

  // With nothing on it yet, the map opens on the profile's city, as Conditions does.
  const { home, waited } = useHome(hasPlannerWork(draft))
  const [opening] = useState<TopoView | null>(() => {
    const b = draftBounds(draft)
    return b ? { bounds: b } : null
  })
  const view: TopoView =
    opening ?? (home ? { center: [home.longitude, home.latitude], zoom: HOME_ZOOM } : { center: DEFAULT_CENTER, zoom: HOME_ZOOM })

  // The map follows the line as it's drawn or dragged, then the saved route
  // once its elevations are in.
  const shown = useMemo(() => {
    if (line && JSON.stringify(line) !== JSON.stringify(savedLine)) return drawnRouteGeoJSON(line)
    return draft.geojson
  }, [line, savedLine, draft.geojson])
  useRouteLayers(map, shown)
  // The forecast depends only on the three points placed on the route, and the day.
  const forecastKey = useMemo(() => JSON.stringify(draft.geojson && placeRoutePoints(draft.geojson)), [draft.geojson])

  // A line finished, or a reshape let go: elevations from the terrain tiles, then keep it.
  function commit(points: LinePoint[] | null) {
    if (!points || points.length < 2) return
    const n = ++commits.current
    setElevating(true)
    setError(null)
    withTerrainElevations(drawnRouteGeoJSON(points)).then((geojson) => {
      if (n !== commits.current) return
      change({ geojson, file_name: DRAWN_ROUTE_NAME })
      setElevating(false)
    })
  }
  const drawing = useDrawLine(map, lineMode, line, setLine, commit, () => setRedrawing(false))

  useDrawAreas(map, areaMode, draft.areas, (areas) => change({ areas }), () => {
    setReshapingAreas(false)
    setTool('route')
  })

  const turnaround: TurnaroundPin | null = draft.turnaround
    ? { at: draft.turnaround.at, title: turnaroundTitle(draft.turnaround.title, draft.turnaround.time) }
    : null
  useTurnaroundPin(map, turnaround, tool === 'turnaround', (at) => {
    change({ turnaround: { title: '', time: '', ...draft.turnaround, at } })
    setTool('route')
  })

  useCheckInPins(
    map,
    draft.check_ins,
    tool === 'check-in',
    (at) => {
      change({ check_ins: [...draft.check_ins, { id: crypto.randomUUID(), title: '', at }] })
      setTool('route')
    },
    (id, at) => change({ check_ins: draft.check_ins.map((p) => (p.id === id ? { ...p, at } : p)) }),
  )

  function pick(next: Tool) {
    setTool(next)
    setRedrawing(false)
    setReshapingAreas(false)
  }

  async function addFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError(null)
    let geojson: RouteGeoJSON
    try {
      geojson = parseRouteFile(f.name, await f.text())
    } catch (err) {
      setError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read. Choose a GPX, KML, or GeoJSON file.')
      return
    }
    const n = ++commits.current
    setRedrawing(false)
    setTool('route')
    setLine(null)
    setElevating(true)
    geojson = await withTerrainElevations(geojson)
    if (n !== commits.current) return
    change({ geojson, file_name: f.name })
    setElevating(false)
    const b = routeBounds(geojson)
    if (map && b) map.fitBounds(b, { ...PLANNER_FIT, duration: 600 })
  }

  function deleteRoute() {
    commits.current++
    setLine(null)
    setElevating(false)
    setRedrawing(false)
    change({ geojson: null, file_name: '' })
  }

  function clearAll() {
    commits.current++
    setLine(null)
    setElevating(false)
    setRedrawing(false)
    setReshapingAreas(false)
    setTool('route')
    setError(null)
    setDraftState(savePlannerDraft({ ...emptyPlannerDraft(), day: draft.day }))
  }

  const gpx = useRouteGpxUrl(draft.geojson, draft.file_name === DRAWN_ROUTE_NAME ? 'Planned route' : draft.file_name)
  const gpxName = draft.file_name === DRAWN_ROUTE_NAME ? 'planned-route.gpx' : draft.file_name.replace(/\.[a-z]+$/i, '') + '.gpx'

  // What a click does now, and the tool's own actions.
  let hint: string
  let links: ReactNode = null
  const link = (label: string, onClick: () => void, disabled = false) => (
    <button key={label} type="button" className="link-btn" onClick={onClick} disabled={disabled}>
      {label}
    </button>
  )
  if (tool === 'route' && lineMode === 'draw') {
    hint = hasRoute
      ? 'Draw the new route: it replaces the old one once you finish. Double-click, or press Enter, to finish.'
      : 'Click the map to add points along your route. Double-click, or press Enter, to finish.'
    links = [
      link('Undo point', drawing.undo, !drawing.canUndo),
      hasRoute ? link('Cancel', () => setRedrawing(false)) : link('Add a file instead', () => file.current?.click()),
    ]
  } else if (tool === 'route') {
    hint = savedLine
      ? 'Drag a point, or the dot between two points (which adds one). Right-click a point to remove it.'
      : `Imported from ${draft.file_name}. To change it, draw a new route or add another file.`
    links = [
      link('Draw a new route', () => setRedrawing(true)),
      link('Add another file', () => file.current?.click()),
      link('Delete route', deleteRoute),
    ]
  } else if (tool === 'areas') {
    hint = reshapingAreas
      ? 'Click an area, then drag it, a corner, or the dot between two corners. Right-click a corner to remove it.'
      : 'Click the map to add corners around the slope. Click the first corner, or press Enter, to close it.'
    links = [
      ...(draft.areas.length > 0 ? [link(reshapingAreas ? 'Done reshaping' : 'Reshape areas', () => setReshapingAreas((v) => !v))] : []),
      link('Cancel', () => pick('route')),
    ]
  } else if (tool === 'check-in') {
    hint = 'Click the map where the group will stop and look again.'
    links = link('Cancel', () => pick('route'))
  } else {
    hint = draft.turnaround ? 'Click the map to move the turnaround, or drag its pin.' : 'Click the map where you’ll turn around.'
    links = link('Cancel', () => pick('route'))
  }

  const lists = (
    <PlannerLists
      areas={draft.areas}
      onAreas={(areas) => change({ areas })}
      turnaround={draft.turnaround}
      onTurnaround={(t) => change({ turnaround: t })}
      checkIns={draft.check_ins}
      onCheckIns={(check_ins) => change({ check_ins })}
    />
  )

  return (
    <>
      <input ref={file} type="file" accept={ROUTE_FILE_ACCEPT} onChange={addFile} hidden aria-label="Add a route file" />
      <div className="planner-frame">
        <div className="planner-tools">
          <div className="segmented segmented-sm" role="radiogroup" aria-label="What a click on the map does">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} onClick={() => pick(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <p className="planner-tool-hint" role="status">
            {elevating && !hasRoute ? 'Adding elevations from the terrain…' : hint}
          </p>
          <span className="planner-tool-links">{links}</span>
        </div>
        {error && (
          <p className="planner-error" role="alert">
            {error}
          </p>
        )}
        {home === undefined && !waited ? (
          <div className="topo-map planner-map" aria-busy="true" aria-label="Route planner map, loading" />
        ) : (
          <TopoMap
            className={`planner-map${tool !== 'route' || lineMode === 'draw' ? ' is-pick' : ''}`}
            label="Route planner map"
            view={view}
            fit={PLANNER_FIT}
            slopeKey="always"
            cooperative
            onReady={setMap}
          />
        )}
      </div>

      {hasPlannerWork(draft) && (
        <section className="planner-details" aria-label="Your route">
          <header className="planner-head">
            {draft.geojson ? (
              <RouteStats geojson={draft.geojson} />
            ) : (
              <p className="help">Draw the route, or add a file, to see its profile and forecast.</p>
            )}
            <div className="planner-actions">
              {gpx && (
                <a className="btn btn-quiet" href={gpx} download={gpxName}>
                  Download GPX
                </a>
              )}
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => navigate({ view: 'trips', sub: { kind: 'new', withRoute: true } })}
                disabled={!draft.geojson || elevating}
              >
                Start a trip
              </button>
            </div>
          </header>
          <div className="planner-body">
            {draft.geojson ? (
              <RouteWeather
                route={draft.geojson}
                showStats={false}
                load={() => api.getPlannerRouteForecast(draft.geojson!, draft.day)}
                loadKey={`${forecastKey}:${draft.day}`}
                pastNote="Pick today or a later day."
                noElevationsNote="The terrain’s elevations couldn’t be read, so the forecast can’t be placed. Check your connection, then draw the route again."
                dayControl={
                  <Field label="Day" help="— the forecast’s, and the trip’s" htmlFor={`${ids}-day`} className="planner-day">
                    <input
                      id={`${ids}-day`}
                      className="input"
                      type="date"
                      min={localDay(new Date())}
                      value={draft.day}
                      onChange={(e) => e.target.value && change({ day: e.target.value })}
                    />
                  </Field>
                }
              >
                {lists}
              </RouteWeather>
            ) : (
              lists
            )}
          </div>
          <footer className="planner-foot">
            <p className="help">Kept in this browser until you start a trip.</p>
            <button type="button" className="link-btn" onClick={clearAll}>
              Clear the map
            </button>
          </footer>
        </section>
      )}
    </>
  )
}

/** The slopes to avoid and the waypoints, under the profile. Without the change handlers they only read. */
function PlannerLists({
  areas,
  onAreas,
  turnaround,
  onTurnaround,
  checkIns,
  onCheckIns,
}: {
  areas: MapArea[]
  onAreas?: (areas: MapArea[]) => void
  turnaround: PlannerDraft['turnaround']
  onTurnaround?: (t: PlannerDraft['turnaround']) => void
  checkIns: MapPoint[]
  onCheckIns?: (points: MapPoint[]) => void
}) {
  if (!areas.length && !turnaround && !checkIns.length) return null
  return (
    <div className="planner-lists">
      {areas.length > 0 && (
        <div>
          <h3 className="subhead">Slopes to avoid</h3>
          {onAreas ? (
            <AreaList areas={areas} onChange={onAreas} label="Slopes to avoid" />
          ) : (
            <ul className="area-list" aria-label="Slopes to avoid">
              {areas.map((a, i) => (
                <li key={a.id} className="area-row">
                  <i className="area-key" aria-hidden="true" />
                  <b className="area-code">{areaCode(i)}</b>
                  <span>{a.title.trim() || 'Unnamed'}</span>
                  <span className="area-size mono">{formatAcres(areaAcres(a))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {(turnaround || checkIns.length > 0) && (
        <div>
          <h3 className="subhead">Waypoints</h3>
          {turnaround && (
            <ul className="area-list planner-turnaround" aria-label="Turnaround">
              <li className="area-row turnaround-plan-row">
                <i className="pin-key pin-key-turnaround" aria-hidden="true" />
                <b className="area-code">{TURNAROUND_CODE}</b>
                {onTurnaround ? (
                  <>
                    <input
                      className="input input-sm area-name"
                      value={turnaround.title}
                      placeholder="Name this point"
                      aria-label="Turnaround point name"
                      onChange={(e) => onTurnaround({ ...turnaround, title: e.target.value })}
                    />
                    <input
                      className="input input-sm planner-time"
                      type="time"
                      value={turnaround.time}
                      aria-label="Turnaround time"
                      onChange={(e) => onTurnaround({ ...turnaround, time: e.target.value })}
                    />
                    <button type="button" className="link-btn" onClick={() => onTurnaround(null)}>
                      Remove
                    </button>
                  </>
                ) : (
                  <span>{turnaroundTitle(turnaround.title, turnaround.time) || 'Turnaround'}</span>
                )}
              </li>
            </ul>
          )}
          <CheckInList points={checkIns} onChange={onCheckIns} />
        </div>
      )}
    </div>
  )
}

type TripState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; trip: Trip; route: TripRoute | null; plan: PlanningForm }

const NO_AREAS: MapArea[] = []
const NO_POINTS: MapPoint[] = []
function noop() {}

// A trip's planned route, opened from Plan: the route, what the plan put on
// the map, and the trip day's forecast, read-only.
function TripRouteView({ tripId }: { tripId: string }) {
  const [state, setState] = useState<TripState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [map, setMap] = useState<MapLibreMap | null>(null)

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    Promise.all([api.getTrip(tripId), api.getRoute(tripId, 'planned'), syncPlanDraft(tripId)]).then(
      ([trip, route]) => live && setState({ status: 'ready', trip, route, plan: loadPlanDraft(tripId).form }),
      (e) => live && setState(isNotFound(e) ? { status: 'missing' } : { status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [tripId, attempt])

  const ready = state.status === 'ready' ? state : null
  const route = ready?.route ?? null
  const plan = ready?.plan ?? null
  useRouteLayers(map, route?.geojson ?? null)
  useDrawAreas(plan && plan.avoid_map_areas.length ? map : null, 'off', plan?.avoid_map_areas ?? NO_AREAS, noop)
  const turnaround: TurnaroundPin | null = plan?.turnaround_at
    ? { at: plan.turnaround_at, title: turnaroundTitle(plan.turnaround_point, plan.turnaround_time) }
    : null
  useTurnaroundPin(map, turnaround, false)
  useCheckInPins(map, plan?.check_ins ?? NO_POINTS, false)
  const gpx = useRouteGpxUrl(route?.geojson ?? null, route?.file_name ?? '')

  if (state.status === 'loading') return <p className="help">Loading the trip’s route…</p>
  if (state.status === 'missing') return <p className="callout">That trip wasn’t found. It may have been removed, or it isn’t yours.</p>
  if (state.status === 'error') {
    return (
      <p className="callout callout-error" role="alert">
        The trip’s route couldn’t be loaded.{' '}
        <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </p>
    )
  }

  const { trip } = state
  const planUrl = formatRoute({ view: 'trips', sub: { kind: 'trip', id: trip.id, tab: 'plan' } })
  if (!route || !plan) {
    return (
      <p className="callout">
        {trip.title} has no planned route yet. Add one in{' '}
        <a className="source-link" href={planUrl}>
          the trip’s plan
        </a>
        , from a file or by drawing it.
      </p>
    )
  }

  const b = routeBounds(route.geojson)
  return (
    <>
      <div className="planner-frame">
        <TopoMap
          className="planner-map"
          label={`${trip.title}: planned route`}
          view={b ? { bounds: b } : { center: DEFAULT_CENTER, zoom: HOME_ZOOM }}
          fit={PLANNER_FIT}
          slopeKey="always"
          cooperative
          onReady={setMap}
        />
      </div>
      <section className="planner-details" aria-label={`${trip.title}: planned route`}>
        <header className="planner-head">
          <div className="planner-trip">
            <h2>{trip.title}</h2>
            <p className="help">Planned route · {formatTripDay(trip.start_date, trip.start_time) || 'No date yet'}</p>
          </div>
          <div className="planner-actions">
            {gpx && (
              <a className="btn btn-quiet" href={gpx} download={route.file_name.replace(/\.[a-z]+$/i, '') + '.gpx'}>
                Download GPX
              </a>
            )}
            <a className="btn btn-quiet" href={planUrl}>
              Open the plan
            </a>
          </div>
        </header>
        <div className="planner-body">
          <RouteWeather
            route={route.geojson}
            load={() => api.getRouteForecast(trip.id)}
            loadKey={`${route.updated_at}:${route.elevation_lookup ?? ''}:${trip.start_date ?? ''}`}
          >
            <PlannerLists
              areas={plan.avoid_map_areas}
              turnaround={plan.turnaround_at ? { at: plan.turnaround_at, title: plan.turnaround_point, time: plan.turnaround_time } : null}
              checkIns={plan.check_ins}
            />
          </RouteWeather>
        </div>
        <footer className="planner-foot">
          <p className="help">The trip’s route, slopes to avoid, and waypoints change only in its plan, in Route and terrain.</p>
        </footer>
      </section>
    </>
  )
}
