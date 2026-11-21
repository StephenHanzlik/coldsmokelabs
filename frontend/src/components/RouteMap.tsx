import { useEffect, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { MapArea, MapPoint, RouteGeoJSON } from '../api/types'
import TopoMap, { FIT, FIT_PINS } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { MapPin, useRecordPins } from '../map/useRecordPins'
import { useDrawAreas } from '../map/useDrawAreas'
import { TurnaroundPin, useTurnaroundPin } from '../map/useTurnaroundPin'
import { useCheckInPins } from '../map/useCheckInPins'

// Read-only map of an imported route (see useRouteLayers for how it's drawn),
// fitted to the route and refitted when it's replaced, with the trip's
// placed entries as pins on it, and the plan's slopes to avoid, turnaround,
// and check-ins, none of which can be changed here.

const NO_PINS: MapPin[] = []
const NO_AREAS: MapArea[] = []
const NO_POINTS: MapPoint[] = []
const noop = () => {}

export default function RouteMap({
  geojson,
  overlay,
  fitKey,
  pins = NO_PINS,
  areas = NO_AREAS,
  turnaround = null,
  checkIns = NO_POINTS,
}: {
  geojson: RouteGeoJSON
  overlay?: RouteGeoJSON | null
  fitKey: string
  pins?: MapPin[]
  areas?: MapArea[]
  turnaround?: TurnaroundPin | null
  checkIns?: MapPoint[]
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { bounds } = useRouteLayers(map, geojson, overlay)
  useRecordPins(map, pins)
  // Terra Draw starts up only on a map with areas to show.
  useDrawAreas(areas.length > 0 ? map : null, 'off', areas, noop)
  useTurnaroundPin(map, turnaround, false)
  useCheckInPins(map, checkIns, false)
  const fit = pins.length ? FIT_PINS : FIT

  // Fit the route when it's replaced. The first fit happens as the map opens.
  const [fittedKey, setFittedKey] = useState(fitKey)
  useEffect(() => {
    if (!map || fitKey === fittedKey) return
    setFittedKey(fitKey)
    if (bounds) map.fitBounds(bounds, { ...fit, duration: 0 })
  }, [map, fitKey, fittedKey, bounds, fit])

  if (!bounds) return null
  return (
    <TopoMap
      className="route-map-box"
      label="Route map"
      view={{ bounds }}
      cooperative
      onReady={setMap}
      fit={fit}
    />
  )
}
