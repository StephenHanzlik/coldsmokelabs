import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Map as MapLibreMap, Popup } from 'maplibre-gl'
import { api } from '../api/client'
import type { ForecastZones } from '../api/types'
import { maplibregl } from '../map/maplibre'
import { pointElevation } from '../map/terrainElevation'
import { DEFAULT_CENTER, usePickMarker } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useForecastZones } from '../map/useForecastZones'
import { CENTER_BOUNDS } from '../api/avalancheCenters'
import { SnotelFlake } from '../components/SnotelGlyph'
import PointForecastCard, { PointForecastState } from '../components/PointForecastCard'
import { snotelLabel, stationFeatures } from '../map/conditionLayers'
import { snotelPopup } from '../map/conditionPopups'
import { useLayerData, useMapView, useStationLayer } from '../map/useConditionLayers'
import { useHome } from '../map/useHome'
import { expiredCount, warningCount } from '../api/centerForecast'
import { CARD_STYLES, CardStyle } from '../map/zoneCard'
import { PREVIEW_CENTER, previewZones } from '../map/zonePreview'

// Conditions page: one large map with three layers, each a chip in the map's
// control row: a point forecast, Avalanche.org's forecast zones, and SNOTEL
// stations (NRCS AWDB). One is on at a time, so a click always has one
// meaning: with the point forecast, it opens Open-Meteo's forecast for that
// point at the ground's elevation; with the zones, the clicked zone's danger
// card; with SNOTEL, the clicked station's reading. Picking a layer turns the
// others off; picking the lit one again leaves just the map. It always opens
// on the point forecast.
//
// Road weather, Slope angle, 3D, Satellite, and the map lab's controls (base maps,
// sample routes, drawing) are hidden here for now; the code behind them
// stays (`internal/roadweather`, `MapLab` in map/maplibre.ts).
//
// It isn't tied to a trip. Plan's Conditions section links here in a new tab with the trip's
// avalanche center (#/conditions/<center>), and the map opens on that
// center's zones, zoomed to take them all in; an old #/conditions/<tripId>
// link lands on the plain page. Reached any other way (the top bar, or a
// trip with no center), it opens on the profile's city, when there is one
// and it can be found (GET /api/conditions/home), and on DEFAULT_CENTER
// otherwise.

type Layer = 'forecast' | 'zones' | 'snotel'

// The Point forecast chip's target. The map's cursor is the same drawing
// (`.cx-map.is-pick` in index.css), so keep the two in step.
function CrosshairIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 0.5v4M8 11.5v4M0.5 8h4M11.5 8h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function ZonesIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M1.5 4 6 2l4 2.5L14.5 3v9L10 14l-4-2.5L1.5 13Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6 2v9.5M10 4.5V14" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

/** How far in a center's zones may bring the map: a one-zone center still shows its surroundings. */
const CENTER_MAX_ZOOM = 9

const CENTER_FIT = { ...FIT, maxZoom: CENTER_MAX_ZOOM }
// About 20 stations in view at this zoom where they're densest (Colorado's
// and Utah's ranges, roughly 21 and 16), fewer in Washington and Montana.
const SNOTEL_MIN_ZOOM = 8.5

/** How close the map opens on the profile's city: the town and the mountains around it. */
const HOME_ZOOM = 10

