import { useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { MapArea, RouteGeoJSON } from '../api/types'
import TopoMap, { FIT, FIT_PINS, MapToggle } from '../map/TopoMap'
import { DEFAULT_CENTER, LatLon, usePickMarker } from '../map/PickMap'
import { boundsOf, routeParts, useRouteLayers } from '../map/useRouteLayers'
import { MapPin, useRecordPins } from '../map/useRecordPins'
import { DrawMode, useDrawAreas } from '../map/useDrawAreas'
import { TurnaroundPin, useTurnaroundPin } from '../map/useTurnaroundPin'

// One trip on one map, built up through the phases: the planned route, the
// recorded track once there is one (with the plan dashed beneath it), and the
// trip's own entries as labelled pins (see useRecordPins). With `pick`, a click
// places a point for the entry being written, shown as a graphite pin among
// the others. Plan adds its slopes to avoid (red areas) and its turnaround
// point; with `edit`, its tools draw and reshape the areas and place the
// turnaround.

export interface TripMapLayers {
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  pins: MapPin[]
  areas?: MapArea[]
  turnaround?: TurnaroundPin | null
}

/** What a click on Plan's map does: nothing special, draw an area, reshape areas, or place the turnaround. */
export type MapTool = 'off' | 'draw' | 'edit' | 'turnaround'

export interface TripMapEdit {
  tool: MapTool
  setTool: (tool: MapTool) => void
  onAreas: (areas: MapArea[]) => void
  onTurnaround: (at: [number, number]) => void
}

const NO_AREAS: MapArea[] = []
const drawMode = (tool: MapTool | undefined): DrawMode => (tool === 'draw' ? 'draw' : tool === 'edit' ? 'edit' : 'off')

export default function TripMap({
  layers,
  label,
  className = 'route-map-box',
  pick,
  edit,
  toggles,
}: {
  layers: TripMapLayers
  label: string
  className?: string
  pick?: { point: LatLon | null; onPick: (lat: number, lon: number) => void }
  edit?: TripMapEdit
  /** Toggles of the phase's own, in the map's row. */
  toggles?: MapToggle[]
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { planned, recorded, pins } = layers
  const areas = layers.areas ?? NO_AREAS
  const turnaround = layers.turnaround ?? null
  const main = recorded ?? planned
  const overlay = recorded ? planned : null
  useRouteLayers(map, main, overlay)
  useRecordPins(map, pins)
  usePickMarker(pick ? map : null, pick?.point ?? null, pick?.onPick ?? noop)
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

  // The routes and pins, which the view follows as they change...
  const recordBounds = useMemo(() => {
    const { lines, overlayLines, waypoints } = routeParts(main, overlay)
    return boundsOf([
      ...lines.flatMap((l) => l.geometry.coordinates),
      ...overlayLines.flatMap((l) => l.geometry.coordinates),
      ...waypoints.map((w) => w.geometry.coordinates),
      ...pins.map((p) => p.at),
    ])
  }, [main, overlay, pins])
  // ...and everything on the map, which it opens on. Areas and the turnaround
  // don't move the view as they change: it would jump while you draw.
  const bounds = useMemo(
    () =>
      boundsOf([
        ...(recordBounds ? (recordBounds as [[number, number], [number, number]]) : []),
        ...areas.flatMap((a) => a.rings[0] ?? []),
        ...(turnaround ? [turnaround.at] : []),
      ]),
    [recordBounds, areas, turnaround],
  )

  // Pins' labels run right of them, so leave room there.
  const fit = pins.length ? FIT_PINS : FIT

  // Opens on everything (and keeps it in view as the box settles); with
  // nothing yet, a picking map opens on the point being placed or the default
  // spot.
  const [opening] = useState(() => {
    const p = pick?.point
    return p ? { center: [p.lon, p.lat] as [number, number], zoom: 13 } : { center: DEFAULT_CENTER, zoom: 9 }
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
    <TopoMap
      className={`${pick || (edit && edit.tool !== 'off') ? 'is-pick ' : ''}${className}`}
      label={label}
      view={view}
      cooperative
      onReady={setMap}
      fit={fit}
      toggles={toggles}
    />
  )
}

function noop() {}

/** The keys under a trip map: its lines, and its pins when there are any. */
export function TripMapLegend({ layers }: { layers: TripMapLayers }) {
  const { planned, recorded, pins, areas, turnaround } = layers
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
    </p>
  )
}
