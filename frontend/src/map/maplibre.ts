// One place to import MapLibre from, so its CSS, worker, and the slope
// protocol are set up exactly once, before any map is made.
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre finds its worker relative to its own module URL, which Vite's
// dependency bundling moves; hand it a worker Vite has bundled instead.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import mlcontour from 'maplibre-contour'
import { FT_PER_M } from '../api/routeFile'
import { CONTOUR_COLORS, OPENFREEMAP_GLYPHS, winterOverLayers, winterSources, winterUnderLayers } from './winterStyle'
import {
  DEM_MAX_ZOOM,
  DEM_TILES,
  TERRAIN_ATTRIBUTION,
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
export const IMAGERY_LAYER = 'imagery'

// Satellite: the USGS National Map's orthoimagery, public domain and keyless,
// for the whole US (Alaska too). It's mostly summer aerial photography, so it
// shows what the Winter sheet can't: how thick the trees are, open slopes,
// and the trimlines of old avalanche paths.
export const IMAGERY_TILES =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
const IMAGERY_ATTRIBUTION =
  '<a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noreferrer">USGS The National Map</a>'

/** Highest zoom the map allows; the topo tiles stop at 17 and are overzoomed one step. */
export const MAX_ZOOM = 18

/** What a map shows. Every map is Winter with all its layers unless a page (the Conditions page's lab) asks otherwise. */
export interface MapLab {
  basemap: 'topo' | 'winter'
  /** Winter only: blue-grey hillshade from the elevation tiles. */
  hillshade: boolean
  /** Winter only: contour lines in feet, generated from the elevation tiles. */
  contours: boolean
  /** Winter only: place, peak, water, and road names. */
  labels: boolean
  slopeOpacity: number
  /** 3D relief scale; 1 is true scale. */
  exaggeration: number
}

export const DEFAULT_LAB: MapLab = {
  basemap: 'winter',
  hillshade: true,
  contours: true,
  labels: true,
  slopeOpacity: 0.55,
  exaggeration: 1,
}

// Contour lines come from the same elevation tiles, cut into vector tiles in
// a worker. Thresholds are in feet: [minor, major] interval per zoom.
const demSource = new mlcontour.DemSource({
  url: DEM_TILES,
  encoding: 'terrarium',
  maxzoom: DEM_MAX_ZOOM,
  worker: true,
})
demSource.setupMaplibre(maplibregl)
const CONTOUR_TILES = demSource.contourProtocolUrl({
  multiplier: FT_PER_M,
  thresholds: { 10: [500, 1000], 11: [200, 1000], 12: [100, 500], 13: [40, 200], 14: [40, 200] },
  elevationKey: 'ele',
  levelKey: 'level',
  contourLayer: 'contours',
})

function groupVisible(group: string | undefined, lab: MapLab): boolean {
  const winter = lab.basemap === 'winter'
  switch (group) {
    case 'topo':
      return !winter
    case 'winter':
      return winter
    case 'winter-hillshade':
      return winter && lab.hillshade
    case 'winter-contours':
      return winter && lab.contours
    case 'winter-labels':
      return winter && lab.labels
    default:
      return true
  }
}

const groupOf = (layer: { metadata?: unknown }) =>
  (layer.metadata as Record<string, string> | undefined)?.['coldsmokelabs:group']

/**
 * Lays the photo over the Winter sheet's fills, under the slope shading,
 * contours, roads, and names, or takes it off. Over the photo the contours
 * go white, so they read on dark forest.
 */
export function showImagery(map: maplibregl.Map, on: boolean) {
  map.setLayoutProperty(IMAGERY_LAYER, 'visibility', on ? 'visible' : 'none')
  for (const [id, color] of Object.entries(CONTOUR_COLORS)) map.setPaintProperty(id, 'line-color', on ? '#ffffff' : color)
}

/** Shows the base map and layers a lab asks for, and the slope shading's strength. */
export function applyLab(map: maplibregl.Map, lab: MapLab) {
  for (const layer of map.getStyle().layers) {
    const group = groupOf(layer)
    if (!group) continue
    const visibility = groupVisible(group, lab) ? 'visible' : 'none'
    if (map.getLayoutProperty(layer.id, 'visibility') !== visibility) map.setLayoutProperty(layer.id, 'visibility', visibility)
  }
  map.setPaintProperty(SLOPE_LAYER, 'raster-opacity', lab.slopeOpacity)
}

// Two bases in one style, so switching is a visibility change that keeps
// whatever a page has drawn. Winter is every map's base (see winterStyle.ts);
// the Conditions page's map lab can switch to Topo: OpenTopoMap, an outdoor topographic map
// (contours, hillshade, trails, huts, and peaks) from OpenStreetMap and SRTM
// data. Neither needs an API key, and a hidden
// base loads no tiles. Slope shading sits above the bases' fills, hidden
// until toggled on; anything a page adds (routes, markers) goes above all of
// it. Satellite's photo sits over the fills too, hidden (and loading
// nothing) until a map turns it on. The `dem` source is for 3D terrain,
// which drapes everything over the ground when turned on; the sky only shows
// once the map is tilted.
export function topoStyle(slopeOn: boolean, lab: MapLab = DEFAULT_LAB): StyleSpecification {
  const withVisibility = (layers: LayerSpecification[]) =>
    layers.map((l) => ({ ...l, layout: { ...l.layout, visibility: groupVisible(groupOf(l), lab) ? 'visible' : 'none' } }) as LayerSpecification)
  return {
    version: 8,
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      topo: {
        type: 'raster',
        tiles: ['a', 'b', 'c'].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
        tileSize: 256,
        maxzoom: 17,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>, SRTM · <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a> (CC-BY-SA)',
      },
      ...winterSources(CONTOUR_TILES, demSource.sharedDemProtocolUrl),
      [IMAGERY_LAYER]: {
        type: 'raster',
        tiles: [IMAGERY_TILES],
        tileSize: 256,
        // The photography is about a metre a pixel: past z16 it's only enlarged.
        maxzoom: 16,
        attribution: IMAGERY_ATTRIBUTION,
      },
      slope: {
        type: 'raster',
        tiles: [`${SLOPE_PROTOCOL}://{z}/{x}/{y}`],
        tileSize: 256,
        minzoom: SLOPE_MIN_ZOOM,
        maxzoom: SLOPE_MAX_ZOOM,
        attribution: TERRAIN_ATTRIBUTION,
      },
      [TERRAIN_SOURCE]: {
        type: 'raster-dem',
        tiles: [DEM_TILES],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: DEM_MAX_ZOOM,
        attribution: TERRAIN_ATTRIBUTION,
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
      ...withVisibility([
        { id: 'topo', type: 'raster', source: 'topo', metadata: { 'coldsmokelabs:group': 'topo' } },
        ...winterUnderLayers(),
      ]),
      {
        id: IMAGERY_LAYER,
        type: 'raster',
        source: IMAGERY_LAYER,
        layout: { visibility: 'none' },
        paint: { 'raster-fade-duration': 150 },
      },
      {
        id: SLOPE_LAYER,
        type: 'raster',
        source: 'slope',
        layout: { visibility: slopeOn ? 'visible' : 'none' },
        paint: { 'raster-opacity': lab.slopeOpacity, 'raster-fade-duration': 0 },
      },
      ...withVisibility(winterOverLayers()),
    ],
  }
}
