import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import { FT_PER_M, ROUTE_FILE_ACCEPT, routeProfile, routeStats, routeToGpx } from '../api/routeFile'
import { isDrawnRoute } from '../api/drawnRoute'
import type { ElevationLookup, MapArea, MapPoint, RouteGeoJSON, RouteKind, TripRoute } from '../api/types'
import { ROUTE_LABEL, TripRoutes, missingRoutes } from '../api/useTripRoutes'
import RouteProfile from './RouteProfile'
import RoutePrompt from './RoutePrompt'
import TripMap, { MapTool, TripMapEdit, TripMapLegend } from './TripMap'
import type { MapPin } from '../map/useRecordPins'
import type { TurnaroundPin } from '../map/useTurnaroundPin'

// A trip's route map in a phase form: Plan's Route and terrain section shows the planned route,
// Reflect's Summary the GPS track over the plan, both with the field record's
// pins. Above it, the prompt for the routes this phase expects and the trip
// lacks; below, the route's profile and figures, then each file in a small
// row to replace or remove it. Files are saved as soon as they're picked,
// apart from the rest of the form (useTripRoutes, which also fills in a
// line's missing elevations from the terrain tiles). Plan also draws its
// slopes to avoid, its turnaround, and its check-ins here, and can draw the
// planned route itself instead of adding a file (saved the same way, and
// reshaped later here); while one of its map tools is on, a bar above the map
// says what a click does. With `planToggle` (Reflect), a Plan toggle on the
// map hides everything planned (the route, slopes to avoid, turnaround, and
// check-ins), leaving the recorded track and the field record.

const MI = 1609.344
const fmtFt = (m: number) => (Math.round((m * FT_PER_M) / 10) * 10).toLocaleString('en-US')

const NO_PINS: MapPin[] = []
const NO_AREAS: MapArea[] = []
const NO_POINTS: MapPoint[] = []

const TOOL_HINT: Record<Exclude<MapTool, 'off'>, string> = {
  draw: 'Click the map to add corners around the slope. Click the first corner, or press Enter, to close it.',
  edit: 'Click an area, then drag it, a corner, or the dot between two corners. Right-click a corner to remove it.',
  turnaround: 'Click the map where you’ll turn around.',
  'check-in': 'Click the map where the group will stop to regroup and reassess.',
  line: 'Click the map to add points along your route. Double-click, or press Enter, to finish.',
  'line-edit': 'Drag a point, or the dot between two points (which adds one). Right-click a point to remove it.',
}

