import { useEffect } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { EntryKind, FieldEntry } from '../api/records'
import { maplibregl } from './maplibre'
import { staggerLabels } from './pinStack'

// Draws a trip's own entries on its map, apart from the route files: each
// one with a point is a pin labelled with its code and headline (OBS-01 ·
// Whumpf in the trees). Observations are round, snow tests and profiles
// square. Pins close together on screen get their labels stacked in a
// column beside them (staggerLabels), each with a thin leader back to its
// dot. The route files stay as imported; these come from the entries
// themselves, so replacing a route keeps them, and each phase can add its own
// (Tour's field record now, Plan's stops and Reflect's decision points later).

export interface MapPin {
  id: string
  code: string
  title: string
  kind: EntryKind
  at: [number, number] // [lon, lat]
}

export const pinsOf = (record: FieldEntry[]): MapPin[] =>
  record.flatMap((e) => (e.point ? [{ id: e.id, code: e.code, title: e.title, kind: e.kind, at: e.point }] : []))

function pinEl(pin: MapPin): HTMLElement {
  const el = document.createElement('div')
  el.className = `record-pin is-${pin.kind}`
  el.title = `${pin.code}: ${pin.title}`
  const label = document.createElement('span')
  const code = document.createElement('b')
  code.textContent = pin.code
  label.append(code, ` · ${pin.title}`)
  el.append(label)
  return el
}

/**
 * Pins for the entries on the map. Clicks pass through to the map, so on a
 * picking map a new entry can go right beside an old one.
 */
export function useRecordPins(map: MapLibreMap | null, pins: MapPin[]) {
  useEffect(() => {
    if (!map) return
    const markers = pins.map((pin) => new maplibregl.Marker({ element: pinEl(pin) }).setLngLat(pin.at).addTo(map))
    // Restack whenever the pins' spacing on screen can change. Panning
    // moves them all together, so it doesn't.
    const restack = () => {
      const offsets = staggerLabels(pins.map((p) => map.project(p.at)), map.getContainer().clientHeight)
      markers.forEach((m, i) => {
        const { dx, dy, size } = offsets[i]
        const el = m.getElement()
        el.classList.toggle('is-stacked', size > 1)
        el.style.setProperty('--label-dx', `${dx}px`)
        el.style.setProperty('--label-dy', `${dy}px`)
      })
    }
    restack()
    const events = ['zoom', 'rotate', 'pitch', 'resize'] as const
    events.forEach((e) => map.on(e, restack))
    return () => {
      events.forEach((e) => map.off(e, restack))
      markers.forEach((m) => m.remove())
    }
  }, [map, pins])
}
