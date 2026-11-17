import { useEffect, useRef, useState } from 'react'
import type { FeatureCollection, Point } from 'geojson'
import type { GeoJSONSource, LayerSpecification, MapLayerMouseEvent, Map as MapLibreMap, Popup } from 'maplibre-gl'
import { ApiError } from '../api/client'
import type { BBox } from '../api/types'
import { maplibregl } from './maplibre'
import type { StationProps } from './conditionLayers'
import { SNOTEL_LABEL_OFFSET_EM, SNOTEL_MARKER_IMAGE, addSnotelImage } from './snotelMarkers'

// Fetching and drawing the Conditions map's station layers: SNOTEL and state
// DOT road weather. Each follows the map's view, fetching again (debounced)
// when it settles, and keeps showing what it has while the next view loads.

const INK = '#1c1f22'
const MUTED = '#5c6267'
const BOLD = ['Noto Sans Bold']

export interface MapView {
  bbox: BBox
  zoom: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r3 = (v: number) => Math.round(v * 1000) / 1000

/** The map's view, once it has settled after a move. */
export function useMapView(map: MapLibreMap | null): MapView | null {
  const [view, setView] = useState<MapView | null>(null)
  useEffect(() => {
    if (!map) {
      setView(null)
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () => {
      const b = map.getBounds()
      // Tilted in 3D the bounds reach the horizon; keep them on the globe.
      const w = clamp(b.getWest(), -180, 179.9)
      const e = clamp(b.getEast(), w + 0.001, 180)
      const s = clamp(b.getSouth(), -85, 84.9)
      const n = clamp(b.getNorth(), s + 0.001, 85)
      setView({ bbox: [r3(w), r3(s), r3(e), r3(n)], zoom: map.getZoom() })
    }
    const settle = () => {
      clearTimeout(timer)
      timer = setTimeout(read, 350)
    }
    read()
    map.on('moveend', settle)
    return () => {
      clearTimeout(timer)
      map.off('moveend', settle)
    }
  }, [map])
  return view
}

export type LayerStatus = 'off' | 'zoom' | 'loading' | 'ready' | 'error'

export interface LayerData<T> {
  data: T | null
  status: LayerStatus
  error: string | null
}

/**
 * A layer's data for the current view: nothing while it's off or zoomed out
 * past minZoom, and a 422 (the view is too big) reads as "zoom in" too.
 */
export function useLayerData<T>(
  on: boolean,
  view: MapView | null,
  minZoom: number,
  load: (bbox: BBox, signal: AbortSignal) => Promise<T>,
): LayerData<T> {
  const [state, setState] = useState<LayerData<T>>({ data: null, status: 'off', error: null })
  const loadRef = useRef(load)
  loadRef.current = load
  const key = view ? view.bbox.join(',') : ''
  const zoomedOut = !view || view.zoom < minZoom

  useEffect(() => {
    if (!on) {
      setState({ data: null, status: 'off', error: null })
      return
    }
    if (zoomedOut || !view) {
      setState({ data: null, status: 'zoom', error: null })
      return
    }
    const ctl = new AbortController()
    setState((s) => ({ ...s, status: 'loading', error: null }))
    loadRef.current(view.bbox, ctl.signal).then(
      (data) => {
        if (!ctl.signal.aborted) setState({ data, status: 'ready', error: null })
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return
        if (e instanceof ApiError && e.status === 422) setState({ data: null, status: 'zoom', error: null })
        else setState((s) => ({ data: s.data, status: 'error', error: e instanceof Error ? e.message : String(e) }))
      },
    )
    return () => ctl.abort()
    // `view` is read through key and zoomedOut.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, zoomedOut])

  return state
}

const empty = (): FeatureCollection<Point, StationProps> => ({ type: 'FeatureCollection', features: [] })

const setVisible = (map: MapLibreMap, ids: string[], on: boolean) => {
  for (const id of ids) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
  }
}

/** A station marker drawn as an image: a rounded square, for road weather. */
function squareImage(fill: string): ImageData {
  const ratio = 2
  const size = 14 * ratio
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const inset = 1.5 * ratio
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.roundRect(0, 0, size, size, 3 * ratio)
  ctx.fill()
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.roundRect(inset, inset, size - inset * 2, size - inset * 2, 2 * ratio)
  ctx.fill()
  return ctx.getImageData(0, 0, size, size)
}

export type StationKind = 'snotel' | 'road'

export const STATION_COLOURS: Record<StationKind, string> = {
  snotel: '#24507a',
  road: '#4a5258',
}

export const stationLayerIds = (kind: StationKind) => [`cx-${kind}-mark`, `cx-${kind}-label`]

function addStationLayers(map: MapLibreMap, kind: StationKind) {
  const source = `cx-${kind}`
  const [markId, labelId] = stationLayerIds(kind)
  const faded = ['case', ['get', 'stale'], 0.45, 1]
  map.addSource(source, { type: 'geojson', data: empty() })
  let mark: LayerSpecification
  if (kind === 'snotel') {
    // A snow-blue dot with a white flake (snotelMarkers.ts).
    addSnotelImage(map)
    mark = {
      id: markId,
      type: 'symbol',
      source,
      layout: { 'icon-image': SNOTEL_MARKER_IMAGE, 'icon-allow-overlap': true },
      paint: { 'icon-opacity': faded as never },
    }
  } else {
    if (!map.hasImage('cx-road-square')) map.addImage('cx-road-square', squareImage(STATION_COLOURS.road), { pixelRatio: 2 })
    mark = {
      id: markId,
      type: 'symbol',
      source,
      layout: { 'icon-image': 'cx-road-square', 'icon-allow-overlap': true },
      paint: { 'icon-opacity': faded as never },
    }
  }
  map.addLayer(mark)
  map.addLayer({
    id: labelId,
    type: 'symbol',
    source,
    minzoom: 8,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': BOLD,
      'text-size': 11,
      'text-anchor': 'left',
      // Clear of the mark: the flake dot is wider than the road square.
      'text-offset': [kind === 'snotel' ? SNOTEL_LABEL_OFFSET_EM : 0.85, 0],
      'text-optional': true,
    },
    paint: {
      'text-color': ['case', ['get', 'stale'], MUTED, INK] as never,
      'text-halo-color': '#fff',
      'text-halo-width': 1.5,
    },
  })
}

/**
 * Draws one kind of station, and opens a popup (built by `popup`, from the
 * station's id) when one is clicked. Null features clear the layer.
 */
export function useStationLayer(
  map: MapLibreMap | null,
  kind: StationKind,
  features: FeatureCollection<Point, StationProps> | null,
  popup: (id: string) => HTMLElement | null,
) {
  const popupRef = useRef(popup)
  popupRef.current = popup

  useEffect(() => {
    if (!map) return
    if (!map.getSource(`cx-${kind}`)) addStationLayers(map, kind)
    ;(map.getSource(`cx-${kind}`) as GeoJSONSource).setData(features ?? empty())
    setVisible(map, stationLayerIds(kind), !!features)
  }, [map, kind, features])


  useEffect(() => {
    if (!map) return
    const [markId] = stationLayerIds(kind)
    let open: Popup | null = null
    const click = (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id
      const el = typeof id === 'string' ? popupRef.current(id) : null
      if (!el) return
      open?.remove()
      open = new maplibregl.Popup({ className: 'cx-popup', maxWidth: '280px', offset: 10 })
        .setLngLat(e.lngLat)
        .setDOMContent(el)
        .addTo(map)
    }
    const enter = () => (map.getCanvas().style.cursor = 'pointer')
    const leave = () => (map.getCanvas().style.cursor = '')
    map.on('click', markId, click)
    map.on('mouseenter', markId, enter)
    map.on('mouseleave', markId, leave)
    return () => {
      open?.remove()
      map.off('click', markId, click)
      map.off('mouseenter', markId, enter)
      map.off('mouseleave', markId, leave)
    }
  }, [map, kind])
}

/** Whether a click at this point landed on a station, so the page can leave it to the popup. */
export function stationAt(map: MapLibreMap, lat: number, lon: number): boolean {
  const layers = (['snotel', 'road'] as const).map((k) => stationLayerIds(k)[0]).filter((id) => map.getLayer(id))
  if (!layers.length) return false
  const p = map.project([lon, lat])
  // A few pixels of slack: the marks are small.
  const box: [[number, number], [number, number]] = [
    [p.x - 4, p.y - 4],
    [p.x + 4, p.y + 4],
  ]
  return map.queryRenderedFeatures(box, { layers }).length > 0
}
