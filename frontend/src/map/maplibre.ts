// One place to import MapLibre from, so its CSS, worker, and the slope
// protocol are set up exactly once, before any map is made.
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre finds its worker relative to its own module URL, which Vite's
// dependency bundling moves; hand it a worker Vite has bundled instead.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { StyleSpecification } from 'maplibre-gl'
import {
  DEM_MAX_ZOOM,
  DEM_TILES,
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
export const TERRAIN_SOURCE = 'dem'

/** Highest zoom the map allows; the topo tiles stop at 17 and are overzoomed one step. */
export const MAX_ZOOM = 18

// The base: OpenTopoMap, an outdoor topographic map (contours, hillshade,
// trails, huts, and peaks) from OpenStreetMap and SRTM data. No API key.
// Slope shading sits above it, hidden until toggled on; anything a page adds
// (routes, markers) goes above both. The `dem` source is for 3D terrain,
// which drapes all of it over the ground when turned on; the sky only shows
// once the map is tilted.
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
      [TERRAIN_SOURCE]: {
        type: 'raster-dem',
        tiles: [DEM_TILES],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: DEM_MAX_ZOOM,
        attribution: SLOPE_ATTRIBUTION,
      },
    },
    sky: {
      'sky-color': '#9cc3e4',
      'horizon-color': '#eef2f3',
      'fog-color': '#eef2f3',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.8,
      // Fog from about halfway out: distant ground is drawn from coarse tiles
      // (OpenTopoMap's brown low-zoom tint, no slope shading), so fade it.
      'fog-ground-blend': 0.5,
      'atmosphere-blend': 0,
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
