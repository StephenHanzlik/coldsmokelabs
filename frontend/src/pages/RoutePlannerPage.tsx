import { ChangeEvent, ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { MapMouseEvent, Map as MapLibreMap } from 'maplibre-gl'
import { api, isNotFound } from '../api/client'
import { DRAWN_ROUTE_NAME, drawnPoints, drawnRouteGeoJSON } from '../api/drawnRoute'
import { formatDate, formatTripDay } from '../api/format'
import { loadPlanDraft, savePlanDraft, syncPlanDraft } from '../api/planStore'
import { formatRoute, navigate, type PlannerTool } from '../api/route'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile } from '../api/routeFile'
import { placeRoutePoints } from '../api/routeForecast'
import { PlannerDraft, hasPlannerWork, loadPlannerDraft, localDay, savePlannerDraft } from '../api/routePlanner'
import type { MapArea, MapPoint, RouteForecast, RouteGeoJSON, RouteLineFeature, RoutePosition, Trip, TripRoute } from '../api/types'
import AreaList from '../components/AreaList'
import CheckInList from '../components/CheckInList'
import { Field } from '../components/Form'
import { RouteStats, useRouteGpxUrl } from '../components/RouteMapField'
import RouteWeather from '../components/RouteWeather'
import { DEFAULT_CENTER } from '../map/PickMap'
import { CENTER_BOUNDS } from '../api/avalancheCenters'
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
/** Opening on a trip's avalanche center: its whole area, as the Conditions map opens, no closer than zoom 9. */
const CENTER_FIT = { ...PLANNER_FIT, maxZoom: 9 }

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

/**
 * The planner holds one line: a file's lines (a GPX's tracks and segments)
 * are joined end to end in file order, and its own waypoints are left out,
 * since the planner's waypoints are its check-ins and turnaround.
 */
function oneLine(geojson: RouteGeoJSON): RouteGeoJSON {
  const lines = geojson.features.filter((f): f is RouteLineFeature => f.geometry.type === 'LineString')
  if (lines.length === 1) return { type: 'FeatureCollection', features: [lines[0]] }
  // A line keeps its elevations only if every part has them.
  const withEle = lines.every((l) => l.geometry.coordinates.every((c) => c.length === 3))
  const coordinates = lines.flatMap((l) => l.geometry.coordinates.map((c) => (withEle ? c : ([c[0], c[1]] as RoutePosition))))
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { ...lines[0].properties, coordTimes: undefined }, geometry: { type: 'LineString', coordinates } }],
  }
}

/** The turnaround's label: its time first, which the pin is for, then its name. */
const turnaroundTitle = (title: string, time: string) => [time, title.trim()].filter(Boolean).join(' · ')

// Opened from Runout modeling (#/route-planner?from=vertex), the planner
// offers a way back to it, as a trip's planner offers Back to the plan.
export default function RoutePlannerPage({ tripId, tool, from }: { tripId?: string; tool?: PlannerTool; from?: 'vertex' }) {
  return tripId ? <TripRouteView tripId={tripId} tool={tool} /> : <Planner store={sketchStore} backToVertex={from === 'vertex'} />
}

/**
 * Where the planner's work lives. On its own it's kept in this browser
 * (api/routePlanner.ts); opened on a trip, the route is the trip's planned
 * route and the rest is its plan's. `save` gets each change with the work
 * as it was, and answers with an error to show, or null once it clears.
 */
interface PlannerStore {
  load: () => PlannerDraft
  save: (next: PlannerDraft, prev: PlannerDraft) => Promise<string | null> | void
}

const sketchStore: PlannerStore = {
  load: () => loadPlannerDraft(),
  save: (next) => {
    savePlannerDraft(next)
  },
}

/** The trip the planner is opened on, for its head band. */
interface PlannerTrip {
  id: string
  title: string
  start_date: string | null
  start_time: string | null
  avalanche_center: string | null
}

/** Map changes this close together undo as one step: a drag, a burst of edits. */
const UNDO_GAP_MS = 800
/** How many steps back Undo reaches. */
const UNDO_DEPTH = 20

/** A trip's weather saved at sign-off: shown as it was, never fetched again. */
export interface PinnedWeather {
  takenAt: string
  route: { day: string; forecast: RouteForecast } | null
}

