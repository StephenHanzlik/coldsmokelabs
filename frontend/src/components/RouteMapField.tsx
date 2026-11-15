import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { FT_PER_M, ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile, routeProfile, routeStats } from '../api/routeFile'
import type { ElevationLookup, RouteGeoJSON, RouteKind, RouteLineFeature, TripRoute } from '../api/types'
import { usePendingLookup } from '../api/usePendingLookup'
import { TERRAIN_SOURCE, withTerrainElevations } from '../map/terrainElevation'
import Icon from './Icon'
import RouteMap from './RouteMap'
import RouteProfile from './RouteProfile'

// A route map imported from a file, with its elevation profile and facts.
// Plan 3.0 shows the planned route (drawn in a mapping tool); Debrief's
// Summary shows the recorded track, with the planned route dashed under it
// as an overlay. Both work the same way, and each is saved to the API as soon
// as a file is picked, apart from the rest of the form. A line without
// elevations (a plan drawn in a mapping tool, say) gets them from the terrain
// tiles before it's saved; if that fails, the backend fills them in after the
// save, and the profile and climb follow once it has.

type Status = 'loading' | 'load-error' | 'ready' | 'saving'

const MI = 1609.344
const fmtFt = (m: number) => (Math.round((m * FT_PER_M) / 10) * 10).toLocaleString('en-US')

const ADD_LABEL: Record<RouteKind, string> = {
  planned: 'Add planned route map',
  recorded: 'Add recorded route map',
}

const LEGEND_LABEL: Record<RouteKind, string> = {
  planned: 'Planned route',
  recorded: 'Recorded track',
}

export default function RouteMapField({
  tripId,
  kind,
  overlay = null,
  onRouteChange,
}: {
  tripId: string
  kind: RouteKind
  // Another of the trip's routes, drawn dashed beneath this one.
  overlay?: TripRoute | null
  // Told about this route once it loads, and after each save or removal.
  onRouteChange?: (route: TripRoute | null) => void
}) {
  const [route, setRoute] = useState<TripRoute | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const report = useRef(onRouteChange)
  report.current = onRouteChange

  useEffect(() => {
    if (status === 'ready') report.current?.(route)
  }, [route, status])

  usePendingLookup(route, setRoute)

  useEffect(() => {
    let live = true
    setStatus('loading')
    api
      .getRoute(tripId, kind)
      .then((r) => {
        if (!live) return
        setRoute(r)
        setStatus('ready')
      })
      .catch(() => live && setStatus('load-error'))
    return () => {
      live = false
    }
  }, [tripId, kind, attempt])

  const chooseFile = () => fileInput.current?.click()

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Clear the input so picking the same file again still fires a change.
    e.target.value = ''
    if (!file) return
    setError(null)
    let geojson
    try {
      geojson = parseRouteFile(file.name, await file.text())
    } catch (err) {
      setError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read. Choose a GPX, KML, or GeoJSON file.')
      return
    }
    setStatus('saving')
    try {
      geojson = await withTerrainElevations(geojson)
      setRoute(await api.saveRoute(tripId, kind, { file_name: file.name, geojson }))
    } catch {
      setError('The route couldn’t be saved. Check your connection and try again.')
    } finally {
      setStatus('ready')
    }
  }

  async function remove() {
    setError(null)
    setStatus('saving')
    try {
      await api.deleteRoute(tripId, kind)
      setRoute(null)
    } catch {
      setError('The route couldn’t be removed. Try again.')
    } finally {
      setStatus('ready')
    }
  }

  const saving = status === 'saving'

  return (
    <div className="route-map">
      <input
        ref={fileInput}
        type="file"
        accept={ROUTE_FILE_ACCEPT}
        onChange={onFile}
        hidden
        aria-label={`${kind === 'planned' ? 'Planned' : 'Recorded'} route file (GPX, KML, or GeoJSON)`}
      />

      {status === 'loading' && <p className="help">Loading route map…</p>}

      {status === 'load-error' && (
        <p className="callout callout-error" role="alert">
          The route map couldn’t be loaded.{' '}
          <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}

      {(status === 'ready' || saving) && !route && (
        <div className="route-empty">
          <button type="button" className="btn btn-dashed btn-sm" onClick={chooseFile} disabled={saving}>
            <Icon name="plus" size={14} />
            {saving ? 'Saving route…' : ADD_LABEL[kind]}
          </button>
          <p className="help">A GPX, KML, or GeoJSON file. Waypoints show as labels on the map.</p>
        </div>
      )}

      {route && (
        <figure className="route-figure">
          <RouteMap geojson={route.geojson} overlay={overlay?.geojson} fitKey={`${route.updated_at}|${overlay?.updated_at ?? ''}`} />
          {overlay && (
            <p className="route-legend">
              <span>
                <i className="route-key" aria-hidden="true" />
                {LEGEND_LABEL[kind]}
              </span>
              <span>
                <i className="route-key route-key-overlay" aria-hidden="true" />
                {LEGEND_LABEL[overlay.kind]}
              </span>
            </p>
          )}
          <RouteDetails geojson={route.geojson} overlay={overlay?.geojson} lookup={route.elevation_lookup} />
          <figcaption className="route-file-row">
            <span className="route-file" title={route.file_name}>
              {route.file_name}
            </span>
            {saving ? (
              <span>Saving…</span>
            ) : (
              <>
                <button type="button" className="link-btn" onClick={chooseFile}>
                  Replace
                </button>
                <button type="button" className="link-btn" onClick={remove}>
                  Remove
                </button>
              </>
            )}
          </figcaption>
        </figure>
      )}

      {error && (
        <p className="callout callout-error" role="alert">
          {error}
        </p>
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
