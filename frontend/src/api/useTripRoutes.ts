import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './client'
import { DRAWN_ROUTE_NAME, drawnRouteGeoJSON } from './drawnRoute'
import { RouteFileError, parseRouteFile } from './routeFile'
import type { RouteKind, TripRoute } from './types'
import { usePendingLookup } from './usePendingLookup'
import { withTerrainElevations } from '../map/terrainElevation'

// A trip's two route files, the planned route and the recorded GPS track,
// loaded together for the trip map, with adding (as soon as a file is picked)
// and removing. Plan, Ride, and Debrief each hold one of these. A line
// without elevations (a plan drawn in a mapping tool, say) gets them from the
// terrain tiles before it's saved; if that fails, the backend fills them in
// after the save, and the route is fetched again until it has. Plan can also
// save a planned route drawn on its map (saveDrawn).

export type RouteStatus = 'loading' | 'load-error' | 'ready'

export interface TripRoutes {
  planned: TripRoute | null
  recorded: TripRoute | null
  status: RouteStatus
  // The kind being saved or removed, if any.
  busy: RouteKind | null
  error: string | null
  add: (kind: RouteKind, file: File) => Promise<void>
  /** Saves a planned route drawn on the map, as drawn or reshaped. */
  saveDrawn: (points: [number, number][]) => Promise<void>
  remove: (kind: RouteKind) => Promise<void>
  retry: () => void
}

export const ROUTE_LABEL: Record<RouteKind, string> = {
  planned: 'Planned route',
  recorded: 'GPS track',
}

export function useTripRoutes(tripId: string): TripRoutes {
  const [routes, setRoutes] = useState<Record<RouteKind, TripRoute | null>>({ planned: null, recorded: null })
  const [status, setStatus] = useState<RouteStatus>('loading')
  const [busy, setBusy] = useState<RouteKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setStatus('loading')
    Promise.all([api.getRoute(tripId, 'planned'), api.getRoute(tripId, 'recorded')])
      .then(([planned, recorded]) => {
        if (!live) return
        setRoutes({ planned, recorded })
        setStatus('ready')
      })
      .catch(() => live && setStatus('load-error'))
    return () => {
      live = false
    }
  }, [tripId, attempt])

  const add = useCallback(
    async (kind: RouteKind, file: File) => {
      setError(null)
      let geojson
      try {
        geojson = parseRouteFile(file.name, await file.text())
      } catch (err) {
        setError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read. Choose a GPX, KML, or GeoJSON file.')
        return
      }
      setBusy(kind)
      try {
        geojson = await withTerrainElevations(geojson)
        const saved = await api.saveRoute(tripId, kind, { file_name: file.name, geojson })
        setRoutes((r) => ({ ...r, [kind]: saved }))
      } catch {
        setError(`The ${ROUTE_LABEL[kind].toLowerCase()} couldn’t be saved. Check your connection and try again.`)
      } finally {
        setBusy(null)
      }
    },
    [tripId],
  )

  // Each reshape saves; only the latest one's answer is kept.
  const drawnSave = useRef(0)
  const saveDrawn = useCallback(
    async (points: [number, number][]) => {
      const n = ++drawnSave.current
      setError(null)
      setBusy('planned')
      try {
        const geojson = await withTerrainElevations(drawnRouteGeoJSON(points))
        const saved = await api.saveRoute(tripId, 'planned', { file_name: DRAWN_ROUTE_NAME, geojson })
        if (n === drawnSave.current) setRoutes((r) => ({ ...r, planned: saved }))
      } catch {
        if (n === drawnSave.current) setError('The drawn route couldn’t be saved. Check your connection and try again.')
      } finally {
        if (n === drawnSave.current) setBusy(null)
      }
    },
    [tripId],
  )

  const remove = useCallback(
    async (kind: RouteKind) => {
      setError(null)
      setBusy(kind)
      try {
        await api.deleteRoute(tripId, kind)
        setRoutes((r) => ({ ...r, [kind]: null }))
      } catch {
        setError(`The ${ROUTE_LABEL[kind].toLowerCase()} couldn’t be removed. Try again.`)
      } finally {
        setBusy(null)
      }
    },
    [tripId],
  )

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  // Routes still having their elevations looked up by the backend.
  usePendingLookup(routes.planned, (r) => setRoutes((cur) => ({ ...cur, planned: r })))
  usePendingLookup(routes.recorded, (r) => setRoutes((cur) => ({ ...cur, recorded: r })))

  return { ...routes, status, busy, error, add, saveDrawn, remove, retry }
}

/** The routes a phase expects that the trip doesn't have yet. */
export const missingRoutes = (routes: TripRoutes, expects: RouteKind[]): RouteKind[] =>
  routes.status === 'ready' ? expects.filter((k) => !routes[k]) : []