function Planner({
  store,
  trip,
  initialTool = 'route',
  pinned,
  backToVertex = false,
}: {
  store: PlannerStore
  trip?: PlannerTrip
  initialTool?: Tool
  pinned?: PinnedWeather | null
  backToVertex?: boolean
}) {
  const ids = useId()
  const [draft, setDraftState] = useState<PlannerDraft>(() => store.load())
  const draftRef = useRef(draft)
  draftRef.current = draft
  const [tool, setTool] = useState<Tool>(initialTool)
  const [reshapingAreas, setReshapingAreas] = useState(false)
  const [elevating, setElevating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const file = useRef<HTMLInputElement>(null)
  // Only the newest line's elevations are kept.
  const commits = useRef(0)
  // Phones and tablets tap, and have no right-click to take a point out.
  const [coarse] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches)
  const act = coarse ? 'Tap' : 'Click'

  // Undo: the work as it was before each change to what's on the map (not
  // names, times, or the day), so a deleted route or a cleared map comes
  // back. The work is kept nowhere else.
  const history = useRef<PlannerDraft[]>([])
  const lastChange = useRef(0)
  const [canUndo, setCanUndo] = useState(false)
  // Bumped by Undo, so the map redraws the line and the areas as they were.
  const [restored, setRestored] = useState(0)
  // Touch screens have no right-click: Remove a point turns taps into removals.
  const [removing, setRemoving] = useState(false)
  // Bumped when a point is taken out, so the map redraws the line's handles.
  const [lineReset, setLineReset] = useState(0)

  /** Keeps the work as it now is, in the browser or on the trip. */
  function keep(next: PlannerDraft) {
    const prev = draftRef.current
    draftRef.current = next
    setDraftState(next)
    const saving = store.save(next, prev)
    if (saving) saving.then((message) => setError(message))
  }

  /** Keeps a change at once; changes to the map can be undone. */
  function change(patch: Partial<PlannerDraft>, undoable = true) {
    if (undoable) {
      const now = Date.now()
      if (now - lastChange.current > UNDO_GAP_MS) {
        history.current = [...history.current.slice(1 - UNDO_DEPTH), draftRef.current]
        setCanUndo(true)
      }
      lastChange.current = now
    }
    keep({ ...draftRef.current, ...patch })
  }

  function undo() {
    const prev = history.current.pop()
    if (!prev) return
    setCanUndo(history.current.length > 0)
    lastChange.current = 0
    commits.current++
    setElevating(false)
    setReshapingAreas(false)
    setError(null)
    // The day stays as picked: Undo is for what's on the map.
    keep({ ...prev, day: draftRef.current.day })
    setLine(drawnPoints(prev.geojson))
    setRestored((n) => n + 1)
  }

  // A drawn route can be reshaped; a file's route is shown as it came.
  const savedLine = useMemo(() => drawnPoints(draft.geojson), [draft.geojson])
  const [line, setLine] = useState<LinePoint[] | null>(savedLine)
  const hasRoute = !!draft.geojson
  const lineMode: DrawMode = tool !== 'route' ? 'off' : !hasRoute ? 'draw' : savedLine ? 'edit' : 'off'
  const areaMode: DrawMode = tool !== 'areas' ? 'off' : reshapingAreas ? 'edit' : 'draw'

  // With nothing on it yet, a trip's map opens on its avalanche center's
  // whole area, as the Conditions map does from Plan; otherwise (no trip, or
  // a trip with no center) on the profile's city.
  const centerBox = trip?.avalanche_center ? CENTER_BOUNDS[trip.avalanche_center] : undefined
  const [opening] = useState<TopoView | null>(() => {
    const b = draftBounds(draft)
    return b ? { bounds: b } : centerBox ? { bounds: centerBox } : null
  })
  // Fixed at opening, as the view is: drawing later doesn't change the fit.
  const [onCenter] = useState(() => !draftBounds(draft) && !!centerBox)
  const { home, waited } = useHome(hasPlannerWork(draft) || !!opening)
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
  const drawing = useDrawLine(map, lineMode, line, setLine, commit, undefined, restored + lineReset)

  // Remove a point: a tap within reach of one of the drawn points takes it
  // out, saved and undone like any other change. A route keeps two points.
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => {
    if (!map || !removing) return
    const onClick = (e: MapMouseEvent) => {
      const pts = drawnPoints(draftRef.current.geojson)
      if (!pts || pts.length <= 2) return
      let nearest = -1
      let reach = 24
      pts.forEach((pt, i) => {
        const p = map.project(pt)
        const d = Math.hypot(p.x - e.point.x, p.y - e.point.y)
        if (d < reach) {
          reach = d
          nearest = i
        }
      })
      if (nearest < 0) return
      const next = pts.filter((_, i) => i !== nearest)
      setLine(next)
      setLineReset((n) => n + 1)
      commitRef.current(next)
    }
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
    }
  }, [map, removing])

  useDrawAreas(
    map,
    areaMode,
    draft.areas,
    (areas) => change({ areas }),
    () => {
      setReshapingAreas(false)
      setTool('route')
    },
    restored,
  )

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
    setReshapingAreas(false)
    setRemoving(false)
  }

  async function addFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setError(null)
    let geojson: RouteGeoJSON
    try {
      geojson = oneLine(parseRouteFile(f.name, await f.text()))
    } catch (err) {
      setError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read. Choose a GPX, KML, or GeoJSON file.')
      return
    }
    const n = ++commits.current
    setTool('route')
    setLine(null)
    setElevating(true)
    geojson = await withTerrainElevations(geojson)
    if (n !== commits.current) return
    lastChange.current = 0
    change({ geojson, file_name: f.name })
    setElevating(false)
    const b = routeBounds(geojson)
    if (map && b) map.fitBounds(b, { ...PLANNER_FIT, duration: 600 })
  }

  function deleteRoute() {
    commits.current++
    setLine(null)
    setElevating(false)
    setRemoving(false)
    lastChange.current = 0
    change({ geojson: null, file_name: '' })
  }

  function clearAll() {
    commits.current++
    setLine(null)
    setElevating(false)
    setRemoving(false)
    setReshapingAreas(false)
    setTool('route')
    setError(null)
    lastChange.current = 0
    change({ geojson: null, file_name: '', areas: [], turnaround: null, check_ins: [] })
  }

  const gpx = useRouteGpxUrl(draft.geojson, draft.file_name === DRAWN_ROUTE_NAME ? 'Planned route' : draft.file_name)
  const gpxName = draft.file_name === DRAWN_ROUTE_NAME ? 'planned-route.gpx' : draft.file_name.replace(/\.[a-z]+$/i, '') + '.gpx'

  // What a click does now, and the tool's own actions, Undo first.
  let hint: string
  const link = (label: string, onClick: () => void, disabled = false) => (
    <button key={label} type="button" className="link-btn" onClick={onClick} disabled={disabled}>
      {label}
    </button>
  )
  const undoLinks = canUndo ? [link('Undo', undo)] : []
  const cancel = link('Cancel', () => pick('route'))
  let links: ReactNode[]
  const finishLine = coarse
    ? 'Tap Finish, or the last point again, to end the route.'
    : 'Double-click, press Enter, or choose Finish to end the route. Escape takes back the last point.'
  if (tool === 'route' && lineMode === 'draw') {
    hint = `${act} the map to add points along your route. ${finishLine}`
    // Cancel drops the points put down; Undo brings back a route that Draw a new route took off.
    links = drawing.drawing
      ? [
          link('Undo point', drawing.undo, !drawing.canUndo),
          link('Finish', drawing.finish, !drawing.canFinish),
          link('Cancel', drawing.cancel),
        ]
      : [...undoLinks, link('Add a file instead', () => file.current?.click())]
  } else if (tool === 'route' && removing && savedLine) {
    hint =
      savedLine.length > 2
        ? 'Tap a point to take it out of the route.'
        : 'A route needs two points. To start again, draw a new route.'
    links = [...undoLinks, link('Done', () => setRemoving(false))]
  } else if (tool === 'route') {
    hint = savedLine
      ? coarse
        ? 'Drag a point, or the dot between two points (which adds one).'
        : 'Drag a point, or the dot between two points (which adds one). Right-click a point to remove it.'
      : `Imported from ${draft.file_name}. To change it, draw a new route or replace it with a file.`
    links = [
      ...undoLinks,
      ...(coarse && savedLine ? [link('Remove a point', () => setRemoving(true))] : []),
      // The old route comes off at once (Undo brings it back), and drawing starts.
      link('Draw a new route', deleteRoute),
      link('Replace with a file', () => file.current?.click()),
      link('Delete route', deleteRoute),
    ]
  } else if (tool === 'areas') {
    hint = reshapingAreas
      ? coarse
        ? 'Tap an area, then drag it, a corner, or the dot between two corners.'
        : 'Click an area, then drag it, a corner, or the dot between two corners. Right-click a corner to remove it.'
      : `${act} the map to add corners around the slope. ${coarse ? 'Tap the first corner' : 'Click the first corner, or press Enter,'} to close it.`
    links = [
      ...undoLinks,
      ...(draft.areas.length > 0 ? [link(reshapingAreas ? 'Done reshaping' : 'Reshape areas', () => setReshapingAreas((v) => !v))] : []),
      cancel,
    ]
  } else if (tool === 'check-in') {
    hint = `${act} the map where the group will stop to regroup and reassess.`
    links = [...undoLinks, cancel]
  } else {
    hint = draft.turnaround ? `${act} the map to move the turnaround, or drag its pin.` : `${act} the map where you’ll turn around.`
    links = [...undoLinks, cancel]
  }

  // Renaming isn't undone; taking something off the map is.
  const lists = (
    <PlannerLists
      areas={draft.areas}
      onAreas={(areas) => change({ areas }, areas.length !== draft.areas.length)}
      turnaround={draft.turnaround}
      onTurnaround={(t) => change({ turnaround: t }, t === null)}
      checkIns={draft.check_ins}
      onCheckIns={(check_ins) => change({ check_ins }, check_ins.length !== draft.check_ins.length)}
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
            fit={onCenter ? CENTER_FIT : PLANNER_FIT}
            slopeKey="always"
            cooperative
            onReady={setMap}
          />
        )}
      </div>

      {(trip || backToVertex || hasPlannerWork(draft)) && (
        <section className="planner-details" aria-label={trip ? `${trip.title}: planned route` : 'Your route'}>
          <header className="planner-head">
            {trip ? (
              <div className="planner-trip">
                <h2>{trip.title}</h2>
                <p className="help">Planned route · {formatTripDay(trip.start_date, trip.start_time) || 'No date yet'}</p>
              </div>
            ) : draft.geojson ? (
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
              {trip ? (
                <a className="btn btn-primary" href={formatRoute({ view: 'trips', sub: { kind: 'trip', id: trip.id, tab: 'plan' } })}>
                  Back to the plan
                </a>
              ) : (
                <>
                  {backToVertex && (
                    <a className="btn btn-primary" href={formatRoute({ view: 'vertex' })}>
                      Back to Runout modeling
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
                </>
              )}
            </div>
          </header>
          <div className="planner-body">
            {draft.geojson ? (
              <>
              {pinned && (
                <p className="help">
                  Forecast saved at sign-off, {formatDate(pinned.takenAt.slice(0, 10))}. It doesn’t update.
                </p>
              )}
              <RouteWeather
                route={draft.geojson}
                showStats={!!trip}
                load={pinned ? () => Promise.resolve(pinned.route?.forecast ?? null) : () => api.getPlannerRouteForecast(draft.geojson!, draft.day)}
                loadKey={`${forecastKey}:${draft.day}`}
                pastNote={trip ? undefined : 'Pick today or a later day.'}
                noElevationsNote="The terrain’s elevations couldn’t be read, so the forecast can’t be placed. Check your connection, then draw the route again."
                dayControl={
                  trip ? undefined : (
                  <Field label="Day" help="— sets the forecast and the new trip’s date" htmlFor={`${ids}-day`} className="planner-day">
                    <input
                      id={`${ids}-day`}
                      className="input"
                      type="date"
                      min={localDay(new Date())}
                      value={draft.day}
                      onChange={(e) => e.target.value && change({ day: e.target.value }, false)}
                    />
                  </Field>
                  )
                }
              >
                {lists}
              </RouteWeather>
              </>
            ) : (
              lists
            )}
          </div>
          <footer className="planner-foot">
            <p className="help">{trip ? 'Changes save to the trip as you make them.' : 'Kept in this browser until you start a trip.'}</p>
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
                  <span className="area-name">{a.title.trim() || 'Unnamed'}</span>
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
              <li className="area-row">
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
                      className="input input-sm area-meta planner-time"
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
                  <span className="area-name">{turnaroundTitle(turnaround.title, turnaround.time) || 'Turnaround'}</span>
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
  | { status: 'ready'; trip: Trip; route: TripRoute | null }

/**
 * A trip's map work: the planned route in trip_routes, and the slopes to
 * avoid, turnaround, and check-ins in the plan's draft (the turnaround's
 * name and time are the plan's turnaround point and time). The day is the
 * trip's. Only the newest route save's answer counts.
 */
function tripStore(trip: Trip, route: TripRoute | null): PlannerStore {
  let routeSaves = 0
  return {
    load: () => {
      const form = loadPlanDraft(trip.id).form
      return {
        geojson: route?.geojson ?? null,
        file_name: route?.file_name ?? '',
        day: trip.start_date ?? localDay(new Date()),
        areas: form.avoid_map_areas,
        turnaround: form.turnaround_at ? { at: form.turnaround_at, title: form.turnaround_point, time: form.turnaround_time } : null,
        check_ins: form.check_ins,
        saved_at: '',
      }
    },
    save: (next, prev) => {
      if (next.areas !== prev.areas || next.turnaround !== prev.turnaround || next.check_ins !== prev.check_ins) {
        const plan = loadPlanDraft(trip.id)
        const t = next.turnaround
        savePlanDraft(trip.id, {
          ...plan,
          savedAt: new Date().toISOString(),
          form: {
            ...plan.form,
            avoid_map_areas: next.areas,
            turnaround_at: t?.at ?? null,
            turnaround_point: t ? t.title : plan.form.turnaround_point,
            turnaround_time: t ? t.time : plan.form.turnaround_time,
            check_ins: next.check_ins,
          },
        })
      }
      if (next.geojson === prev.geojson) return
      const n = ++routeSaves
      const saving = next.geojson
        ? api.saveRoute(trip.id, 'planned', { file_name: next.file_name, geojson: next.geojson })
        : api.deleteRoute(trip.id, 'planned')
      return saving.then(
        () => null,
        () => (n === routeSaves ? 'The route couldn’t be saved to the trip. Check your connection, then make the change again.' : null),
      )
    },
  }
}

// A trip's map, opened from Plan in the same tab: the planner, saving to
// the trip as it goes. It's the one place a trip's route, slopes to avoid,
// turnaround, and check-ins are drawn; Plan shows them and links here.
function TripRouteView({ tripId, tool }: { tripId: string; tool?: PlannerTool }) {
  const [state, setState] = useState<TripState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    Promise.all([api.getTrip(tripId), api.getRoute(tripId, 'planned'), syncPlanDraft(tripId)]).then(
      ([trip, route]) => live && setState({ status: 'ready', trip, route }),
      (e) => live && setState(isNotFound(e) ? { status: 'missing' } : { status: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [tripId, attempt])

  const store = useMemo(() => (state.status === 'ready' ? tripStore(state.trip, state.route) : null), [state])

  if (state.status === 'loading') return <p className="help">Loading the trip’s route…</p>
  if (state.status === 'missing') return <p className="callout">That trip wasn’t found. It may have been removed, or it isn’t yours.</p>
  if (state.status === 'error' || !store) {
    return (
      <p className="callout callout-error" role="alert">
        The trip’s route couldn’t be loaded.{' '}
        <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </p>
    )
  }
  // A signed-off plan's map is locked: no planner, so no edits and no forecast fetch.
  if (loadPlanDraft(state.trip.id).signedOffAt) {
    return (
      <section className="card">
        <p className="help">
          This plan is signed off, so its map is locked. Reopen the plan in Plan to change the route, the slopes to avoid, the turnaround, or the check-ins.
        </p>
        <a className="btn btn-quiet" href={formatRoute({ view: 'trips', sub: { kind: 'trip', id: state.trip.id, tab: 'plan' } })}>
          Back to the plan
        </a>
      </section>
    )
  }
  const snap = loadPlanDraft(state.trip.id).snapshot
  const pinned: PinnedWeather | null = snap ? { takenAt: snap.taken_at, route: snap.route } : null
  return <Planner key={state.trip.id} store={store} trip={state.trip} initialTool={tool} pinned={pinned} />
}
