import { useEffect, useRef, useState } from 'react'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { FeatureCollection, LineString, Point } from 'geojson'
import {
  TerraDraw,
  TerraDrawLineStringMode,
  TerraDrawModeUndoRedo,
  TerraDrawRenderMode,
  TerraDrawSelectMode,
  TerraDrawUndoRedoKeyboardShortcuts,
} from 'terra-draw'
import type { GeoJSONStoreFeatures } from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'
import type { DrawMode } from './useDrawAreas'

// A route line drawn by hand, with Terra Draw (a proof of concept in the map
// lab). Draw adds a point with each click and finishes on a double-click, a
// click on the last point, Enter, or the caller's Finish (`finish`), which
// touch screens need: a tap on the last point is easy to miss. Escape takes
// back the last point, as Undo point does. Edit drags a point, drags the dot
// between two points (adding one there), or right-clicks a point to remove
// it. There's one line: drawing another replaces it once it's finished.
//
// The finished line isn't drawn by Terra Draw at all, only its points while
// editing: the caller draws it as a route (useRouteLayers), so it looks
// exactly like an imported plan. The caller owns the line, a 2D [lon, lat]
// list: the hook reports it on every change (for the map, cheap) and again
// when a line is finished or an edit ends (for elevations and storage, which
// shouldn't run on every pointer move).

export type LinePoint = [number, number]

const INK = '#1c1f22'

const LINE_STYLES = {
  // Only a line still being drawn shows; a finished one is the caller's to draw.
  lineStringColor: INK,
  lineStringWidth: 2.5,
  lineStringOpacity: (f: GeoJSONStoreFeatures) => (f.properties.currentlyDrawing ? 0.85 : 0),
  coordinatePointColor: '#ffffff',
  coordinatePointOutlineColor: INK,
  coordinatePointWidth: 3,
  coordinatePointOutlineWidth: 1.5,
  closingPointColor: '#ffffff',
  closingPointOutlineColor: INK,
  closingPointWidth: 4,
  closingPointOutlineWidth: 2,
} as const

const SELECT_STYLES = {
  selectedLineStringColor: INK,
  selectedLineStringWidth: 3.5,
  selectedLineStringOpacity: 0,
  selectionPointColor: '#ffffff',
  selectionPointOutlineColor: INK,
  selectionPointWidth: 4,
  selectionPointOutlineWidth: 1.5,
  midPointColor: INK,
  midPointOutlineColor: '#ffffff',
  midPointOpacity: 0.7,
  midPointWidth: 2.5,
  midPointOutlineWidth: 1,
} as const

// Terra Draw shows a dot only on the last point, and only from the second
// point on. Before that, the line is the first point and the point that
// follows the pointer: on a desktop it follows the mouse out from the first
// point, but a tap moves no pointer, so nothing showed. This dot marks the
// first point until the second is down, styled as Terra Draw's end dot.
const START_SOURCE = 'line-start'

const startData = (at: LinePoint | null): FeatureCollection<Point> => ({
  type: 'FeatureCollection',
  features: at ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: {} }] : [],
})

function addStartDot(map: MapLibreMap) {
  if (map.getSource(START_SOURCE)) return
  map.addSource(START_SOURCE, { type: 'geojson', data: startData(null) })
  map.addLayer({
    id: START_SOURCE,
    type: 'circle',
    source: START_SOURCE,
    paint: {
      'circle-radius': LINE_STYLES.closingPointWidth,
      'circle-color': LINE_STYLES.closingPointColor,
      'circle-stroke-color': LINE_STYLES.closingPointOutlineColor,
      'circle-stroke-width': LINE_STYLES.closingPointOutlineWidth,
    },
  })
}

function removeStartDot(map: MapLibreMap) {
  if (map.getLayer(START_SOURCE)) map.removeLayer(START_SOURCE)
  if (map.getSource(START_SOURCE)) map.removeSource(START_SOURCE)
}

// Terra Draw only takes UUIDs as ids, so each line gets a fresh one.
const toFeature = (line: LinePoint[]): GeoJSONStoreFeatures => ({
  id: crypto.randomUUID(),
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: line },
  properties: { mode: 'linestring' },
})

const lineFeatures = (draw: TerraDraw) =>
  draw.getSnapshot().filter((f) => f.geometry.type === 'LineString' && f.properties.mode === 'linestring')

