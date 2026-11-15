import { CSSProperties, useEffect, useRef, useState } from 'react'
import type { MapMouseEvent, Map as MapLibreMap, Marker } from 'maplibre-gl'
import { maplibregl } from './maplibre'
import TopoMap from './TopoMap'

// A topo map you click to pick a point, with a graphite pin on it. Used by
// Ride's "Where" fields; the Weather page uses usePickMarker on its own map.

// Roughly Berthoud Pass, CO: solid NWS coverage, backcountry-relevant.
export const DEFAULT_CENTER: [number, number] = [-105.7756, 39.7975] // [lon, lat]

export interface LatLon {
  lat: number
  lon: number
}

export default function PickMap({
  point,
  onPick,
  label,
  zoom,
  className,
  style,
}: {
  point: LatLon | null
  onPick: (lat: number, lon: number) => void
  label: string
  /** Opening zoom when there's no point yet; a point opens at 13. */
  zoom: number
  className?: string
  style?: CSSProperties
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  usePickMarker(map, point, onPick)
  const [view] = useState(() =>
    point ? { center: [point.lon, point.lat] as [number, number], zoom: 13 } : { center: DEFAULT_CENTER, zoom },
  )

  return <TopoMap view={view} onReady={setMap} label={label} className={`is-pick ${className ?? ''}`} style={style} />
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
