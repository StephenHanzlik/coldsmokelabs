import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Polygon } from 'geojson'
import { TerraDraw, TerraDrawPolygonMode, TerraDrawRenderMode, TerraDrawSelectMode } from 'terra-draw'
import type { GeoJSONStoreFeatures } from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'
import type { DrawMode } from './useDrawAreas'

// One avalanche's outline, crown to toe, drawn on Tour's entry map with
// Terra Draw. Draw adds a corner with each click and closes on the first;
// drawing again replaces the outline once the new one is closed. Edit drags
// the outline, its corners, or the dots between them (adding a corner). The
// caller owns the outline: the hook draws what it's given and reports it
// when one is closed or an edit ends, not on every pointer move. Ids must be
// UUIDs, or Terra Draw drops the feature without an error.

const RED = '#a3321b'
const INK = '#1c1f22'

const POLYGON_STYLES = {
  fillColor: RED,
  fillOpacity: 0.16,
  outlineColor: RED,
  outlineWidth: 1.8,
  closingPointColor: '#ffffff',
  closingPointOutlineColor: RED,
  closingPointWidth: 5,
  closingPointOutlineWidth: 2,
  coordinatePointColor: '#ffffff',
  coordinatePointOutlineColor: RED,
  coordinatePointWidth: 4,
  coordinatePointOutlineWidth: 2,
} as const

const SELECT_STYLES = {
  selectedPolygonColor: RED,
  selectedPolygonFillOpacity: 0.16,
  selectedPolygonOutlineColor: INK,
  selectedPolygonOutlineWidth: 2.2,
  selectionPointColor: '#ffffff',
  selectionPointOutlineColor: INK,
  selectionPointWidth: 5,
  selectionPointOutlineWidth: 2,
  midPointColor: RED,
  midPointOutlineColor: '#ffffff',
  midPointWidth: 3.5,
  midPointOutlineWidth: 1.5,
} as const

export type Rings = [number, number][][]

const toFeature = (rings: Rings): GeoJSONStoreFeatures => ({
  id: crypto.randomUUID(),
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: rings },
  properties: { mode: 'polygon' },
})

const finished = (draw: TerraDraw) =>
  draw.getSnapshot().filter((f) => f.geometry.type === 'Polygon' && f.properties.mode === 'polygon' && !f.properties.currentlyDrawing)

const ringsOf = (f: GeoJSONStoreFeatures) => (f.geometry as Polygon).coordinates.map((r) => r.map(([lon, lat]) => [lon, lat] as [number, number]))

const same = (a: Rings | null, b: Rings | null) => JSON.stringify(a) === JSON.stringify(b)

const modeName = (m: DrawMode) => (m === 'draw' ? 'polygon' : m === 'edit' ? 'select' : 'view')

/**
 * Draws `outline` on the map and reports it through `onChange` when one is
 * closed or reshaped. `onFinish` runs after a new one is closed. Pass a null
 * map to draw nothing.
 */
export function useDrawOutline(
  map: MapLibreMap | null,
  mode: DrawMode,
  outline: Rings | null,
  onChange: (outline: Rings) => void,
  onFinish?: () => void,
) {
  const drawRef = useRef<TerraDraw | null>(null)
  const [drawing, setDrawing] = useState(false)
  const latest = useRef({ outline, mode, onChange, onFinish })
  latest.current = { outline, mode, onChange, onFinish }

  useEffect(() => {
    if (!map) return
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({
        map,
        renderBelowLayerId: map.getLayer('overlay-casing') ? 'overlay-casing' : map.getLayer('route-casing') ? 'route-casing' : undefined,
        prefixId: 'avalanche',
      }),
      modes: [
        new TerraDrawPolygonMode({ styles: POLYGON_STYLES }),
        new TerraDrawSelectMode({
          flags: {
            polygon: {
              feature: {
                draggable: true,
                selfIntersectable: false,
                coordinates: { draggable: true, midpoints: { draggable: true }, deletable: true },
              },
            },
          },
          styles: SELECT_STYLES,
        }),
        new TerraDrawRenderMode({ modeName: 'view', styles: {} }),
      ],
    })
    draw.start()
    const initial = latest.current.outline
    if (initial?.[0]?.length) draw.addFeatures([toFeature(initial)])
    draw.setMode(modeName(latest.current.mode))

    draw.on('change', () => setDrawing(draw.getModeState() === 'drawing'))
    draw.on('finish', (id, context) => {
      setDrawing(false)
      if (context.action === 'draw') {
        // The new outline replaces the old.
        const old = finished(draw).filter((f) => f.id !== id).map((f) => f.id!)
        if (old.length) draw.removeFeatures(old)
      }
      const f = finished(draw).find((x) => x.id === id) ?? finished(draw)[0]
      if (f) {
        const rings = ringsOf(f)
        if (!same(rings, latest.current.outline)) latest.current.onChange(rings)
      }
      if (context.action === 'draw') latest.current.onFinish?.()
    })
    // Edit keeps the outline's corners showing: there's only the one.
    draw.on('deselect', () => {
      if (latest.current.mode !== 'edit') return
      setTimeout(() => {
        const d = drawRef.current
        const id = d ? finished(d)[0]?.id : undefined
        if (d && id !== undefined && latest.current.mode === 'edit') d.selectFeature(id)
      }, 0)
    })
    drawRef.current = draw

    return () => {
      drawRef.current = null
      try {
        draw.stop()
      } catch {
        // The map may already be gone.
      }
    }
  }, [map])

  // The caller cleared the outline, or loaded another (an entry to edit).
  useEffect(() => {
    const draw = drawRef.current
    if (!draw) return
    const current = finished(draw)
    const have = current.length ? ringsOf(current[0]) : null
    if (same(have, outline)) return
    if (current.length) draw.removeFeatures(current.map((f) => f.id!))
    if (outline?.[0]?.length) draw.addFeatures([toFeature(outline)])
  }, [outline, map])

  useEffect(() => {
    const draw = drawRef.current
    if (!draw) return
    draw.setMode(modeName(mode))
    setDrawing(false)
    const id = finished(draw)[0]?.id
    if (mode === 'edit' && id !== undefined) draw.selectFeature(id)
  }, [mode, map])

  return { drawing }
}
