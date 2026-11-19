// The Winter base map: a quiet, cool-toned sheet in the manner of winter
// sports maps, built from keyless parts. OpenFreeMap's OpenStreetMap vector
// tiles give land cover, water, roads, lifts, and names; a native hillshade
// in blue-grey and contour lines generated in the browser (maplibre-contour)
// both come from the same AWS elevation tiles the slope shading reads.
//
// Every layer here carries a `coldsmokelabs:group` in its metadata, which the map
// uses to show or hide the groups: the base itself, hillshade, contours, and
// labels. Fills sit under the slope shading; lines and labels sit over it.

import type { FilterSpecification, LayerSpecification, SourceSpecification } from 'maplibre-gl'
import { TERRAIN_ATTRIBUTION } from './slope'

export type WinterGroup = 'winter' | 'winter-hillshade' | 'winter-contours' | 'winter-labels'

export const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet'
export const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'

const C = {
  snow: '#f5f8fa',
  wood: '#dbe5eb',
  woodEdge: '#c9d7e0',
  rock: '#e7eaed',
  ice: '#ffffff',
  iceEdge: '#bcd3e3',
  settled: '#e9edf0',
  water: '#b9d3e6',
  waterLine: '#9fc0d8',
  road: '#8d99a3',
  minor: '#adb7bf',
  track: '#9aa6af',
  lift: '#34424d',
  contour: '#86a3b8',
  contourMajor: '#6f8ea5',
  shadow: '#4f6c86',
  label: '#2e3f4c',
  labelSoft: '#5c6d79',
  halo: '#f5f8fa',
}

/** The contour lines' own colours, which Satellite swaps for white over the photo and back. */
export const CONTOUR_COLORS = { 'w-contour': C.contour, 'w-contour-major': C.contourMajor } as const

const meta = (group: WinterGroup) => ({ 'coldsmokelabs:group': group })
const REGULAR = ['Noto Sans Regular']
const BOLD = ['Noto Sans Bold']
const ITALIC = ['Noto Sans Italic']

export function winterSources(contourTiles: string, hillshadeTiles: string): Record<string, SourceSpecification> {
  return {
    ofm: { type: 'vector', url: OPENFREEMAP_TILEJSON },
    contours: { type: 'vector', tiles: [contourTiles], maxzoom: 14, attribution: TERRAIN_ATTRIBUTION },
    'hillshade-dem': { type: 'raster-dem', tiles: [hillshadeTiles], encoding: 'terrarium', tileSize: 256, maxzoom: 13, attribution: TERRAIN_ATTRIBUTION },
  }
}

/** Fills and the hillshade: drawn under the slope shading. */
export function winterUnderLayers(): LayerSpecification[] {
  return [
    { id: 'w-bg', type: 'background', metadata: meta('winter'), paint: { 'background-color': C.snow } },
    {
      id: 'w-landuse',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landuse',
      metadata: meta('winter'),
      filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial', 'retail']]],
      paint: { 'fill-color': C.settled },
    },
    {
      id: 'w-wood',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landcover',
      metadata: meta('winter'),
      filter: ['==', ['get', 'class'], 'wood'],
      paint: { 'fill-color': C.wood, 'fill-outline-color': C.woodEdge, 'fill-opacity': 0.9 },
    },
    {
      id: 'w-rock',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landcover',
      metadata: meta('winter'),
      filter: ['in', ['get', 'class'], ['literal', ['rock', 'sand']]],
      paint: { 'fill-color': C.rock },
    },
    {
      id: 'w-ice',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landcover',
      metadata: meta('winter'),
      filter: ['==', ['get', 'class'], 'ice'],
      paint: { 'fill-color': C.ice, 'fill-outline-color': C.iceEdge },
    },
    {
      id: 'w-hillshade',
      type: 'hillshade',
      source: 'hillshade-dem',
      metadata: meta('winter-hillshade'),
      paint: {
        'hillshade-shadow-color': C.shadow,
        'hillshade-highlight-color': '#ffffff',
        'hillshade-accent-color': C.shadow,
        'hillshade-exaggeration': 0.45,
        'hillshade-illumination-anchor': 'map',
      },
    },
    {
      id: 'w-water',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'water',
      metadata: meta('winter'),
      paint: { 'fill-color': C.water },
    },
  ]
}

