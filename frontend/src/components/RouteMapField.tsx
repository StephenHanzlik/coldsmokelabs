import { ChangeEvent, useMemo, useRef } from 'react'
import { FT_PER_M, ROUTE_FILE_ACCEPT, routeProfile, routeStats } from '../api/routeFile'
import type { ElevationLookup, RouteGeoJSON, RouteKind, RouteLineFeature, TripRoute } from '../api/types'
import { ROUTE_LABEL, TripRoutes, missingRoutes } from '../api/useTripRoutes'
import RouteProfile from './RouteProfile'
import RoutePrompt from './RoutePrompt'
import TripMap, { TripMapLegend } from './TripMap'
import type { MapPin } from '../map/useRecordPins'
import { TERRAIN_SOURCE } from '../map/terrainElevation'

// A trip's route map in a phase form: Plan 3.0 shows the planned route,
// Debrief's Summary the GPS track over the plan, both with the field record's
// pins. Above it, the prompt for the routes this phase expects and the trip
// lacks; below, the route's profile and figures, then each file in a small
// row to replace or remove it. Files are saved as soon as they're picked,
// apart from the rest of the form (useTripRoutes, which also fills in a
// line's missing elevations from the terrain tiles).

const MI = 1609.344
const fmtFt = (m: number) => (Math.round((m * FT_PER_M) / 10) * 10).toLocaleString('en-US')

const NO_PINS: MapPin[] = []

export default function RouteMapField({
  routes,
  expects,
  pins = NO_PINS,
}: {
  routes: TripRoutes
  // The routes this phase draws and prompts for.
  expects: RouteKind[]
  pins?: MapPin[]
}) {
  const planned = expects.includes('planned') || expects.includes('recorded') ? routes.planned : null
  const recorded = expects.includes('recorded') ? routes.recorded : null
  const layers = { planned: planned?.geojson ?? null, recorded: recorded?.geojson ?? null, pins }
  const hasMap = !!(layers.planned || layers.recorded || pins.length)
  const main = recorded ?? planned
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
      <RoutePrompt missing={missingRoutes(routes, expects)} routes={routes} />

      {hasMap && (
        <figure className="route-figure">
          <TripMap layers={layers} label="Trip map" />
          {((layers.planned && layers.recorded) || pins.length > 0) && <TripMapLegend layers={layers} />}
          {main && <RouteDetails geojson={main.geojson} overlay={recorded ? planned?.geojson : null} lookup={main.elevation_lookup} />}
          {files.map((r) => (
            <RouteFileRow key={r.kind} route={r} routes={routes} />
          ))}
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

/** One route file, small and below the map: its name, Replace, and Remove. */
export function RouteFileRow({ route, routes }: { route: TripRoute; routes: TripRoutes }) {
  const input = useRef<HTMLInputElement>(null)
  const kind: RouteKind = route.kind ?? 'planned'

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
      {routes.busy === kind ? (
        <span>Saving…</span>
      ) : (
        <>
          <button type="button" className="link-btn" onClick={() => input.current?.click()} disabled={routes.busy !== null}>
            Replace
          </button>
          <button type="button" className="link-btn" onClick={() => routes.remove(kind)} disabled={routes.busy !== null}>
            Remove
          </button>
        </>
      )}
    </div>
  )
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
  const stats = useMemo(() => routeStats(geojson), [geojson])
  const points = useMemo(() => routeProfile(geojson), [geojson])
  const overlayPoints = useMemo(() => (overlay ? routeProfile(overlay) : []), [overlay])
  const fromTerrain = geojson.features.some(
    (f) => f.geometry.type === 'LineString' && (f as RouteLineFeature).properties.elevation_source === TERRAIN_SOURCE,
  )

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
      {fromTerrain && <p className="route-source">Elevations from terrain data. The file didn’t include them.</p>}
    </>
  )
}