const coordsOf = (f: GeoJSONStoreFeatures) =>
  (f.geometry as LineString).coordinates.map(([lon, lat]) => [lon, lat] as LinePoint)

const same = (a: LinePoint[] | null, b: LinePoint[] | null) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Draws and edits `line` on the map. `onChange` gets the line as it moves,
 * `onCommit` once a line is finished or an edit ends, `onFinish` after a new
 * line is finished (the map lab switches to Edit). Pass a null map to draw
 * nothing. A shape the caller changes isn't pushed back onto the map while
 * it may be mid-drag; bump `reset` to replace it outright (an undo).
 */
export function useDrawLine(
  map: MapLibreMap | null,
  mode: DrawMode,
  line: LinePoint[] | null,
  onChange: (line: LinePoint[] | null) => void,
  onCommit: (line: LinePoint[] | null) => void,
  onFinish?: () => void,
  reset = 0,
) {
  const drawRef = useRef<TerraDraw | null>(null)
  // Set while the caller's own line is put on the map or taken off it: Terra
  // Draw reports those as changes too, and removing a selected line first
  // removes its handles, while the line is still there to report back.
  const syncing = useRef(false)
  const [drawing, setDrawing] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canFinish, setCanFinish] = useState(false)
  const lineModeRef = useRef<TerraDrawLineStringMode | null>(null)
  const latest = useRef({ line, mode, onChange, onCommit, onFinish })
  latest.current = { line, mode, onChange, onCommit, onFinish }

  useEffect(() => {
    if (!map) return
    const coarse = !!window.matchMedia?.('(pointer: coarse)').matches
    const lineMode = new TerraDrawLineStringMode({
      styles: LINE_STYLES,
      // Escape takes back a point (below), so Terra Draw's own cancel key is off.
      keyEvents: { cancel: null, finish: 'Enter' },
      // A click this close (px) to the last point finishes the line. Terra
      // Draw's 40 px ended lines when a point was only placed nearby; this
      // still catches a double-click or a click on the end dot. A finger
      // needs more room to hit the dot.
      pointerDistance: coarse ? 16 : 6,
    })
    lineModeRef.current = lineMode
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map, prefixId: 'line' }),
      modes: [
        lineMode,
        new TerraDrawSelectMode({
          flags: {
            linestring: {
              feature: { draggable: false, coordinates: { draggable: true, midpoints: { draggable: true }, deletable: true } },
            },
          },
          styles: SELECT_STYLES,
        }),
        new TerraDrawRenderMode({ modeName: 'view', styles: {} }),
      ],
      // Undo takes back the last point while drawing (Cmd-Z or Ctrl-Z too).
      undoRedo: { modeLevel: new TerraDrawModeUndoRedo(), keyboardShortcuts: new TerraDrawUndoRedoKeyboardShortcuts() },
    })
    draw.start()
    // Added after Terra Draw's layers, so the dot sits on top of them.
    addStartDot(map)
    let startAt: LinePoint | null = null
    const showStart = (at: LinePoint | null) => {
      if (same(at && [at], startAt && [startAt])) return
      startAt = at
      ;(map.getSource(START_SOURCE) as GeoJSONSource | undefined)?.setData(startData(at))
    }
    const initial = latest.current.line
    if (initial && initial.length >= 2) draw.addFeatures([toFeature(initial)])
    draw.setMode(modeName(latest.current.mode))

    /** The finished line: the one not being drawn (a new one replaces the old once it's done). */
    const finished = () => {
      const lines = lineFeatures(draw).filter((f) => !f.properties.currentlyDrawing)
      return lines.length ? coordsOf(lines[lines.length - 1]) : null
    }
    const emit = () => {
      const next = finished()
      if (!same(next, latest.current.line)) latest.current.onChange(next)
    }

    // Terra Draw reports a new line before it marks itself drawing and
    // records the point for undo, so the drawing state is read once the
    // click is done. A mouse moves after a click and reported again anyway;
    // a tap doesn't, which left the first point with no dot on a phone.
    let pending = false
    const readDrawing = () => {
      pending = false
      if (drawRef.current !== draw) return
      const isDrawing = draw.getModeState() === 'drawing'
      setDrawing(isDrawing)
      setCanUndo(isDrawing && draw.canUndo())
      // The line being drawn ends in the point that follows the pointer, so
      // two placed points make three positions.
      const current = lineFeatures(draw).find((f) => f.properties.currentlyDrawing)
      const coords = current ? coordsOf(current) : []
      setCanFinish(isDrawing && coords.length >= 3)
      showStart(isDrawing && coords.length === 2 ? coords[0] : null)
    }

    draw.on('change', (_ids, type) => {
      if (!pending) {
        pending = true
        queueMicrotask(readDrawing)
      }
      if (type !== 'styling' && !syncing.current) emit()
    })
    draw.on('finish', (id, context) => {
      setDrawing(false)
      setCanUndo(false)
      setCanFinish(false)
      showStart(null)
      if (context.action === 'draw') {
        // The new line replaces the old.
        const old = lineFeatures(draw).filter((f) => f.id !== id).map((f) => f.id!)
        if (old.length) draw.removeFeatures(old)
      }
      const next = finished()
      latest.current.onChange(next)
      latest.current.onCommit(next)
      if (context.action === 'draw') latest.current.onFinish?.()
    })
    // Edit keeps the one line's points showing: a click elsewhere on the map
    // would hide them, though the hint still says to drag them.
    draw.on('deselect', () => {
      if (latest.current.mode !== 'edit') return
      setTimeout(() => {
        const d = drawRef.current
        const id = d ? lineFeatures(d)[0]?.id : undefined
        if (d && id !== undefined && latest.current.mode === 'edit') d.selectFeature(id)
      }, 0)
    })
    drawRef.current = draw

    // Escape takes back the last point put down; past the first, nothing is left.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || draw.getModeState() !== 'drawing') return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      e.preventDefault()
      draw.undo()
    }
    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('keydown', onKey)
      drawRef.current = null
      lineModeRef.current = null
      try {
        draw.stop()
        removeStartDot(map)
      } catch {
        // The map may already be gone.
      }
    }
  }, [map])

  // The caller changed the line itself (cleared it, or loaded it).
  useEffect(() => {
    const draw = drawRef.current
    if (!draw) return
    const current = lineFeatures(draw).filter((f) => !f.properties.currentlyDrawing)
    const have = current.length ? coordsOf(current[current.length - 1]) : null
    if (same(have, line)) return
    syncing.current = true
    try {
      if (!line) {
        if (current.length) draw.removeFeatures(current.map((f) => f.id!))
      } else if (!have) {
        draw.addFeatures([toFeature(line)])
      }
    } finally {
      syncing.current = false
    }
    // A shape that differs is mid-edit on the map; pushing it back would pull the point back a step.
  }, [line, map])

  // The caller replaced the line outright: show its shape, even over a different one.
  useEffect(() => {
    const draw = drawRef.current
    if (!draw || !reset) return
    const current = lineFeatures(draw).filter((f) => !f.properties.currentlyDrawing)
    const next = latest.current.line
    syncing.current = true
    try {
      if (current.length) draw.removeFeatures(current.map((f) => f.id!))
      if (next && next.length >= 2) {
        const f = toFeature(next)
        draw.addFeatures([f])
        if (latest.current.mode === 'edit') draw.selectFeature(f.id!)
      }
    } finally {
      syncing.current = false
    }
  }, [reset])

  useEffect(() => {
    const draw = drawRef.current
    if (!draw) return
    draw.setMode(modeName(mode))
    setDrawing(false)
    setCanUndo(false)
    setCanFinish(false)
    // Edit shows the line's points straight away, as there's only one.
    const id = lineFeatures(draw)[0]?.id
    if (mode === 'edit' && id !== undefined) draw.selectFeature(id)
  }, [mode, map])

  return {
    /** A line has points down but isn't finished yet. */
    drawing,
    /** There's a point to take back. */
    canUndo,
    undo: () => drawRef.current?.undo(),
    /** The line has two points or more, so it can be finished. */
    canFinish,
    /** Finishes the line being drawn, as Enter does. */
    finish: () => key('Enter'),
    /** Drops the line being drawn; a finished line stays. */
    cancel: () => lineModeRef.current?.cleanUp(),
  }

  // Terra Draw finishes only from its key, so the Finish button presses it.
  function key(k: string) {
    lineModeRef.current?.onKeyUp({ key: k, heldKeys: [], preventDefault: () => {} })
  }
}

const modeName = (m: DrawMode) => (m === 'draw' ? 'linestring' : m === 'edit' ? 'select' : 'view')