// mountain_peak also carries ridges, arêtes, and cliffs as lines, and a
// circle layer on a line dots every vertex: unlabelled dots along every
// ridge. Only named points (summits, saddles like Gunsight Pass) get a dot.
const NAMED_POINT: FilterSpecification = ['all', ['==', ['geometry-type'], 'Point'], ['has', 'name']]

const lineWidth = (stops: [number, number][]) =>
  ['interpolate', ['exponential', 1.4], ['zoom'], ...stops.flat()] as unknown as number

/** Contours, water lines, roads, lifts, and labels: drawn over the slope shading. */
export function winterOverLayers(): LayerSpecification[] {
  return [
    {
      id: 'w-contour',
      type: 'line',
      source: 'contours',
      'source-layer': 'contours',
      metadata: meta('winter-contours'),
      filter: ['==', ['get', 'level'], 0],
      paint: { 'line-color': C.contour, 'line-width': 0.5, 'line-opacity': 0.55 },
    },
    {
      id: 'w-contour-major',
      type: 'line',
      source: 'contours',
      'source-layer': 'contours',
      metadata: meta('winter-contours'),
      filter: ['>', ['get', 'level'], 0],
      paint: { 'line-color': C.contourMajor, 'line-width': 1, 'line-opacity': 0.8 },
    },
    {
      id: 'w-waterway',
      type: 'line',
      source: 'ofm',
      'source-layer': 'waterway',
      metadata: meta('winter'),
      paint: { 'line-color': C.waterLine, 'line-width': lineWidth([[10, 0.4], [15, 1.6]]) },
    },
    {
      id: 'w-track',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      metadata: meta('winter'),
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['track', 'path']]],
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': C.track, 'line-width': 0.9, 'line-dasharray': [2, 2] },
    },
    {
      id: 'w-road-minor',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      metadata: meta('winter'),
      minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.minor, 'line-width': lineWidth([[11, 0.5], [16, 3]]) },
    },
    {
      id: 'w-road',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      metadata: meta('winter'),
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': C.road, 'line-width': lineWidth([[7, 0.6], [16, 5]]) },
    },
    {
      id: 'w-lift',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      metadata: meta('winter'),
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'aerialway'],
      paint: { 'line-color': C.lift, 'line-width': 1.2 },
    },
    {
      id: 'w-contour-label',
      type: 'symbol',
      source: 'contours',
      'source-layer': 'contours',
      metadata: meta('winter-contours'),
      minzoom: 12,
      filter: ['>', ['get', 'level'], 0],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['to-string', ['get', 'ele']],
        'text-font': REGULAR,
        'text-size': 10,
        'text-max-angle': 25,
        'symbol-spacing': 320,
      },
      paint: { 'text-color': C.contourMajor, 'text-halo-color': C.halo, 'text-halo-width': 1.4 },
    },
    {
      id: 'w-road-label',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'transportation_name',
      metadata: meta('winter-labels'),
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor', 'track']]],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': REGULAR, 'text-size': 10 },
      paint: { 'text-color': C.labelSoft, 'text-halo-color': C.halo, 'text-halo-width': 1.4 },
    },
    {
      id: 'w-water-label',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'water_name',
      metadata: meta('winter-labels'),
      layout: { 'text-field': ['get', 'name'], 'text-font': ITALIC, 'text-size': 11 },
      paint: { 'text-color': '#4f7898', 'text-halo-color': C.halo, 'text-halo-width': 1.4 },
    },
    {
      id: 'w-peak-dot',
      type: 'circle',
      source: 'ofm',
      'source-layer': 'mountain_peak',
      metadata: meta('winter-labels'),
      minzoom: 10,
      filter: NAMED_POINT,
      paint: { 'circle-radius': 2.5, 'circle-color': C.label, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 },
    },
    {
      id: 'w-peak-label',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'mountain_peak',
      metadata: meta('winter-labels'),
      minzoom: 10,
      filter: NAMED_POINT,
      layout: {
        'text-field': [
          'case',
          ['has', 'ele_ft'],
          ['format', ['get', 'name'], {}, '\n', {}, ['concat', ['to-string', ['get', 'ele_ft']], ' ft'], { 'font-scale': 0.85 }],
          ['get', 'name'],
        ],
        'text-font': BOLD,
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.5],
      },
      paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.6 },
    },
    {
      id: 'w-place-label',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'place',
      metadata: meta('winter-labels'),
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'hamlet']]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': BOLD,
        'text-size': ['match', ['get', 'class'], ['city', 'town'], 14, 12],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.08,
      },
      paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.8 },
    },
  ]
}