export default function RouteMapField({
  routes,
  expects,
  pins = NO_PINS,
  areas = NO_AREAS,
  turnaround = null,
  checkIns = NO_POINTS,
  edit,
  id,
  planToggle = false,
  onDraw: drawElsewhere,
  promptWithMap = true,
}: {
  routes: TripRoutes
  // The routes this phase draws and prompts for.
  expects: RouteKind[]
  pins?: MapPin[]
  areas?: MapArea[]
  turnaround?: TurnaroundPin | null
  checkIns?: MapPoint[]
  edit?: TripMapEdit
  /** On the map's box, so a prompt elsewhere on the page can bring it into view. */
  id?: string
  /** A Plan toggle on the map, to hide the planned route, slopes to avoid, and turnaround. */
  planToggle?: boolean
  /** Draw the planned route somewhere else (Plan: the Route planner). */
  onDraw?: () => void
  /** False: the prompt gives way once there's a map (Plan, where the slopes
      to avoid or a pin can come before the route), and a missing route gets
      a file row under the map instead. Tour and Reflect ask above the map. */
  promptWithMap?: boolean
}) {
  const [showPlan, setShowPlan] = useState(true)
  const planned = expects.includes('planned') || expects.includes('recorded') ? routes.planned : null
  const recorded = expects.includes('recorded') ? routes.recorded : null
  const hasPlan = !!(planned || areas.length || turnaround || checkIns.length)
  const tool = edit?.tool ?? 'off'
  // Whether there's a map at all doesn't depend on the toggle, so the toggle
  // can't hide itself. A route just drawn stays up while it saves.
  const hasMap = !!(
    planned ||
    recorded ||
    pins.length ||
    areas.length ||
    turnaround ||
    checkIns.length ||
    tool !== 'off' ||
    (routes.busy === 'planned' && edit?.onLine)
  )
  // Plan can draw the planned route on the map instead of adding a file.
  const onDraw = edit?.onLine ? () => edit.setTool('line') : drawElsewhere
  // Not while it's being drawn or saved, though.
  const missing = missingRoutes(routes, expects).filter(
    (k) => !(k === 'planned' && (tool === 'line' || routes.busy === 'planned')),
  )
  const planShown = !planToggle || showPlan
  const layers = {
    planned: planShown ? (planned?.geojson ?? null) : null,
    recorded: recorded?.geojson ?? null,
    pins,
    areas: planShown ? areas : NO_AREAS,
    turnaround: planShown ? turnaround : null,
    checkIns: planShown ? checkIns : NO_POINTS,
  }
  const hasLegend = !!(
    (layers.planned && layers.recorded) ||
    pins.length ||
    layers.areas.length ||
    layers.turnaround ||
    layers.checkIns.length
  )
  const toggles =
    planToggle && hasPlan
      ? [{ label: 'Plan', pressed: showPlan, onToggle: () => setShowPlan((v) => !v), icon: <PlanIcon /> }]
      : undefined
  // The profile and figures follow the map: the track, or the plan while it's shown.
  const main = recorded ?? (planShown ? planned : null)
  const files = expects.map((k) => (k === 'planned' ? planned : recorded)).filter((r): r is TripRoute => !!r)

  if (routes.status === 'loading') return <p className="help">Loading route map…</p>
  if (routes.status === 'load-error') {
    return (
      <p className="callout callout-error" role="alert">
        The route map couldn’t be loaded.{' '}
        <button type="button" className="link-btn" onClick={routes.retry}>
          Try again
        </button>
      </p>
    )
  }

  return (
    <div className="route-map">
      {(promptWithMap || !hasMap) && <RoutePrompt missing={missing} routes={routes} onDraw={onDraw} />}

      {hasMap && (
        <figure className="route-figure" id={id}>
          <TripMap
            layers={layers}
            label="Trip map"
            edit={edit}
            toggles={toggles}
            bar={(line) =>
              tool !== 'off' && (
                <div className="map-tool-bar" role="status">
                  <span>{TOOL_HINT[tool]}</span>
                  <span className="map-tool-links">
                    {tool === 'line' && (
                      <button type="button" className="link-btn" onClick={line.undo} disabled={!line.canUndo}>
                        Undo point
                      </button>
                    )}
                    <button type="button" className="link-btn" onClick={() => edit?.setTool('off')}>
                      {tool === 'edit' || tool === 'line-edit' ? 'Done' : 'Cancel'}
                    </button>
                  </span>
                </div>
              )
            }
          />
          {hasLegend && <TripMapLegend layers={layers} />}
          {main && (
            <RouteDetails
              geojson={main.geojson}
              overlay={recorded && planShown ? planned?.geojson : null}
              lookup={main.elevation_lookup}
            />
          )}
          {files.map((r) => (
            <RouteFileRow key={r.kind} route={r} routes={routes} edit={edit} />
          ))}
          {!promptWithMap &&
            missing.map((k) => <MissingFileRow key={k} kind={k} routes={routes} />)}
        </figure>
      )}

      {routes.error && (
        <p className="callout callout-error" role="alert">
          {routes.error}
        </p>
      )}
    </div>
  )
}

/** The Plan toggle's icon: a dashed line, as the planned route is drawn under a track. */
function PlanIcon() {
  return (
    <svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true">
      <path d="M1 10 5 6l3 2 7-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2.5 2.5" />
    </svg>
  )
}

/**
 * One route file, small and below the map: its name, Replace, and Remove. A
 * route drawn on Plan's map can also be reshaped there and downloaded as GPX.
 */
