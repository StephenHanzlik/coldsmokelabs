import { useEffect, useRef } from 'react'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, ImageSource, Map as MapLibreMap, MapLayerMouseEvent, MapMouseEvent, Marker } from 'maplibre-gl'
import type { FitGrid, Ring } from '../api/observer'
import { maplibregl } from './maplibre'

// The Observer mockup's map layers: an event's release (REL, a crimson
// outline), its observed runout (OBS, a dashed blue outline), and a run's
// simulated runout (SIM, an orange outline), with the fit between OBS and
// SIM as a grid image under them: where both agree (graphite), what the run
// missed (blue, the observed colour), and where it overshot (orange, the
// run's colour). Without the fit, SIM is a translucent orange fill.

export const REL_COLOR = '#b3261e'
export const OBS_COLOR = '#2f6aa3'
export const SIM_COLOR = '#e07b12'
const INK = '#1c1f22'

// Fit cells, RGBA.
const FIT_RGBA: Record<number, [number, number, number, number]> = {
  1: [28, 31, 34, 92],
  2: [47, 106, 163, 120],
  3: [239, 138, 20, 130],
  // Start cells: a stipple in the release's crimson, every other cell, so it reads apart from the fit's fills.
  4: [179, 38, 30, 105],
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const poly = (ring: Ring | null): FeatureCollection =>
  ring && ring.length > 3 ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] } : EMPTY

// A blank 1 px image, for a fit image source with nothing to show.
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

