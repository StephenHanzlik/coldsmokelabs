import { useEffect, useRef } from 'react'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, MapGeoJSONFeature, Popup } from 'maplibre-gl'
import type { ForecastZones } from '../api/types'
import { maplibregl } from './maplibre'
import { zonesForMap } from '../api/centerForecast'
import { CardStyle, zoneCard } from './zoneCard'

// Avalanche.org's forecast zones on a map: each zone a polygon filled and
// outlined in its danger rating's color, as the feed gives it. A rating
// past its end_date is drawn as no rating, checked again every minute, and
// Extreme gets a thick red outline (Avalanche.org's style guide). Drawn beneath
// the route lines when those are on the map, so a route stays readable. A
// click on a zone opens its forecast card.

const SOURCE = 'forecast-zones'
const FILL = 'forecast-zones-fill'
const LINE = 'forecast-zones-line'
const ROUTE_BELOW = 'overlay-casing'

// The rated zones' dark grey outline in the feed. Every zone gets it, rated
// or not (the feed gives the unrated ones blue), except Extreme's red.
const ZONE_STROKE = '#484848'

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

// The style guide's outline for Extreme: thick and red.
const EXTREME_STROKE = '#d0021b'

/** Draws the forecast zones on the map; null clears them. `shown` hides them without clearing. */
export function useForecastZones(map: MapLibreMap | null, zones: ForecastZones | null, shown: boolean, style: CardStyle = 'band') {
  const popupRef = useRef<Popup | null>(null)
  const styleRef = useRef(style)
  styleRef.current = style
  // The zones as fetched, for a clicked zone's card.
  const zonesRef = useRef(zones)
  zonesRef.current = zones
  // Layers are added once, beneath the route lines if those are already there.
  useEffect(() => {
    if (!map || map.getSource(SOURCE)) return
    const before = map.getLayer(ROUTE_BELOW) ? ROUTE_BELOW : undefined
    map.addSource(SOURCE, { type: 'geojson', data: EMPTY })
    map.addLayer(
      {
        id: FILL,
        type: 'fill',
        source: SOURCE,
        paint: { 'fill-color': ['get', 'cs_fill'], 'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.35] },
      },
      before,
    )
    map.addLayer(
      {
        id: LINE,
        type: 'line',
        source: SOURCE,
        // One dark outline for every zone, whatever the feed says; Extreme's
        // is thick and red, and draws on top.
        layout: { 'line-sort-key': ['case', ['get', 'cs_extreme'], 1, 0] },
        paint: {
          'line-color': ['case', ['get', 'cs_extreme'], EXTREME_STROKE, ZONE_STROKE],
          'line-width': ['case', ['get', 'cs_extreme'], 4, 1.7],
        },
      },
      before,
    )
  }, [map])

  // A click on a zone opens its card.
  useEffect(() => {
    if (!map) return
    const onClick = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const index = e.features?.[0]?.properties?.cs_index
      const zone = typeof index === 'number' ? zonesRef.current?.features[index] : undefined
      if (!zone) return
      popupRef.current?.remove()
      popupRef.current = new maplibregl.Popup({ maxWidth: '300px', offset: 8, className: 'zc-popup' })
        .setLngLat(e.lngLat)
        .setDOMContent(zoneCard(zone.properties, new Date(), styleRef.current))
        .addTo(map)
    }
    const onEnter = () => (map.getCanvas().style.cursor = 'pointer')
    const onLeave = () => (map.getCanvas().style.cursor = '')
    map.on('click', FILL, onClick)
    map.on('mouseenter', FILL, onEnter)
    map.on('mouseleave', FILL, onLeave)
    return () => {
      popupRef.current?.remove()
      popupRef.current = null
      map.off('click', FILL, onClick)
      map.off('mouseenter', FILL, onEnter)
      map.off('mouseleave', FILL, onLeave)
    }
  }, [map])

  // Drawn as of now, and again each minute, so a rating greys out when it expires.
  useEffect(() => {
    if (!map || !map.getSource(SOURCE)) return
    const draw = () => (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(zones ? zonesForMap(zones, new Date()) : EMPTY)
    draw()
    if (!zones) return
    const timer = window.setInterval(draw, 60_000)
    return () => window.clearInterval(timer)
  }, [map, zones])

  useEffect(() => {
    if (!map || !map.getLayer(FILL)) return
    const visibility = shown ? 'visible' : 'none'
    map.setLayoutProperty(FILL, 'visibility', visibility)
    map.setLayoutProperty(LINE, 'visibility', visibility)
    // Hidden zones take their card, and a pointer left over them, with them.
    if (!shown) {
      popupRef.current?.remove()
      popupRef.current = null
      map.getCanvas().style.cursor = ''
    }
  }, [map, shown])
}