export function RouteFileRow({ route, routes, edit }: { route: TripRoute; routes: TripRoutes; edit?: TripMapEdit }) {
  const input = useRef<HTMLInputElement>(null)
  const kind: RouteKind = route.kind
  const drawn = isDrawnRoute(route)
  const reshaping = edit?.tool === 'line-edit'
  const gpx = useGpxUrl(drawn ? route : null)

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) routes.add(kind, file)
  }

  return (
    <div className="route-file-row">
      <input ref={input} type="file" accept={ROUTE_FILE_ACCEPT} onChange={onFile} hidden aria-label={`Replace the ${ROUTE_LABEL[kind].toLowerCase()} file`} />
      <span className="route-file-kind">{ROUTE_LABEL[kind]}</span>
      <span className="route-file" title={route.file_name}>
        {route.file_name}
      </span>
      {/* Reshaping saves after each change, so Done stays put while it does. */}
      {drawn && edit?.onLine && (
        <button type="button" className="link-btn" onClick={() => edit.setTool(reshaping ? 'off' : 'line-edit')}>
          {reshaping ? 'Done reshaping' : 'Reshape'}
        </button>
      )}
      {routes.busy === kind ? (
        <span>Saving…</span>
      ) : (
        <>
          {gpx && (
            <a className="link-btn" href={gpx} download="planned-route.gpx">
              GPX
            </a>
          )}
          <button type="button" className="link-btn" onClick={() => input.current?.click()} disabled={routes.busy !== null}>
            Replace
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              if (reshaping) edit?.setTool('off')
              routes.remove(kind)
            }}
            disabled={routes.busy !== null}
          >
            Remove
          </button>
        </>
      )}
    </div>
  )
}

/** A route the phase expects but the trip lacks, under a map that's already
 * up for other things: its file row, with a way to add one. */
function MissingFileRow({ kind, routes }: { kind: RouteKind; routes: TripRoutes }) {
  const input = useRef<HTMLInputElement>(null)

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) routes.add(kind, file)
  }

  return (
    <div className="route-file-row">
      <input ref={input} type="file" accept={ROUTE_FILE_ACCEPT} onChange={onFile} hidden aria-label={`Add a ${ROUTE_LABEL[kind].toLowerCase()} file (GPX, KML, or GeoJSON)`} />
      <span className="route-file-kind">{ROUTE_LABEL[kind]}</span>
      <span>None yet</span>
      {routes.busy === kind ? (
        <span>Saving…</span>
      ) : (
        <button type="button" className="link-btn" onClick={() => input.current?.click()} disabled={routes.busy !== null}>
          Add a file
        </button>
      )}
    </div>
  )
}

/** A download link's address for a route as GPX, for a phone or watch. */
function useGpxUrl(route: TripRoute | null): string | null {
  return useRouteGpxUrl(route?.geojson ?? null, route?.file_name ?? '')
}

/** The same for a route that isn't a trip's (the Route planner's). */
export function useRouteGpxUrl(geojson: RouteGeoJSON | null, name: string): string | null {
  // The effect makes the URL and revokes that same one. A URL made in a memo
  // and revoked by an effect's cleanup was dead on arrival in development,
  // where StrictMode runs every effect's cleanup once on mount.
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!geojson) {
      setUrl(null)
      return
    }
    const made = URL.createObjectURL(new Blob([routeToGpx(geojson, name)], { type: 'application/gpx+xml' }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [geojson, name])
  return url
}

/** A route's elevation profile and its distance, climb, and high point. */
export function RouteDetails({
  geojson,
  overlay,
  lookup = null,
}: {
  geojson: RouteGeoJSON
  overlay?: RouteGeoJSON | null
  lookup?: ElevationLookup | null
}) {
  const points = useMemo(() => routeProfile(geojson), [geojson])
  const overlayPoints = useMemo(() => (overlay ? routeProfile(overlay) : []), [overlay])

  return (
    <>
      {points.length >= 2 ? (
        <RouteProfile points={points} overlay={overlayPoints} />
      ) : lookup === 'pending' ? (
        <p className="help" role="status">
          Looking up elevations from terrain data. The profile, climb, and high point will appear here.
        </p>
      ) : lookup === 'failed' ? (
        <p className="help">This file has no elevations, and looking them up from terrain data didn’t work. Replace the file to try again.</p>
      ) : (
        <p className="help">This file has no elevations, so there’s no profile.</p>
      )}
      <RouteStats geojson={geojson} />
    </>
  )
}

/** A route's distance, climb, and high point, under a graphite rule. */
export function RouteStats({ geojson }: { geojson: RouteGeoJSON }) {
  const stats = useMemo(() => routeStats(geojson), [geojson])
  return (
    <dl className="route-stats">
      <div>
        <dt>Distance</dt>
        <dd>{(stats.distanceM / MI).toFixed(1)} mi</dd>
      </div>
      <div>
        <dt>Climb</dt>
        <dd>{stats.gainM !== null ? `+${fmtFt(stats.gainM)} ft` : '—'}</dd>
      </div>
      <div>
        <dt>High point</dt>
        <dd>{stats.highM !== null ? `${fmtFt(stats.highM)} ft` : '—'}</dd>
      </div>
    </dl>
  )
}
