import { useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { RouteGeoJSON } from '../api/types'
import TopoMap, { FIT, FIT_PINS } from '../map/TopoMap'
import { DEFAULT_CENTER, LatLon, usePickMarker } from '../map/PickMap'
import { boundsOf, routeParts, useRouteLayers } from '../map/useRouteLayers'
import { MapPin, useRecordPins } from '../map/useRecordPins'

// One trip on one map, built up through the phases: the planned route, the
// recorded track once there is one (with the plan dashed beneath it), and the
// trip's own entries as labelled pins (see useRecordPins). With `pick`, a click
// places a point for the entry being written, shown as a graphite pin among
// the others.

export interface TripMapLayers {
  planned: RouteGeoJSON | null
  recorded: RouteGeoJSON | null
  pins: MapPin[]
}

export default function TripMap({
  layers,
  label,
  className = 'route-map-box',
  pick,
}: {
  layers: TripMapLayers
  label: string
  className?: string
  pick?: { point: LatLon | null; onPick: (lat: number, lon: number) => void }
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { planned, recorded, pins } = layers
  const main = recorded ?? planned
  const overlay = recorded ? planned : null
  useRouteLayers(map, main, overlay)
  useRecordPins(map, pins)
  usePickMarker(pick ? map : null, pick?.point ?? null, pick?.onPick ?? noop)

  // Everything on the map, so the view takes in the route and every pin.
  const bounds = useMemo(() => {
    const { lines, overlayLines, waypoints } = routeParts(main, overlay)
    return boundsOf([
      ...lines.flatMap((l) => l.geometry.coordinates),
      ...overlayLines.flatMap((l) => l.geometry.coordinates),
      ...waypoints.map((w) => w.geometry.coordinates),
      ...pins.map((p) => p.at),
    ])
  }, [main, overlay, pins])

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
  const boundsKey = JSON.stringify(bounds)
  const [fittedKey, setFittedKey] = useState(boundsKey)
  useEffect(() => {
    if (!map || boundsKey === fittedKey) return
    setFittedKey(boundsKey)
    if (bounds) map.fitBounds(bounds, { ...fit, duration: 600 })
  }, [map, boundsKey, fittedKey, bounds, fit])

  return (
    <TopoMap
      className={`${pick ? 'is-pick ' : ''}${className}`}
      label={label}
      view={view}
      cooperative
      onReady={setMap}
      fit={fit}
    />
  )
}

function noop() {}

/** The keys under a trip map: its lines, and its pins when there are any. */
export function TripMapLegend({ layers }: { layers: TripMapLayers }) {
  const { planned, recorded, pins } = layers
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
    </p>
  )
}
