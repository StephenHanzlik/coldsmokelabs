import { useEffect, useMemo, useState } from 'react'
import type { FeatureCollection, LineString } from 'geojson'
import type { GeoJSONSource, LngLatBoundsLike, Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { RouteGeoJSON, RouteLineFeature, RouteWaypointFeature } from '../api/types'
import { maplibregl } from '../map/maplibre'
import TopoMap, { FIT } from '../map/TopoMap'

// Read-only map of an imported route: the line in graphite over the topo map,
// a white square at the start, and the file's waypoints as labelled dots.
// An overlay route (the planned route under a recorded track, in Debrief) is
// drawn dashed in grey beneath it.

const INK = '#1c1f22'
const FIELD = '#8c9295'

const linesOf = (g: RouteGeoJSON) => g.features.filter((f): f is RouteLineFeature => f.geometry.type === 'LineString')

const lineCollection = (lines: RouteLineFeature[]): FeatureCollection<LineString> => ({
  type: 'FeatureCollection',
  features: lines.map((l) => ({ type: 'Feature', properties: {}, geometry: l.geometry })),
})

function boundsOf(coords: number[][]): LngLatBoundsLike | null {
  if (coords.length === 0) return null
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const [lon, lat] of coords) {
    w = Math.min(w, lon)
    e = Math.max(e, lon)
    s = Math.min(s, lat)
    n = Math.max(n, lat)
  }
  return [[w, s], [e, n]]
}

function addLineLayers(map: MapLibreMap) {
  const lineLayout = { 'line-join': 'round', 'line-cap': 'round' } as const
  map.addSource('overlay', { type: 'geojson', data: lineCollection([]) })
  map.addSource('route', { type: 'geojson', data: lineCollection([]) })
  map.addLayer({
    id: 'overlay-casing',
    type: 'line',
    source: 'overlay',
    layout: lineLayout,
    paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': 0.85 },
  })
  map.addLayer({
    id: 'overlay-line',
    type: 'line',
    source: 'overlay',
    layout: { 'line-join': 'round' },
    // Dash lengths are in line widths: 8px on, 7px off at 3px wide.
    paint: { 'line-color': FIELD, 'line-width': 3, 'line-dasharray': [8 / 3, 7 / 3] },
  })
  map.addLayer({
    id: 'route-casing',
    type: 'line',
    source: 'route',
    layout: lineLayout,
    paint: { 'line-color': '#fff', 'line-width': 7, 'line-opacity': 0.9 },
  })
  map.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    layout: lineLayout,
    paint: { 'line-color': INK, 'line-width': 3.5 },
  })
}

function waypointEl(name: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'route-wpt'
  const label = document.createElement('span')
  label.textContent = name
  el.append(label)
  return el
}

export default function RouteMap({ geojson, overlay, fitKey }: { geojson: RouteGeoJSON; overlay?: RouteGeoJSON | null; fitKey: string }) {
  const [map, setMap] = useState<MapLibreMap | null>(null)

  const { lines, overlayLines, waypoints, bounds } = useMemo(() => {
    const lines = linesOf(geojson)
    const overlayLines = overlay ? linesOf(overlay) : []
    const waypoints = geojson.features.filter((f): f is RouteWaypointFeature => f.geometry.type === 'Point')
    const bounds = boundsOf([
      ...lines.flatMap((l) => l.geometry.coordinates),
      ...overlayLines.flatMap((l) => l.geometry.coordinates),
      ...waypoints.map((w) => w.geometry.coordinates),
    ])
    return { lines, overlayLines, waypoints, bounds }
  }, [geojson, overlay])

  // Draw (and redraw) the lines and markers.
  useEffect(() => {
    if (!map) return
    if (!map.getSource('route')) addLineLayers(map)
    ;(map.getSource('route') as GeoJSONSource).setData(lineCollection(lines))
    ;(map.getSource('overlay') as GeoJSONSource).setData(lineCollection(overlayLines))

    const markers: Marker[] = []
    const start = lines[0]?.geometry.coordinates[0]
    if (start) {
      const el = document.createElement('div')
      el.className = 'route-start'
      markers.push(new maplibregl.Marker({ element: el }).setLngLat([start[0], start[1]]).addTo(map))
    }
    for (const w of waypoints) {
      const [lon, lat] = w.geometry.coordinates
      markers.push(new maplibregl.Marker({ element: waypointEl(w.properties.name) }).setLngLat([lon, lat]).addTo(map))
    }
    return () => markers.forEach((m) => m.remove())
  }, [map, lines, overlayLines, waypoints])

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
