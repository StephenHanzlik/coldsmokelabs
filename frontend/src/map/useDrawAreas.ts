import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { Polygon } from 'geojson'
import { TerraDraw, TerraDrawPolygonMode, TerraDrawRenderMode, TerraDrawSelectMode } from 'terra-draw'
import type { GeoJSONStoreFeatures } from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'
import type { MapArea } from '../api/types'
import { maplibregl } from './maplibre'

// Areas drawn on a map (slopes to avoid, avalanche paths), with Terra Draw.
// Draw adds corners with each click and closes on the first one; Edit
// selects an area to drag it, its corners, or the midpoints between them
// (adding a corner). Only areas drawn here are editable. The caller owns the
// areas (Plan keeps them in its draft, the map lab in this browser): the
// hook draws what it's given and reports each change. Each area is coded in
// order (AREA-01, AREA-02, ...) and labelled on the map like the field
// record's pins, with its name.

export type DrawMode = 'off' | 'draw' | 'edit'

const GREY = '#4a5056'
const INK = '#1c1f22'
// The fill is a pattern (below), so Terra Draw's own fill colour and opacity
// only matter where the pattern isn't loaded yet.
const FILL_OPACITY = 1
// A dashed grey edge, as light as the map's contours, marks where an area
// stops; the hatching carries the area itself.
const EDGE_WIDTH = 1.2
const EDGE_OPACITY = 0.9
/** Dashes in line widths: about 5 px on and 4 px off at EDGE_WIDTH. */
const EDGE_DASH = [4, 3.5]

// Hatching: a light grey wash with a thin dark line every HATCH_GAP px,
// drawn at twice the size for sharp lines on high-density screens. The
// lines stay level on screen as the map turns. `.area-key` in index.css
// repeats it for the lists' keys.
const HATCH_IMAGE = 'area-hatch'
const HATCH_GAP = 6
const HATCH_WASH = 'rgba(90, 96, 102, 0.18)'
const HATCH_LINE = 'rgba(40, 44, 48, 0.55)'

const POLYGON_STYLES = {
  fillColor: GREY,
  fillOpacity: FILL_OPACITY,
  outlineColor: GREY,
  outlineWidth: EDGE_WIDTH,
  outlineOpacity: EDGE_OPACITY,
  closingPointColor: '#ffffff',
  closingPointOutlineColor: GREY,
  closingPointWidth: 5,
  closingPointOutlineWidth: 2,
  coordinatePointColor: '#ffffff',
  coordinatePointOutlineColor: GREY,
  coordinatePointWidth: 4,
  coordinatePointOutlineWidth: 2,
} as const

const SELECT_STYLES = {
  selectedPolygonColor: GREY,
  selectedPolygonFillOpacity: FILL_OPACITY,
  selectedPolygonOutlineColor: INK,
  selectedPolygonOutlineWidth: 2.5,
  selectionPointColor: '#ffffff',
  selectionPointOutlineColor: INK,
  selectionPointWidth: 5,
  selectionPointOutlineWidth: 2,
  midPointColor: GREY,
  midPointOutlineColor: '#ffffff',
  midPointWidth: 3.5,
  midPointOutlineWidth: 1.5,
} as const

// Terra Draw has no dashes for polygon outlines, but draws them with one
// plain line layer, so they're set there.
const OUTLINE_LAYER = 'areas-polygon-outline'

const FILL_LAYER = 'areas-polygon'

function dashEdges(map: MapLibreMap) {
  if (!map.getLayer(OUTLINE_LAYER)) return
  map.setLayoutProperty(OUTLINE_LAYER, 'line-join', 'round')
  map.setPaintProperty(OUTLINE_LAYER, 'line-dasharray', EDGE_DASH)
}

/** Fills Terra Draw's polygon layer with the hatching. */
function hatchFill(map: MapLibreMap) {
  if (!map.getLayer(FILL_LAYER)) return
  if (!map.hasImage(HATCH_IMAGE)) {
    const ratio = 2
    const size = HATCH_GAP * ratio
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')
    if (!g) return
    g.fillStyle = HATCH_WASH
    g.fillRect(0, 0, size, size)
    g.fillStyle = HATCH_LINE
    g.fillRect(0, 0, size, ratio)
    map.addImage(HATCH_IMAGE, g.getImageData(0, 0, size, size), { pixelRatio: ratio })
  }
  map.setPaintProperty(FILL_LAYER, 'fill-pattern', HATCH_IMAGE)
}

// --- Geometry ----------------------------------------------------------------

const ACRE_M2 = 4046.8564224
const EARTH_R = 6378137
const RAD = Math.PI / 180