function fitImage(grid: FitGrid): string {
  const c = document.createElement('canvas')
  c.width = grid.cols
  c.height = grid.rows
  const ctx = c.getContext('2d')
  if (!ctx) return BLANK
  const img = ctx.createImageData(grid.cols, grid.rows)
  for (let j = 0; j < grid.rows; j++) {
    // Rows run south to north; the image runs north to south.
    const row = grid.rows - 1 - j
    for (let i = 0; i < grid.cols; i++) {
      const v = grid.cells[j * grid.cols + i]
      if (!v || (v === 4 && (i + j) % 2)) continue
      const k = (row * grid.cols + i) * 4
      const [r, g, b, a] = FIT_RGBA[v]
      img.data[k] = r
      img.data[k + 1] = g
      img.data[k + 2] = b
      img.data[k + 3] = a
    }
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL()
}

const corners = (g: FitGrid | null): [[number, number], [number, number], [number, number], [number, number]] =>
  g
    ? [
        [g.sw[0], g.ne[1]],
        [g.ne[0], g.ne[1]],
        [g.ne[0], g.sw[1]],
        [g.sw[0], g.sw[1]],
      ]
    : [
        [0, 0.0001],
        [0.0001, 0.0001],
        [0.0001, 0],
        [0, 0],
      ]

function addLayers(map: MapLibreMap) {
  for (const id of ['ob-rel', 'ob-obs', 'ob-sim', 'ob-draft', 'ob-handles']) map.addSource(id, { type: 'geojson', data: EMPTY })
  map.addSource('ob-fit', { type: 'image', url: BLANK, coordinates: corners(null) })
  map.addSource('ob-mask', { type: 'image', url: BLANK, coordinates: corners(null) })
  const under = map.getLayer('route-casing') ? 'route-casing' : undefined
  map.addLayer({ id: 'ob-mask', type: 'raster', source: 'ob-mask', paint: { 'raster-opacity': 1, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, under)
  map.addLayer({ id: 'ob-fit', type: 'raster', source: 'ob-fit', paint: { 'raster-opacity': 1, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, under)
  map.addLayer({ id: 'ob-sim-fill', type: 'fill', source: 'ob-sim', paint: { 'fill-color': SIM_COLOR, 'fill-opacity': 0.28 } }, under)
  map.addLayer({ id: 'ob-rel-fill', type: 'fill', source: 'ob-rel', paint: { 'fill-color': REL_COLOR, 'fill-opacity': 0.12 } }, under)
  map.addLayer({ id: 'ob-sim-line', type: 'line', source: 'ob-sim', layout: { 'line-join': 'round' }, paint: { 'line-color': SIM_COLOR, 'line-width': 1.75 } }, under)
  map.addLayer({ id: 'ob-obs-casing', type: 'line', source: 'ob-obs', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.8 } }, under)
  map.addLayer({ id: 'ob-obs-line', type: 'line', source: 'ob-obs', layout: { 'line-join': 'round' }, paint: { 'line-color': OBS_COLOR, 'line-width': 2.25, 'line-dasharray': [2.2, 1.4] } }, under)
  map.addLayer({ id: 'ob-rel-casing', type: 'line', source: 'ob-rel', layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4.5, 'line-opacity': 0.8 } }, under)
  map.addLayer({ id: 'ob-rel-line', type: 'line', source: 'ob-rel', layout: { 'line-join': 'round' }, paint: { 'line-color': REL_COLOR, 'line-width': 2.5 } }, under)
  map.addLayer({ id: 'ob-draft-line', type: 'line', source: 'ob-draft', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': INK, 'line-width': 1.5, 'line-dasharray': [2, 1.5] } })
  map.addLayer({
    id: 'ob-draft-points',
    type: 'circle',
    source: 'ob-draft',
    filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': ['case', ['get', 'first'], 6, 4], 'circle-color': '#ffffff', 'circle-stroke-color': INK, 'circle-stroke-width': 2 },
  })
  map.addLayer({
    id: 'ob-handles',
    type: 'circle',
    source: 'ob-handles',
    paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': INK, 'circle-stroke-width': 1.75 },
  })
}

const ensure = (map: MapLibreMap) => {
  if (!map.getSource('ob-rel')) addLayers(map)
}

export interface LayerState {
  rel: Ring | null
  obs: Ring | null
  sim: Ring | null
  grid: FitGrid | null
  showFit: boolean
  showSim: boolean
  showRel: boolean
  showObs: boolean
  // Vertex's start cells around the release.
  mask?: FitGrid | null
  showMask?: boolean
}

export function useObserverLayers(map: MapLibreMap | null, s: LayerState) {
  useEffect(() => {
    if (!map) return
    ensure(map)
    ;(map.getSource('ob-rel') as GeoJSONSource).setData(s.showRel ? poly(s.rel) : EMPTY)
    ;(map.getSource('ob-obs') as GeoJSONSource).setData(s.showObs ? poly(s.obs) : EMPTY)
    ;(map.getSource('ob-sim') as GeoJSONSource).setData(s.showSim ? poly(s.sim) : EMPTY)
    map.setPaintProperty('ob-sim-fill', 'fill-opacity', s.showFit && s.grid ? 0 : 0.28)
  }, [map, s.rel, s.obs, s.sim, s.showRel, s.showObs, s.showSim, s.showFit, s.grid])

  useEffect(() => {
    if (!map) return
    ensure(map)
    const src = map.getSource('ob-fit') as ImageSource
    const on = s.showFit && s.showSim && s.grid
    src.updateImage({ url: on && s.grid ? fitImage(s.grid) : BLANK, coordinates: corners(on ? s.grid : null) })
  }, [map, s.grid, s.showFit, s.showSim])

  useEffect(() => {
    if (!map) return
    ensure(map)
    const src = map.getSource('ob-mask') as ImageSource
    const m = s.showMask ? (s.mask ?? null) : null
    src.updateImage({ url: m ? fitImage(m) : BLANK, coordinates: corners(m) })
  }, [map, s.mask, s.showMask])
}

export type PolyKind = 'rel' | 'obs'
export type PolyTool = { kind: PolyKind; mode: 'draw' | 'edit' } | null

const HANDLES = 36

/**
 * Drawing and reshaping one outline. Draw: each click adds a corner; a click
 * on the first corner, a double-click, or Enter closes it; Escape takes back
 * the last corner. Edit: drag a handle to reshape the outline; the corners
 * near it follow, so a dense outline reshapes smoothly.
 */
export function usePolygonTool(map: MapLibreMap | null, tool: PolyTool, ring: Ring | null, onDone: (kind: PolyKind, ring: Ring) => void) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const ringRef = useRef(ring)
  ringRef.current = ring

  // Draw.
  useEffect(() => {
    if (!map || tool?.mode !== 'draw') return
    ensure(map)
    const kind = tool.kind
    const pts: [number, number][] = []
    let hover: [number, number] | null = null
    const draft = map.getSource('ob-draft') as GeoJSONSource
    const redraw = () => {
      const line = hover ? [...pts, hover] : pts
      draft.setData({
        type: 'FeatureCollection',
        features: [
          ...(line.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } }] : []),
          ...pts.map((p, i) => ({ type: 'Feature' as const, properties: { first: i === 0 }, geometry: { type: 'Point' as const, coordinates: p } })),
        ],
      })
    }
    const finish = () => {
      if (pts.length < 3) return
      doneRef.current(kind, [...pts, pts[0]])
    }
    const nearFirst = (e: MapMouseEvent) => {
      if (pts.length < 3) return false
      const a = map.project(pts[0])
      return Math.hypot(a.x - e.point.x, a.y - e.point.y) < 10
    }
    const onClick = (e: MapMouseEvent) => {
      if (nearFirst(e)) return finish()
      pts.push([Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))])
      redraw()
    }
    const onMove = (e: MapMouseEvent) => {
      hover = [e.lngLat.lng, e.lngLat.lat]
      map.getCanvas().style.cursor = nearFirst(e) ? 'pointer' : 'crosshair'
      redraw()
    }
    const onDbl = (e: MapMouseEvent) => {
      e.preventDefault()
      // The double-click's two clicks added the same corner twice.
      pts.pop()
      finish()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pts.pop()
        redraw()
      } else if (e.key === 'Enter') finish()
    }
    map.doubleClickZoom.disable()
    map.getCanvas().style.cursor = 'crosshair'
    map.on('click', onClick)
    map.on('mousemove', onMove)
    map.on('dblclick', onDbl)
    window.addEventListener('keydown', onKey)
    return () => {
      map.off('click', onClick)
      map.off('mousemove', onMove)
      map.off('dblclick', onDbl)
      window.removeEventListener('keydown', onKey)
      map.doubleClickZoom.enable()
      map.getCanvas().style.cursor = ''
      draft.setData(EMPTY)
    }
  }, [map, tool?.mode, tool?.kind])

  // Edit.
  const kind = tool?.mode === 'edit' ? tool.kind : null
  useEffect(() => {
    if (!map || !kind) return
    ensure(map)
    const handles = map.getSource('ob-handles') as GeoJSONSource
    const src = map.getSource(kind === 'rel' ? 'ob-rel' : 'ob-obs') as GeoJSONSource
    let work: [number, number][] = (ringRef.current ?? []).slice(0, -1).map((p) => [p[0], p[1]])
    if (work.length < 3) return
    const every = Math.max(1, Math.ceil(work.length / HANDLES))
    const show = () =>
      handles.setData({
        type: 'FeatureCollection',
        features: work
          .map((p, i) => ({ p, i }))
          .filter(({ i }) => i % every === 0)
          .map(({ p, i }) => ({ type: 'Feature' as const, properties: { i }, geometry: { type: 'Point' as const, coordinates: p } })),
      })
    show()
    let drag: { i: number; from: [number, number]; base: [number, number][] } | null = null
    const onDown = (e: MapLayerMouseEvent) => {
      const f = e.features?.[0]
      if (!f) return
      e.preventDefault()
      const i = Number(f.properties?.i)
      drag = { i, from: [e.lngLat.lng, e.lngLat.lat], base: work.map((p) => [p[0], p[1]]) }
      map.dragPan.disable()
    }
    const onMove = (e: MapMouseEvent) => {
      if (!drag) return
      const dx = e.lngLat.lng - drag.from[0]
      const dy = e.lngLat.lat - drag.from[1]
      const n = drag.base.length
      const reach = every * 1.5
      work = drag.base.map((p, j) => {
        const d = Math.min(Math.abs(j - drag!.i), n - Math.abs(j - drag!.i))
        const w = d > reach ? 0 : Math.cos((d / reach) * (Math.PI / 2)) ** 2
        return [p[0] + dx * w, p[1] + dy * w]
      })
      src.setData(poly([...work, work[0]]))
      show()
    }
    const onUp = () => {
      if (!drag) return
      drag = null
      map.dragPan.enable()
      doneRef.current(kind, [...work, work[0]].map(([a, b]) => [Number(a.toFixed(6)), Number(b.toFixed(6))]))
    }
    const enter = () => (map.getCanvas().style.cursor = 'move')
    const leave = () => (map.getCanvas().style.cursor = drag ? 'move' : '')
    map.on('mousedown', 'ob-handles', onDown)
    map.on('mouseenter', 'ob-handles', enter)
    map.on('mouseleave', 'ob-handles', leave)
    map.on('mousemove', onMove)
    map.on('mouseup', onUp)
    return () => {
      map.off('mousedown', 'ob-handles', onDown)
      map.off('mouseenter', 'ob-handles', enter)
      map.off('mouseleave', 'ob-handles', leave)
      map.off('mousemove', onMove)
      map.off('mouseup', onUp)
      map.dragPan.enable()
      map.getCanvas().style.cursor = ''
      handles.setData(EMPTY)
    }
    // Only a new tool restarts the edit; the ring it ends with comes back through onDone.
  }, [map, kind])
}

export interface EventPin {
  id: string
  code: string
  label: string
  at: [number, number]
}

/** The Dataset map's events: a white pin with its code, the selected one graphite. */
export function useEventPins(map: MapLibreMap | null, pins: EventPin[], selected: string | null, onPick: (id: string) => void) {
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const markers = useRef<Map<string, { m: Marker; el: HTMLButtonElement }>>(new Map())
  const key = pins.map((p) => p.id).join(',')
  useEffect(() => {
    if (!map) return
    const made = markers.current
    for (const p of pins) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'ob-pin'
      el.setAttribute('aria-label', `${p.code}, ${p.label}`)
      el.innerHTML = `<i aria-hidden="true"></i><span>${p.code}</span>`
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        pickRef.current(p.id)
      })
      const m = new maplibregl.Marker({ element: el, anchor: 'left', offset: [-7, 0] }).setLngLat(p.at).addTo(map)
      made.set(p.id, { m, el })
    }
    return () => {
      for (const { m } of made.values()) m.remove()
      made.clear()
    }
  }, [map, key])
  useEffect(() => {
    for (const [id, { el }] of markers.current) el.classList.toggle('is-on', id === selected)
  }, [selected, key, map])
}
