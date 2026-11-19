import { useEffect, useRef } from 'react'
import type { MapMouseEvent, Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { MapPoint } from '../api/types'
import { maplibregl } from './maplibre'

// A plan's check-ins on a map: spots on the route where the group stops and
// looks again. Each is a white diamond with a graphite ring (the field
// record's pins are round and square, the turnaround solid), labelled as
// they are: CHK-01 · Top of the trees. While `placing`, a click on the map
// adds one; with `onMove`, each can be dragged.

export const CHECK_IN_PREFIX = 'CHK'

/** A check-in's code, by its place in the list: CHK-01, CHK-02, ... */
export const checkInCode = (i: number) => `${CHECK_IN_PREFIX}-${String(i + 1).padStart(2, '0')}`

function fill(el: HTMLElement, code: string, title: string) {
  const label = document.createElement('span')
  const b = document.createElement('b')
  b.textContent = code
  label.append(b, ...(title ? [` · ${title}`] : []))
  el.replaceChildren(label)
  el.title = title ? `Check-in ${code}: ${title}` : `Check-in ${code}`
}

export function useCheckInPins(
  map: MapLibreMap | null,
  points: MapPoint[],
  placing: boolean,
  onAdd?: (at: [number, number]) => void,
  onMove?: (id: string, at: [number, number]) => void,
) {
  const markers = useRef(new Map<string, Marker>())
  const onAddRef = useRef(onAdd)
  onAddRef.current = onAdd
  const onMoveRef = useRef(onMove)
  onMoveRef.current = onMove

  useEffect(() => {
    if (!map || !placing) return
    const click = (e: MapMouseEvent) => onAddRef.current?.([e.lngLat.lng, e.lngLat.lat])
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map, placing])

  const draggable = !!onMove
  useEffect(() => {
    const live = markers.current
    if (!map) {
      live.forEach((m) => m.remove())
      live.clear()
      return
    }
    const ids = new Set(points.map((p) => p.id))
    for (const [id, m] of live) {
      if (!ids.has(id)) {
        m.remove()
        live.delete(id)
      }
    }
    points.forEach((p, i) => {
      let m = live.get(p.id)
      if (!m) {
        const el = document.createElement('div')
        el.className = 'record-pin is-check-in'
        m = new maplibregl.Marker({ element: el, draggable }).setLngLat(p.at).addTo(map)
        const marker = m
        m.on('dragend', () => {
          const { lng, lat } = marker.getLngLat()
          onMoveRef.current?.(p.id, [lng, lat])
        })
        live.set(p.id, m)
      } else {
        const [lon, lat] = p.at
        const now = m.getLngLat()
        if (now.lng !== lon || now.lat !== lat) m.setLngLat(p.at)
        m.setDraggable(draggable)
      }
      fill(m.getElement(), checkInCode(i), p.title.trim())
    })
  }, [map, points, draggable])

  // The pins go with the map.
  useEffect(
    () => () => {
      markers.current.forEach((m) => m.remove())
      markers.current.clear()
    },
    [map],
  )
}