export default function ConditionsPage({ center }: { center?: string }) {
  // Opened on a center: its zones' box, from the center list, so the map
  // starts there with nothing to wait for.
  const bounds = center ? CENTER_BOUNDS[center] : undefined
  // Otherwise the profile's city. The map holds off a moment for it, so it
  // opens there rather than jumping.
  const { home, waited } = useHome(!!bounds)
  const homeView = home ? { center: [home.longitude, home.latitude] as [number, number], zoom: HOME_ZOOM } : null
  const [position, setPosition] = useState<[number, number] | null>(null)
  // The clicked point's forecast, in a popup on the map. The card renders
  // into the popup's element through a portal; a newer click replaces an
  // answer still on its way.
  const [forecast, setForecast] = useState<PointForecastState | null>(null)
  const popupEl = useMemo(() => document.createElement('div'), [])
  const popupRef = useRef<Popup | null>(null)
  const clickRef = useRef(0)

  const [map, setMap] = useState<MapLibreMap | null>(null)
  // Someone has moved the map: a late city answer leaves it where they put it.
  const movedRef = useRef(false)
  useEffect(() => {
    if (!map) return
    const onMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) movedRef.current = true
    }
    map.on('movestart', onMove)
    return () => {
      map.off('movestart', onMove)
    }
  }, [map])
  // The city answered after the map opened elsewhere.
  useEffect(() => {
    if (!map || !home || movedRef.current) return
    const c = map.getCenter()
    if (Math.abs(c.lng - home.longitude) < 1e-6 && Math.abs(c.lat - home.latitude) < 1e-6) return
    map.jumpTo({ center: [home.longitude, home.latitude], zoom: HOME_ZOOM })
  }, [map, home])
  // Always opens on the point forecast; the choice isn't remembered.
  const [layer, setLayer] = useState<Layer | null>('forecast')
  const layers = { forecast: layer === 'forecast', zones: layer === 'zones', snotel: layer === 'snotel' }
  // Avalanche.org's forecast zones, fetched the first time they're on.
  const [zones, setZones] = useState<ForecastZones | null>(null)
  const [zonesError, setZonesError] = useState<string | null>(null)

  // SNOTEL follows the map's view once it's in close enough for about 20
  // stations: each one costs AWDB a reading, so a state's worth is slow.
  const view = useMapView(map)
  const snotel = useLayerData(layers.snotel, view, SNOTEL_MIN_ZOOM, api.getSnotel)
  const snotelPins = useMemo(
    () => (snotel.data ? stationFeatures(snotel.data.stations, (s) => s.triplet, snotelLabel, (s) => s.observed_at) : null),
    [snotel.data],
  )
  useStationLayer(map, 'snotel', snotelPins, (id) => {
    const s = snotel.data?.stations.find((x) => x.triplet === id)
    return s ? snotelPopup(s) : null
  })
  // Development only: every zone state on one center's zones, and the
  // zone card's trial styles (map/zonePreview.ts, map/zoneCard.ts).
  const [preview, setPreview] = useState(false)
  const [cardStyle, setCardStyle] = useState<CardStyle>('band')
  const shownZones = useMemo(() => (zones && preview ? previewZones(zones) : zones), [zones, preview])
  useForecastZones(map, shownZones, layers.zones, cardStyle)

  // With the point forecast on, a click opens one.
  usePickMarker(map, position ? { lat: position[0], lon: position[1] } : null, (lat, lon) => {
    if (!layers.forecast) return
    setPosition([lat, lon])
    openForecast(lat, lon)
  })

  // Picking a layer turns the others off, and the lit one off again. Leaving
  // the point forecast takes its pin and popup with it; the zones and
  // stations close their own.
  function pick(next: Layer) {
    if (layer === 'forecast') {
      popupRef.current?.remove()
      setPosition(null)
    }
    setLayer(layer === next ? null : next)
  }

  // The popup goes with its map.
  useEffect(() => () => {
    popupRef.current?.remove()
    popupRef.current = null
  }, [map])

  // Content that changes size (loading, then the bands) can change which
  // way the popup should open; setting its point again re-places it.
  useEffect(() => {
    const p = popupRef.current
    if (p) p.setLngLat(p.getLngLat())
  }, [forecast])

  function openForecast(lat: number, lon: number) {
    if (!map) return
    popupRef.current?.remove()
    // Above the pick pin, which stands about 40 px tall.
    const popup = new maplibregl.Popup({ className: 'pf-popup', maxWidth: '480px', offset: [0, -38], focusAfterOpen: false })
      .setLngLat([lon, lat])
      .setDOMContent(popupEl)
      .addTo(map)
    popup.on('close', () => {
      if (popupRef.current !== popup) return
      popupRef.current = null
      clickRef.current++
      setForecast(null)
    })
    popupRef.current = popup

    // Open-Meteo is asked for the ground elevation at the point, from the
    // terrain tiles the map shades with; if those can't be read, the backend
    // looks it up from Open-Meteo instead.
    const click = ++clickRef.current
    const current = () => click === clickRef.current
    setForecast({ status: 'loading', elevationFt: null })
    pointElevation(lon, lat)
      .then((ele) => {
        if (!current()) return null
        setForecast({ status: 'loading', elevationFt: ele != null ? ele * 3.28084 : null })
        return api.getPointForecast(lat, lon, ele)
      })
      .then(
        (f) => f && current() && setForecast({ status: 'ready', forecast: f }),
        (e) => current() && setForecast({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
      )
  }

  // Load the forecast zones once, the first time they're shown.
  useEffect(() => {
    if (!layers.zones || zones) return
    api
      .getAvalancheZones()
      .then((z) => {
        setZones(z)
        setZonesError(null)
      })
      .catch((e) => setZonesError(String(e)))
  }, [layers.zones, zones])

  // While the zones are shown, fetched again every ten minutes (the
  // backend's own copy is that fresh), so a new morning's ratings arrive on
  // an open page. A failed refresh keeps what's on the map: the map greys
  // each zone itself as its rating expires. The clock ticks each minute
  // for the note's count of expired zones.
  const [now, setNow] = useState(() => new Date())
  const zonesShown = layers.zones && !!zones
  useEffect(() => {
    if (!zonesShown) return
    const tick = window.setInterval(() => setNow(new Date()), 60_000)
    const refresh = window.setInterval(() => {
      api
        .getAvalancheZones()
        .then((z) => {
          setZones(z)
          setZonesError(null)
        })
        .catch(() => {})
    }, 10 * 60_000)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(refresh)
    }
  }, [zonesShown])


  // A layer on its way greys the map and spins: the zones' first fetch, and
  // SNOTEL's while it has no stations to show (AWDB is slow to answer). A
  // fetch for a moved view keeps the stations it has on the map and says
  // nothing, or every pan and zoom would flash the veil. Zoomed out
  // past SNOTEL_MIN_ZOOM (or a view the backend calls too big), SNOTEL draws
  // nothing, and the same veil says why rather than look broken.
  const veil =
    layers.zones && !zones && !zonesError
      ? { label: 'Loading the avalanche forecast', spinner: true }
      : snotel.status === 'loading' && !snotel.data
        ? { label: 'Loading SNOTEL stations', spinner: true }
        : snotel.status === 'zoom'
          ? { label: 'Zoom in to see SNOTEL stations' }
          : null

  // Zones whose rating ran out before the next came in. Each zone's own
  // dates are on its card.
  const expired = shownZones ? expiredCount(shownZones, now) : 0
  const warned = shownZones ? warningCount(shownZones, now) : 0

  return (
    <div className="cx-page">
      {forecast && createPortal(<PointForecastCard state={forecast} />, popupEl)}
      {home === undefined && !waited ? (
        <div className="topo-map cx-map" aria-busy="true" aria-label="Conditions map, loading" />
      ) : (
        <TopoMap
          className={`cx-map${layers.forecast ? ' is-pick' : ''}`}
          label={layers.forecast ? 'Conditions map: click a point for its forecast' : 'Conditions map'}
          view={bounds ? { bounds } : (homeView ?? { center: DEFAULT_CENTER, zoom: 9 })}
          fit={CENTER_FIT}
          slopeToggle={false}
          reliefToggle={false}
          imageryToggle={false}
          onReady={setMap}
          veil={veil}
          toggles={[
            {
              label: 'Point forecast',
              pressed: layers.forecast,
              onToggle: () => pick('forecast'),
              icon: <CrosshairIcon />,
              className: 'cx-forecast-toggle',
            },
            {
              label: 'Avalanche forecast',
              pressed: layers.zones,
              onToggle: () => pick('zones'),
              icon: <ZonesIcon />,
            },
            {
              label: 'SNOTEL',
              pressed: layers.snotel,
              onToggle: () => pick('snotel'),
              icon: <SnotelFlake />,
            },
          ]}
        />
      )}
      {layers.zones && (zonesError || zones) && (
        <p className="help cx-zones-note" role="status">
          {zonesError
            ? 'The avalanche forecast couldn’t be loaded.'
            : `${warned ? `${warned === 1 ? '1 zone has an avalanche warning' : `${warned} zones have avalanche warnings`}. ` : ''}Avalanche forecast from Avalanche.org, each zone’s highest danger rating for the day. Click a zone for its dates.${
                expired
                  ? ` ${expired === 1 ? '1 zone’s rating has expired and shows' : `${expired} zones’ ratings have expired and show`} as no rating until the next forecast.`
                  : ''
              }`}
        </p>
      )}
      {import.meta.env.DEV && (
        <div className="zone-preview" aria-label="Zone preview (development only)">
          <label className="zone-preview-toggle">
            <input
              type="checkbox"
              checked={preview}
              onChange={(e) => {
                setPreview(e.target.checked)
                if (e.target.checked) setLayer('zones')
              }}
            />
            Preview every zone state on {PREVIEW_CENTER}’s zones
          </label>
          <div className="segmented segmented-sm zone-preview-styles" role="radiogroup" aria-label="Zone card style">
            {CARD_STYLES.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={cardStyle === s.id} onClick={() => setCardStyle(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <span className="zone-preview-note">Development only</span>
        </div>
      )}
    </div>
  )
}
