import { useEffect, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { RouteGeoJSON } from '../api/types'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'

// Read-only map of an imported route (see useRouteLayers for how it's drawn),
// fitted to the route and refitted when it's replaced.

export default function RouteMap({ geojson, overlay, fitKey }: { geojson: RouteGeoJSON; overlay?: RouteGeoJSON | null; fitKey: string }) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const { bounds } = useRouteLayers(map, geojson, overlay)

  // Fit the route when it's replaced. The first fit happens as the map opens.
  const [fittedKey, setFittedKey] = useState(fitKey)
  useEffect(() => {
    if (!map || fitKey === fittedKey) return
    setFittedKey(fitKey)
    if (bounds) map.fitBounds(bounds, { ...FIT, duration: 0 })
  }, [map, fitKey, fittedKey, bounds])

  if (!bounds) return null
  return (
    <TopoMap
      className="route-map-box"
      label="Route map"
      view={{ bounds }}
      cooperative
      onReady={setMap}
    />
  )
}
