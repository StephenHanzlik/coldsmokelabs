import { useEffect, useRef } from 'react'
import type { MapMouseEvent, Map as MapLibreMap, Marker } from 'maplibre-gl'
import { maplibregl } from './maplibre'

// The plan's turnaround point on the trip map: a solid pin labelled like the
// field record's (TURN · Second bench · 13:00). While `placing`, a click on
// the map puts it there; it can be dragged to move it whenever `onPlace` is
// given.

export interface TurnaroundPin {
  at: [number, number] // [lon, lat]
  /** The point's name and time, if the plan has them: "Second bench · 13:00". */
  title: string
}

export const TURNAROUND_CODE = 'TURN'

function fill(el: HTMLElement, title: string) {
  const label = document.createElement('span')
  const code = document.createElement('b')
  code.textContent = TURNAROUND_CODE
  label.append(code, ...(title ? [` · ${title}`] : []))
  el.replaceChildren(label)
  el.title = title ? `Turnaround: ${title}` : 'Turnaround'
}

export function useTurnaroundPin(
  map: MapLibreMap | null,
  pin: TurnaroundPin | null,
  placing: boolean,
  onPlace?: (at: [number, number]) => void,
) {
  const marker = useRef<Marker | null>(null)
  const onPlaceRef = useRef(onPlace)
  onPlaceRef.current = onPlace

  useEffect(() => {
    if (!map || !placing) return
    const click = (e: MapMouseEvent) => onPlaceRef.current?.([e.lngLat.lng, e.lngLat.lat])
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map, placing])

  const lon = pin?.at[0] ?? null
  const lat = pin?.at[1] ?? null
  const title = pin?.title ?? ''
  const draggable = !!onPlace
  useEffect(() => {
    if (!map || lon === null || lat === null) {
      marker.current?.remove()
      marker.current = null
      return
    }
    if (!marker.current) {
      const el = document.createElement('div')
      el.className = 'record-pin is-turnaround'
      const m = new maplibregl.Marker({ element: el, draggable }).setLngLat([lon, lat]).addTo(map)
      m.on('dragend', () => {
        const p = m.getLngLat()
        onPlaceRef.current?.([p.lng, p.lat])
      })
      marker.current = m
    }
    marker.current.setLngLat([lon, lat])
    marker.current.setDraggable(draggable)
    fill(marker.current.getElement(), title)
  }, [map, lon, lat, title, draggable])

  useEffect(
    () => () => {
      marker.current?.remove()
      marker.current = null
    },
    [map],
  )
}
