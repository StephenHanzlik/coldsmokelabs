import { useEffect, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { RouteGeoJSON } from '../api/types'
import TopoMap, { FIT, FIT_PINS } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { MapPin, useRecordPins } from '../map/useRecordPins'

// Read-only map of an imported route (see useRouteLayers for how it's drawn),
// fitted to the route and refitted when it's replaced, with the trip's
// placed entries as pins on it.

const NO_PINS: MapPin[] = []

export default function RouteMap({
  geojson,
  overlay,
  fitKey,
  pins = NO_PINS,
}: {
  geojson: RouteGeoJSON
  overlay?: RouteGeoJSON | null
  fitKey: string
  pins?: MapPin[]
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { bounds } = useRouteLayers(map, geojson, overlay)
  useRecordPins(map, pins)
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
