import { useEffect } from 'react'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { RouteRunout } from '../api/types'

// Draws an avalanche path check on a route map, under the route: each path
// as an area in its feature's own `color` (red when it has none), and, when
// `showSteep` is on, the route's own stretches on 30°+ slopes as an orange
// band along the line. `paths`, when given, is drawn in place of the run's
// own: Vertex sends a copy of each path per problem layer that's shown, each
// in its layer's colour. `focus` outlines one path.

export const RUNOUT_RED = '#c4371d'
export const RUNOUT_STEEP = '#ef8a14'

// Each path's own colour, or red.
const COLOR = ['coalesce', ['get', 'color'], RUNOUT_RED] as unknown as string

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

function addLayers(map: MapLibreMap) {
  map.addSource('runout-paths', { type: 'geojson', data: EMPTY })
  map.addSource('runout-steep', { type: 'geojson', data: EMPTY })
  const under = map.getLayer('route-casing') ? 'route-casing' : undefined
  map.addLayer(
    {
      id: 'runout-paths-fill',
      type: 'fill',
      source: 'runout-paths',
      paint: {
        'fill-color': COLOR,
        'fill-opacity': 0.32,
      },
    },
    under,
  )
  map.addLayer(
    {
      id: 'runout-paths-line',
      type: 'line',
      source: 'runout-paths',
      paint: {
        'line-color': COLOR,
        'line-width': ['case', ['==', ['get', 'id'], ''], 3, 1],
        'line-opacity': 0.9,
      },
    },
    under,
  )
  // Over the route line, so the stretch reads as part of it.
  map.addLayer({
    id: 'runout-steep',
    type: 'line',
    source: 'runout-steep',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': RUNOUT_STEEP, 'line-width': 6, 'line-opacity': 0.85 },
  })
}

export function useRunoutLayers(
  map: MapLibreMap | null,
  runout: RouteRunout | null,
  focus: string | null,
  showSteep: boolean,
  paths?: FeatureCollection,
) {
  useEffect(() => {
    if (!map) return
    if (!map.getSource('runout-paths')) addLayers(map)
    const done = runout?.status === 'done'
    ;(map.getSource('runout-paths') as GeoJSONSource).setData((done && (paths ?? runout.paths)) || EMPTY)
    ;(map.getSource('runout-steep') as GeoJSONSource).setData((done && showSteep && runout.steep) || EMPTY)
  }, [map, runout, showSteep, paths])

  useEffect(() => {
    if (!map || !map.getLayer('runout-paths-line')) return
    map.setPaintProperty('runout-paths-line', 'line-width', ['case', ['==', ['get', 'id'], focus ?? ''], 3.5, 1])
  }, [map, focus, runout])
}
