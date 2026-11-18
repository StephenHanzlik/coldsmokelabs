import { useEffect, useRef } from 'react'
import type { FeatureCollection } from 'geojson'
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, MapGeoJSONFeature, Popup } from 'maplibre-gl'
import type { ForecastZoneProperties, ForecastZones } from '../api/types'
import { maplibregl } from './maplibre'

// Avalanche.org's forecast zones on a map: each zone a polygon filled and
// outlined in its danger rating's color, as the feed gives it. Drawn beneath
// the route lines when those are on the map, so a route stays readable. A
// click on a zone opens its forecast card.

const SOURCE = 'forecast-zones'
const FILL = 'forecast-zones-fill'
const LINE = 'forecast-zones-line'
const ROUTE_BELOW = 'overlay-casing'

// The dark grey the rated zones' outlines use in the feed.
const NO_RATING_STROKE = '#484848'

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const DANGER_NAMES = ['Low', 'Moderate', 'Considerable', 'High', 'Extreme']

/** The card's heading: "1 - Low", or "No rating" for a zone the center hasn't rated. */
function dangerHeading(p: ForecastZoneProperties): string {
  if (p.danger_level < 1) return 'No rating'
  const name = DANGER_NAMES[p.danger_level - 1] ?? p.danger
  return `${p.danger_level} - ${name}`
}

/** A forecast timestamp as the feed gives it (the center's local time, no offset), e.g. "11/16 4:30 PM". */
function localTime(iso: string): string {
  const [date, time] = iso.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const shown = new Date(Date.UTC(y, m - 1, d, hh, mm))
  return shown.toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
}

/** The zone's time zone abbreviation right now, e.g. "MST" or "MDT". */
function zoneAbbreviation(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((x) => x.type === 'timeZoneName')
    return part?.value ?? ''
  } catch {
    return ''
  }
}

function forecastCard(p: ForecastZoneProperties): HTMLElement {
  const el = document.createElement('div')
  el.className = 'forecast-card'
  el.style.cssText = 'font-family:inherit;min-width:220px;max-width:280px;color:#1c1f22'

  const head = document.createElement('div')
  head.style.cssText = 'background:#e5e8ea;padding:10px 12px;border-radius:4px'
  const level = document.createElement('div')
  level.style.cssText = 'font-weight:700;font-size:15px;letter-spacing:0.02em'
  level.textContent = dangerHeading(p)
  const label = document.createElement('div')
  label.style.cssText = 'font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#484848;margin-top:2px'
  label.textContent = 'Avalanche danger'
  head.append(level, label)

  const zone = document.createElement('div')
  zone.style.cssText = 'font-weight:700;margin-top:10px;font-size:14px'
  zone.textContent = p.name

  const center = document.createElement('div')
  center.style.cssText = 'font-size:12px;color:#484848;margin-top:2px'
  center.textContent = p.center

  el.append(head, zone, center)

  if (p.start_date && p.end_date) {
    const valid = document.createElement('div')
    valid.style.cssText = 'font-style:italic;font-size:12px;margin-top:8px'
    const tz = zoneAbbreviation(p.timezone)
    valid.textContent = `Valid: ${localTime(p.start_date)} – ${localTime(p.end_date)}${tz ? ` ${tz}` : ''}`
    el.append(valid)
  }

  if (p.link && /^https:\/\//.test(p.link)) {
    const a = document.createElement('a')
    a.href = p.link
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.textContent = 'Get the forecast ↗'
    a.style.cssText =
      'display:block;margin-top:10px;background:#1c1f22;color:#fff;text-align:center;padding:9px;border-radius:4px;font-weight:700;font-size:12px;letter-spacing:0.06em;text-decoration:none;text-transform:uppercase'
    el.append(a)
  }
  return el
}

/** Draws the forecast zones on the map; null clears them. `shown` hides them without clearing. */
export function useForecastZones(map: MapLibreMap | null, zones: ForecastZones | null, shown: boolean) {
  const popupRef = useRef<Popup | null>(null)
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
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.35] },
      },
      before,
    )
    map.addLayer(
      {
        id: LINE,
        type: 'line',
        source: SOURCE,
        // Zones with no rating get the same dark outline as the rated ones, not the feed's blue.
        paint: { 'line-color': ['case', ['==', ['get', 'danger_level'], -1], NO_RATING_STROKE, ['get', 'stroke']], 'line-width': 1.7 },
      },
      before,
    )
  }, [map])

  // A click on a zone opens its card.
  useEffect(() => {
    if (!map) return
    const onClick = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      const feature = e.features?.[0]
      if (!feature) return
      popupRef.current?.remove()
      popupRef.current = new maplibregl.Popup({ maxWidth: '300px', offset: 8 })
        .setLngLat(e.lngLat)
        .setDOMContent(forecastCard(feature.properties as unknown as ForecastZoneProperties))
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

  useEffect(() => {
    if (!map || !map.getSource(SOURCE)) return
    ;(map.getSource(SOURCE) as GeoJSONSource).setData(zones ?? EMPTY)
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