/** A ring's area on the sphere, in square metres. */
function ringAreaM2(ring: number[][]): number {
  let sum = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i]
    const [lon2, lat2] = ring[i + 1]
    sum += (lon2 - lon1) * RAD * (2 + Math.sin(lat1 * RAD) + Math.sin(lat2 * RAD))
  }
  return Math.abs((sum * EARTH_R * EARTH_R) / 2)
}

export function areaAcres(area: MapArea): number {
  const [outer, ...holes] = area.rings
  if (!outer) return 0
  return (ringAreaM2(outer) - holes.reduce((s, h) => s + ringAreaM2(h), 0)) / ACRE_M2
}

export const formatAcres = (acres: number) =>
  `${acres < 10 ? acres.toFixed(1) : Math.round(acres).toLocaleString('en-US')} ac`

/** Where a ring's label goes: its centroid (flat is fine at this size), or its corners' average if it has no area. */
function ringCenter(ring: number[][]): [number, number] {
  let a = 0, x = 0, y = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i]
    const [x1, y1] = ring[i + 1]
    const cross = x0 * y1 - x1 * y0
    a += cross
    x += (x0 + x1) * cross
    y += (y0 + y1) * cross
  }
  if (Math.abs(a) < 1e-12) {
    const n = Math.max(1, ring.length - 1)
    const sum = ring.slice(0, n).reduce(([sx, sy], [px, py]) => [sx + px, sy + py], [0, 0])
    return [sum[0] / n, sum[1] / n]
  }
  return [x / (3 * a), y / (3 * a)]
}

export const areaCode = (i: number) => `AREA-${String(i + 1).padStart(2, '0')}`

// --- Terra Draw's store and the caller's areas ---------------------------------

const toFeature = (area: MapArea): GeoJSONStoreFeatures => ({
  id: area.id,
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: area.rings },
  properties: { mode: 'polygon' },
})

/** The finished areas in Terra Draw's store (one being drawn isn't one yet). */
const drawnFeatures = (draw: TerraDraw) =>
  draw
    .getSnapshot()
    .filter((f) => f.geometry.type === 'Polygon' && f.properties.mode === 'polygon' && !f.properties.currentlyDrawing)

/**
 * The store's areas in the caller's order, named as the caller has them;
 * new ones go at the end.
 */
function readAreas(draw: TerraDraw, current: MapArea[]): MapArea[] {
  const byId = new Map(drawnFeatures(draw).map((f) => [String(f.id), f]))
  const rings = (id: string) => (byId.get(id)!.geometry as Polygon).coordinates as [number, number][][]
  const kept = current.filter((a) => byId.has(a.id)).map((a) => ({ ...a, rings: rings(a.id) }))
  const known = new Set(current.map((a) => a.id))
  const added = [...byId.keys()].filter((id) => !known.has(id)).map((id) => ({ id, title: '', rings: rings(id) }))
  return [...kept, ...added]
}

/**
 * Brings the store in line with the caller's areas when it removes or adds
 * one itself. Shapes change only on the map, so they aren't pushed back: a
 * state update landing mid-drag would otherwise pull a corner back a step.
 */
function reconcile(draw: TerraDraw, areas: MapArea[]) {
  const drawn = new Set(drawnFeatures(draw).map((f) => String(f.id)))
  const wanted = new Set(areas.map((a) => a.id))
  const gone = [...drawn].filter((id) => !wanted.has(id))
  if (gone.length) draw.removeFeatures(gone)
  const missing = areas.filter((a) => !drawn.has(a.id))
  if (missing.length) draw.addFeatures(missing.map(toFeature))
}

// --- Labels ------------------------------------------------------------------

/** The label card, as the field record's pins have: AREA-01 · Name. */
function fillLabel(el: HTMLElement, code: string, title: string) {
  const b = document.createElement('b')
  b.textContent = code
  el.replaceChildren(b, ...(title ? [` · ${title}`] : []))
  el.title = title ? `${code}: ${title}` : code
}

/** Labels on the areas, kept in step as they're drawn, dragged, and named. Clicks pass through to the map. */
function useAreaLabels(map: MapLibreMap | null, areas: MapArea[], selected: Set<string>) {
  const markers = useRef(new Map<string, Marker>())

  useEffect(() => {
    if (!map) return
    const live = markers.current
    const seen = new Set<string>()
    areas.forEach((area, i) => {
      if (!area.rings[0]) return
      seen.add(area.id)
      const center = ringCenter(area.rings[0])
      let marker = live.get(area.id)
      if (!marker) {
        const el = document.createElement('div')
        el.className = 'area-label'
        marker = new maplibregl.Marker({ element: el }).setLngLat(center).addTo(map)
        live.set(area.id, marker)
      }
      marker.setLngLat(center)
      fillLabel(marker.getElement(), areaCode(i), area.title)
      marker.getElement().classList.toggle('is-selected', selected.has(area.id))
    })
    for (const [id, marker] of live) {
      if (!seen.has(id)) {
        marker.remove()
        live.delete(id)
      }
    }
  }, [map, areas, selected])

  useEffect(
    () => () => {
      markers.current.forEach((m) => m.remove())
      markers.current.clear()
    },
    [map],
  )
}

