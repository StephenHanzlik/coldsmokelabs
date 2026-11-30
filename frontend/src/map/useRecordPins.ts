import { useEffect } from 'react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { FeatureCollection, Polygon } from 'geojson'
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
  // An avalanche's outline, crown to toe, drawn under its pin.
  outline?: [number, number][][]
}

export const pinsOf = (record: FieldEntry[]): MapPin[] =>
  record.flatMap((e) =>
    e.point ? [{ id: e.id, code: e.code, title: e.title, kind: e.kind, at: e.point, ...(e.outline ? { outline: e.outline } : {}) }] : [],
  )

// Avalanches drawn in the field record: a thin red wash with a solid red
// edge, unlike the plan's grey hatched slopes to avoid. Under the routes, so
// the track stays readable across a slide.
const OUTLINE_SOURCE = 'record-outlines'
const OUTLINE_RED = '#a3321b'

const outlineData = (pins: MapPin[]): FeatureCollection<Polygon> => ({
  type: 'FeatureCollection',
  features: pins.flatMap((p) =>
    p.outline ? [{ type: 'Feature' as const, properties: { id: p.id }, geometry: { type: 'Polygon' as const, coordinates: p.outline } }] : [],
  ),
})

/** The avalanches' outlines on the map, kept in step with `pins`. */
export function useRecordOutlines(map: MapLibreMap | null, pins: MapPin[]) {
  useEffect(() => {
    if (!map) return
    const data = outlineData(pins)
    const source = map.getSource(OUTLINE_SOURCE) as GeoJSONSource | undefined
    if (source) {
      source.setData(data)
      return
    }
    if (!data.features.length) return
    const before = ['overlay-casing', 'route-casing'].find((id) => map.getLayer(id))
    map.addSource(OUTLINE_SOURCE, { type: 'geojson', data })
    map.addLayer({ id: `${OUTLINE_SOURCE}-fill`, type: 'fill', source: OUTLINE_SOURCE, paint: { 'fill-color': OUTLINE_RED, 'fill-opacity': 0.16 } }, before)
    map.addLayer(
      { id: `${OUTLINE_SOURCE}-edge`, type: 'line', source: OUTLINE_SOURCE, layout: { 'line-join': 'round' }, paint: { 'line-color': OUTLINE_RED, 'line-width': 1.6, 'line-opacity': 0.9 } },
      before,
    )
  }, [map, pins])

  useEffect(
    () => () => {
      if (!map) return
      try {
        for (const id of [`${OUTLINE_SOURCE}-edge`, `${OUTLINE_SOURCE}-fill`]) if (map.getLayer(id)) map.removeLayer(id)
        if (map.getSource(OUTLINE_SOURCE)) map.removeSource(OUTLINE_SOURCE)
      } catch {
        // The map may already be gone.
      }
    },
    [map],
  )
}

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
  useRecordOutlines(map, pins)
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
