import { useEffect, useRef } from 'react'
import type { MapMouseEvent, Map as MapLibreMap, Marker } from 'maplibre-gl'
import { maplibregl } from './maplibre'

// Picking a point on a map: click it, and a graphite pin marks the spot. Used
// by the trip map under Ride's Where fields and by the Conditions page's map.

// Roughly Berthoud Pass, CO: solid NWS coverage, backcountry-relevant.
export const DEFAULT_CENTER: [number, number] = [-105.7756, 39.7975] // [lon, lat]
// How close a trip map with nothing on it opens: a few miles across, close
// enough to read the contours and start drawing. The trip's state and region
// will pick the spot instead, eventually.
export const DEFAULT_ZOOM = 13

export interface LatLon {
  lat: number
  lon: number
}

/** Clicking the map picks a point; a graphite pin marks it, and a point picked elsewhere is brought into view. */
export function usePickMarker(map: MapLibreMap | null, point: LatLon | null, onPick: (lat: number, lon: number) => void) {
  const marker = useRef<Marker | null>(null)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick

  useEffect(() => {
    if (!map) return
    const click = (e: MapMouseEvent) => onPickRef.current(e.lngLat.lat, e.lngLat.lng)
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map])

  // Keep the pin on the point, and bring a point from elsewhere (a device
  // location) into view.
  const lat = point?.lat ?? null
  const lon = point?.lon ?? null
  useEffect(() => {
    if (!map) return
    if (lat === null || lon === null) {
      marker.current?.remove()
      marker.current = null
      return
    }
    const at: [number, number] = [lon, lat]
    if (!marker.current) marker.current = new maplibregl.Marker({ color: '#1c1f22' }).setLngLat(at).addTo(map)
    else marker.current.setLngLat(at)
    if (!map.getBounds().contains(at)) map.easeTo({ center: at, zoom: Math.max(map.getZoom(), 13) })
  }, [map, lat, lon])

  useEffect(
    () => () => {
      marker.current?.remove()
      marker.current = null
    },
    [map],
  )
}
