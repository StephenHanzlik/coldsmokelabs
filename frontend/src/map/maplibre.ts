// One place to import MapLibre from, so its CSS, worker, and the slope
// protocol are set up exactly once, before any map is made.
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre finds its worker relative to its own module URL, which Vite's
// dependency bundling moves; hand it a worker Vite has bundled instead.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { StyleSpecification } from 'maplibre-gl'
import {
  SLOPE_ATTRIBUTION,
  SLOPE_MAX_ZOOM,
  SLOPE_MIN_ZOOM,
  SLOPE_PROTOCOL,
  parseSlopeUrl,
  renderSlopeTile,
} from './slope'

maplibregl.setWorkerUrl(workerUrl)

maplibregl.addProtocol(SLOPE_PROTOCOL, async (params, abort) => {
  const [z, x, y] = parseSlopeUrl(params.url)
  return { data: await renderSlopeTile(z, x, y, abort.signal) }
})

export { maplibregl }

export const SLOPE_LAYER = 'slope'

/** Highest zoom the map allows; the topo tiles stop at 17 and are overzoomed one step. */
export const MAX_ZOOM = 18

// The base: OpenTopoMap, an outdoor topographic map (contours, hillshade,
// trails, huts, and peaks) from OpenStreetMap and SRTM data. No API key.
// Slope shading sits above it, hidden until toggled on; anything a page adds
// (routes, markers) goes above both.
export function topoStyle(slopeOn: boolean): StyleSpecification {
  return {
    version: 8,
    sources: {
      topo: {
        type: 'raster',
        tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
        tileSize: 256,
        maxzoom: 17,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>, SRTM · <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a> (CC-BY-SA)',
      },
      slope: {
        type: 'raster',
        tiles: [`${SLOPE_PROTOCOL}://{z}/{x}/{y}`],
        tileSize: 256,
        minzoom: SLOPE_MIN_ZOOM,
        maxzoom: SLOPE_MAX_ZOOM,
        attribution: SLOPE_ATTRIBUTION,
      },
    },
    layers: [
      { id: 'topo', type: 'raster', source: 'topo' },
      {
        id: SLOPE_LAYER,
        type: 'raster',
        source: 'slope',
        layout: { visibility: slopeOn ? 'visible' : 'none' },
        paint: { 'raster-opacity': 0.55, 'raster-fade-duration': 0 },
      },
    ],
  }
}
