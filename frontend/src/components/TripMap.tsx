import { ReactNode, useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { MapArea, MapPoint, RouteGeoJSON } from '../api/types'
import { drawnPoints, drawnRouteGeoJSON } from '../api/drawnRoute'
import { LinePoint, useDrawLine } from '../map/useDrawLine'
import TopoMap, { FIT, FIT_PINS, MapToggle } from '../map/TopoMap'
import { DEFAULT_CENTER, DEFAULT_ZOOM, LatLon, usePickMarker } from '../map/PickMap'
import { boundsOf, routeParts, useRouteLayers } from '../map/useRouteLayers'
import { MapPin, useRecordPins } from '../map/useRecordPins'
import { DrawMode, useDrawAreas } from '../map/useDrawAreas'
import { TurnaroundPin, useTurnaroundPin } from '../map/useTurnaroundPin'
import { useCheckInPins } from '../map/useCheckInPins'
import { Rings, useDrawOutline } from '../map/useDrawOutline'

// One trip on one map, built up through the phases: the planned route, the
// recorded track once there is one (with the plan dashed beneath it), and the
// trip's own entries as labelled pins (see useRecordPins). With `pick`, a click
// places a point for the entry being written, shown as a graphite pin among
// the others. Plan adds its slopes to avoid (red areas), its turnaround
// point, and its check-ins (diamonds); with `edit`, its tools draw and
// reshape the areas, place the turnaround and check-ins, and draw or reshape
// the planned route itself when it was drawn here rather than imported.

export interface TripMapLayers {
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  pins: MapPin[]
  areas?: MapArea[]
  turnaround?: TurnaroundPin | null
  checkIns?: MapPoint[]
}

/**
 * What a click on Plan's map does: nothing special, draw an area, reshape
 * areas, place the turnaround, add a check-in, draw the planned route, or
 * reshape it.
 */
export type MapTool = 'off' | 'draw' | 'edit' | 'turnaround' | 'check-in' | 'line' | 'line-edit'

export interface TripMapEdit {
  tool: MapTool
  setTool: (tool: MapTool) => void
  onAreas: (areas: MapArea[]) => void
  onTurnaround: (at: [number, number]) => void
  /** The check-ins, after one is added or dragged. */
  onCheckIns?: (points: MapPoint[]) => void
  /** Saves the planned route as drawn, once it's finished and after each reshape. */
  onLine?: (points: LinePoint[]) => void
}

/** An avalanche's outline being drawn on Tour's entry map. */
export interface OutlineEdit {
  outline: Rings | null
  mode: DrawMode
  onChange: (outline: Rings) => void
  onFinish?: () => void
}

/** The route line being drawn, for the bar above the map. */
export interface LineDrawing {
  drawing: boolean
  canUndo: boolean
  undo: () => void
}

const NO_AREAS: MapArea[] = []
const NO_POINTS: MapPoint[] = []
const drawMode = (tool: MapTool | undefined): DrawMode => (tool === 'draw' ? 'draw' : tool === 'edit' ? 'edit' : 'off')
const lineMode = (tool: MapTool | undefined): DrawMode => (tool === 'line' ? 'draw' : tool === 'line-edit' ? 'edit' : 'off')
const sameLine = (a: LinePoint[] | null, b: LinePoint[] | null) => JSON.stringify(a) === JSON.stringify(b)

export default function TripMap({
  layers,
  label,
  className = 'route-map-box',
  pick,
  edit,
  toggles,
  bar,
  outline,
}: {
  layers: TripMapLayers
  label: string
  className?: string
  pick?: { point: LatLon | null; onPick: (lat: number, lon: number) => void }
  edit?: TripMapEdit
  /** Toggles of the phase's own, in the map's row. */
  toggles?: MapToggle[]
  /** Above the map, with the route line being drawn (Plan's tool bar). */
  bar?: (line: LineDrawing) => ReactNode
  /** An avalanche's outline, drawn and reshaped here (Tour). */
  outline?: OutlineEdit
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { recorded, pins } = layers
  const areas = layers.areas ?? NO_AREAS
  const turnaround = layers.turnaround ?? null
  const checkIns = layers.checkIns ?? NO_POINTS

  // A planned route drawn here: its points as saved, and as they move on the
  // map. The map follows the moving line, until the save catches up.
  const saved = useMemo(() => drawnPoints(layers.planned), [layers.planned])
  const [liveLine, setLiveLine] = useState<LinePoint[] | null>(saved)
  useEffect(() => setLiveLine(saved), [saved])
  const liveRoute = useMemo(() => (liveLine ? drawnRouteGeoJSON(liveLine) : null), [liveLine])
  const planned = liveRoute && !sameLine(liveLine, saved) ? liveRoute : layers.planned

  const main = recorded ?? planned
  const overlay = recorded ? planned : null
  useRouteLayers(map, main, overlay)
  // After the routes, so the points to drag sit on top of the line.
  const line = useDrawLine(
    edit?.onLine ? map : null,
    lineMode(edit?.tool),
    liveLine,
    setLiveLine,
    (points) => points && edit?.onLine?.(points),
    () => edit?.setTool('off'),
  )
  useRecordPins(map, pins)
  useDrawOutline(outline ? map : null, outline?.mode ?? 'off', outline?.outline ?? null, outline?.onChange ?? noop, outline?.onFinish)
  // While an outline is being drawn or reshaped, a click is its, not the point's.
  const outlining = !!outline && outline.mode !== 'off'
  usePickMarker(pick ? map : null, pick?.point ?? null, pick && !outlining ? pick.onPick : noop)
  // Drawing starts up only on a map that has areas or can draw them.
  useDrawAreas(areas.length > 0 || edit ? map : null, drawMode(edit?.tool), areas, edit?.onAreas ?? noop, () =>
    edit?.setTool('off'),
  )
  useTurnaroundPin(
    map,
    turnaround,
    edit?.tool === 'turnaround',
    edit
      ? (at) => {
          edit.onTurnaround(at)
          edit.setTool('off')
        }
      : undefined,
  )

  const onCheckIns = edit?.onCheckIns
  useCheckInPins(
    map,
    checkIns,
    edit?.tool === 'check-in',
    onCheckIns
      ? (at) => {
          onCheckIns([...checkIns, { id: crypto.randomUUID(), title: '', at }])
          edit?.setTool('off')
        }
      : undefined,
    onCheckIns ? (id, at) => onCheckIns(checkIns.map((p) => (p.id === id ? { ...p, at } : p))) : undefined,
  )

  // The routes and pins, which the view follows as they change...
  const drawnPlan = saved !== null || liveLine !== null
  const recordBounds = useMemo(() => {
    const { lines, overlayLines, waypoints } = routeParts(
      drawnPlan && !recorded ? null : main,
      drawnPlan ? null : overlay,
    )
    return boundsOf([
      ...lines.flatMap((l) => l.geometry.coordinates),
      ...overlayLines.flatMap((l) => l.geometry.coordinates),
      ...waypoints.map((w) => w.geometry.coordinates),
      ...pins.map((p) => p.at),
      ...pins.flatMap((p) => p.outline?.[0] ?? []),
    ])
  }, [main, overlay, pins, drawnPlan, recorded])
  // ...and everything on the map, which it opens on. Areas, the turnaround,
  // and a route drawn here don't move the view as they change: it would jump
  // while you draw.
  const bounds = useMemo(
    () =>
      boundsOf([
        ...(recordBounds ? (recordBounds as [[number, number], [number, number]]) : []),
        ...areas.flatMap((a) => a.rings[0] ?? []),
        ...(turnaround ? [turnaround.at] : []),
        ...checkIns.map((p) => p.at),
        ...(saved ?? []),
        ...(outline?.outline?.[0] ?? []),
      ]),
    [recordBounds, areas, turnaround, checkIns, saved, outline?.outline],
  )

  // Pins' labels run right of them, so leave room there.
  const fit = pins.length ? FIT_PINS : FIT

  // Opens on everything (and keeps it in view as the box settles); with
  // nothing yet, a picking map opens on the point being placed or the default
  // spot.
  const [opening] = useState(() => {
    const p = pick?.point
    return p ? { center: [p.lon, p.lat] as [number, number], zoom: 13 } : { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM }
  })
  const view = bounds ? { bounds } : opening

  // Take in new pins and replaced routes as they arrive.
  const boundsKey = JSON.stringify(recordBounds)
  const [fittedKey, setFittedKey] = useState(boundsKey)
  useEffect(() => {
    if (!map || boundsKey === fittedKey) return
    setFittedKey(boundsKey)
    if (bounds) map.fitBounds(bounds, { ...fit, duration: 600 })
  }, [map, boundsKey, fittedKey, bounds, fit])

  return (
    <>
      {bar?.(line)}
      <TopoMap
        className={`${pick || outlining || (edit && edit.tool !== 'off') ? 'is-pick ' : ''}${className}`}
        label={label}
        view={view}
        cooperative
        onReady={setMap}
        fit={fit}
        toggles={toggles}
      />
    </>
  )
}

function noop() {}

/** The keys under a trip map: its lines, and its pins when there are any. */
export function TripMapLegend({ layers }: { layers: TripMapLayers }) {
  const { planned, recorded, pins, areas, turnaround, checkIns } = layers
  const hasObs = pins.some((p) => p.kind === 'observation')
  const hasTests = pins.some((p) => p.kind === 'test' || p.kind === 'profile')
  return (
    <p className="route-legend">
      {recorded && (
        <span>
          <i className="route-key" aria-hidden="true" />
          Recorded track
        </span>
      )}
      {planned && (
        <span>
          <i className={`route-key${recorded ? ' route-key-overlay' : ''}`} aria-hidden="true" />
          Planned route
        </span>
      )}
      {hasObs && (
        <span>
          <i className="pin-key" aria-hidden="true" />
          Observation
        </span>
      )}
      {pins.some((p) => p.outline) && (
        <span>
          <i className="area-key area-key-avalanche" aria-hidden="true" />
          Avalanche
        </span>
      )}
      {hasTests && (
        <span>
          <i className="pin-key pin-key-test" aria-hidden="true" />
          Snow test or profile
        </span>
      )}
      {areas && areas.length > 0 && (
        <span>
          <i className="area-key" aria-hidden="true" />
          Slope to avoid
        </span>
      )}
      {turnaround && (
        <span>
          <i className="pin-key pin-key-turnaround" aria-hidden="true" />
          Turnaround
        </span>
      )}
      {checkIns && checkIns.length > 0 && (
        <span>
          <i className="pin-key pin-key-check-in" aria-hidden="true" />
          Check-in
        </span>
      )}
    </p>
  )
}