// --- The hook ------------------------------------------------------------------

const NO_IDS = new Set<string>()

/**
 * Draws `areas` on the map and reports each change through `onChange`.
 * `onFinish` runs when an area is closed (Plan goes back to looking at the
 * map after each one). Pass a null map to draw nothing.
 */
export function useDrawAreas(
  map: MapLibreMap | null,
  mode: DrawMode,
  areas: MapArea[],
  onChange: (areas: MapArea[]) => void,
  onFinish?: () => void,
  /** Bump to redraw every area as given, shapes included (an undo). */
  reset = 0,
) {
  const drawRef = useRef<TerraDraw | null>(null)
  // Set while every area is redrawn for `reset`: the store is briefly empty,
  // which isn't a change to report.
  const syncing = useRef(false)
  const [drawing, setDrawing] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(NO_IDS)
  const latest = useRef({ areas, mode, onChange, onFinish })
  latest.current = { areas, mode, onChange, onFinish }

  useEffect(() => {
    if (!map) return
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({
        map,
        // Under the routes, so a line through an area stays readable.
        renderBelowLayerId: map.getLayer('overlay-casing') ? 'overlay-casing' : undefined,
        prefixId: 'areas',
      }),
      modes: [
        new TerraDrawPolygonMode({ styles: POLYGON_STYLES }),
        new TerraDrawSelectMode({
          flags: {
            polygon: {
              feature: {
                draggable: true,
                selfIntersectable: false,
                // A plain `midpoints: true` adds a corner on a click; dragging one would pan the map.
                coordinates: { draggable: true, midpoints: { draggable: true }, deletable: true },
              },
            },
          },
          styles: SELECT_STYLES,
        }),
        // Shows the areas without taking clicks, so the map works as usual.
        new TerraDrawRenderMode({ modeName: 'view', styles: {} }),
      ],
    })
    draw.start()
    dashEdges(map)
    hatchFill(map)
    const initial = latest.current.areas
    if (initial.length) draw.addFeatures(initial.map(toFeature))
    draw.setMode(modeName(latest.current.mode))

    // Tell the caller when the finished areas differ from what it has.
    const report = () => {
      const { areas: current, onChange: emit } = latest.current
      const next = readAreas(draw, current)
      if (JSON.stringify(next) !== JSON.stringify(current)) emit(next)
    }
    const selection = () =>
      setSelected(new Set(draw.getSnapshot().filter((f) => f.properties.selected).map((f) => String(f.id))))

    draw.on('change', (_ids, type) => {
      // An area being drawn is in the store before it's finished.
      setDrawing(draw.getModeState() === 'drawing')
      if (type !== 'styling' && !syncing.current) report()
    })
    draw.on('finish', () => {
      setDrawing(false)
      report()
      latest.current.onFinish?.()
    })
    draw.on('select', selection)
    draw.on('deselect', selection)
    drawRef.current = draw

    return () => {
      drawRef.current = null
      setSelected(NO_IDS)
      try {
        draw.stop()
      } catch {
        // The map may already be gone.
      }
    }
  }, [map])

  // The caller changed the areas itself (removed one, reloaded a draft).
  useEffect(() => {
    if (drawRef.current) reconcile(drawRef.current, areas)
  }, [areas, map])

  useEffect(() => {
    const draw = drawRef.current
    if (!draw || !reset) return
    syncing.current = true
    try {
      const ids = drawnFeatures(draw).map((f) => f.id!)
      if (ids.length) draw.removeFeatures(ids)
      const areas = latest.current.areas
      if (areas.length) draw.addFeatures(areas.map(toFeature))
    } finally {
      syncing.current = false
    }
  }, [reset])

  useEffect(() => {
    const draw = drawRef.current
    if (!draw) return
    draw.setMode(modeName(mode))
    setDrawing(false)
  }, [mode, map])

  useAreaLabels(map, areas, selected)

  return {
    /** An area has corners down but isn't closed yet. */
    drawing,
    /** The areas selected in Edit. */
    selected,
  }
}

const modeName = (m: DrawMode) => (m === 'draw' ? 'polygon' : m === 'edit' ? 'select' : 'view')
