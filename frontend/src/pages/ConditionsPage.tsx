import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Map as MapLibreMap, Popup } from 'maplibre-gl'
import { api, isNotFound } from '../api/client'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile, routeElapsedMs, routeToGpx } from '../api/routeFile'
import type { MapArea, RouteGeoJSON, ForecastZones, Trip } from '../api/types'
import { avalancheCenter } from '../api/avalancheCenters'
import { formatTripDay } from '../api/format'
import { formatRoute } from '../api/route'
import { RouteDetails } from '../components/RouteMapField'
import { DEFAULT_LAB, MapLab, maplibregl } from '../map/maplibre'
import { pointElevation, withTerrainElevations } from '../map/terrainElevation'
import { DEFAULT_CENTER, usePickMarker } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { useForecastZones } from '../map/useForecastZones'
import { DrawMode, useDrawAreas } from '../map/useDrawAreas'
import { LinePoint, useDrawLine } from '../map/useDrawLine'
import AreaList from '../components/AreaList'
import ConditionsKey from '../components/ConditionsKey'
import { SnotelFlake } from '../components/SnotelGlyph'
import PointForecastCard, { PointForecastState } from '../components/PointForecastCard'
import { roadLabel, snotelLabel, stationFeatures } from '../map/conditionLayers'
import { roadPopup, snotelPopup } from '../map/conditionPopups'
import { stationAt, useLayerData, useMapView, useStationLayer } from '../map/useConditionLayers'

// Conditions page: the map lab (try base maps and layers on one map, with a
// sample trip, Red Lady Bowl on Mount Emmons, Crested Butte: a plan and the
// track recorded on 2/20/2022, with field record labels, or files of your
// own), Avalanche.org's forecast zones, and two station layers toggled on the
// map: SNOTEL (NRCS AWDB) and state DOT road weather. Clicking a station
// opens its reading; clicking anywhere else opens a forecast for that point
// on the map (Open-Meteo, in elevation bands around the ground there), except
// while drawing. Areas and a line drawn by hand are proofs of concept, kept
// in this browser: red areas drawn on the map, and a route line that stands
// in for the plan while there is one.
//
// Opened on a trip (#/conditions/<tripId>, Plan 2.0's link, in a new
// window), it shows that trip's planned route and any recorded track in
// place of the sample, or frames the trip's avalanche center's zones when
// there's no route yet.

const SAMPLE = {
  planned: { url: '/samples/red-lady-bowl-planned.json', name: 'Red Lady Bowl plan' },
  recorded: { url: '/samples/red-lady-bowl-recorded.json', name: 'Red Lady Bowl, 2/20/2022' },
}
type Slot = keyof typeof SAMPLE
const LAB_KEY = 'coldsmokelabs.mapLab'

// The lab's settings, remembered in this browser.
function useStoredLab(): [MapLab, (patch: Partial<MapLab>) => void] {
  const [lab, setLab] = useState<MapLab>(() => {
    try {
      return { ...DEFAULT_LAB, ...JSON.parse(localStorage.getItem(LAB_KEY) ?? '{}') }
    } catch {
      return DEFAULT_LAB
    }
  })
  function update(patch: Partial<MapLab>) {
    setLab((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(LAB_KEY, JSON.stringify(next))
      } catch {
        // Blocked storage: the settings last for this visit.
      }
      return next
    })
  }
  return [lab, update]
}

const LAYERS_KEY = 'coldsmokelabs.weatherLayers'

interface WeatherLayers {
  snotel: boolean
  road: boolean
}

const DEFAULT_LAYERS: WeatherLayers = { snotel: true, road: true }

// Which data layers are on, remembered in this browser.
function useStoredLayers(): [WeatherLayers, (patch: Partial<WeatherLayers>) => void] {
  const [layers, setLayers] = useState<WeatherLayers>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? '{}')
      return { snotel: raw.snotel ?? DEFAULT_LAYERS.snotel, road: raw.road ?? DEFAULT_LAYERS.road }
    } catch {
      return DEFAULT_LAYERS
    }
  })
  function update(patch: Partial<WeatherLayers>) {
    setLayers((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(next))
      } catch {
        // Blocked storage: the choice lasts for this visit.
      }
      return next
    })
  }
  return [layers, update]
}

const AREAS_KEY = 'coldsmokelabs.mapLab.areas'

// The lab's areas, remembered in this browser. Earlier versions stored Terra
// Draw's features; those read as areas too.
function useStoredAreas(): [MapArea[], (areas: MapArea[]) => void] {
  const [areas, setAreas] = useState<MapArea[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(AREAS_KEY) ?? '[]')
      if (!Array.isArray(raw)) return []
      return raw.map((a) =>
        a.rings ? a : { id: String(a.id), title: a.properties?.title ?? '', rings: a.geometry.coordinates },
      )
    } catch {
      return []
    }
  })
  function update(next: MapArea[]) {
    setAreas(next)
    try {
      localStorage.setItem(AREAS_KEY, JSON.stringify(next))
    } catch {
      // Blocked storage: the areas last for this visit.
    }
  }
  return [areas, update]
}

const LINE_KEY = 'coldsmokelabs.mapLab.line'
const DRAWN_NAME = 'Drawn route'

// The lab's drawn line, remembered in this browser: its points, [lon, lat].
function useStoredLine(): [LinePoint[] | null, (line: LinePoint[] | null) => void] {
  const [line, setLine] = useState<LinePoint[] | null>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LINE_KEY) ?? 'null')
      return Array.isArray(raw) && raw.length >= 2 ? raw : null
    } catch {
      return null
    }
  })
  function update(next: LinePoint[] | null) {
    setLine(next)
    try {
      if (next) localStorage.setItem(LINE_KEY, JSON.stringify(next))
      else localStorage.removeItem(LINE_KEY)
    } catch {
      // Blocked storage: the line lasts for this visit.
    }
  }
  return [line, update]
}

const lineRoute = (line: LinePoint[]): RouteGeoJSON => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }],
})

/**
 * The drawn line with elevations filled in from the terrain tiles, on a copy
 * (the drawn points stay 2D), looked up again only when the stored line
 * changes: after a line is finished or an edit ends, not while dragging.
 */
function useElevatedLine(line: LinePoint[] | null): { route: RouteGeoJSON | null; pending: boolean } {
  const [state, setState] = useState<{ for: LinePoint[] | null; route: RouteGeoJSON | null }>({ for: null, route: null })
  useEffect(() => {
    if (!line) return
    let live = true
    withTerrainElevations(lineRoute(line)).then((route) => {
      if (live) setState({ for: line, route })
    })
    return () => {
      live = false
    }
  }, [line])
  if (!line) return { route: null, pending: false }
  // Until the new lookup is back, the last one stands (or the flat line, the first time).
  return { route: state.route ?? lineRoute(line), pending: state.for !== line }
}

interface LoadedRoute {
  name: string
  geojson: RouteGeoJSON
}

// The trip the page was opened on, and its routes as the lab's slots.
type TripLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; trip: Trip; hasRoute: boolean }

export default function ConditionsPage({ tripId }: { tripId?: string }) {
  const [tripLoad, setTripLoad] = useState<TripLoad | null>(tripId ? { status: 'loading' } : null)
  const [position, setPosition] = useState<[number, number] | null>(null)
  // The clicked point's forecast, in a popup on the map. The card renders
  // into the popup's element through a portal; a newer click replaces an
  // answer still on its way.
  const [forecast, setForecast] = useState<PointForecastState | null>(null)
  const popupEl = useMemo(() => document.createElement('div'), [])
  const popupRef = useRef<Popup | null>(null)
  const clickRef = useRef(0)

  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [lab, updateLab] = useStoredLab()
  const [routes, setRoutes] = useState<Record<Slot, LoadedRoute | null>>({ planned: null, recorded: null })
  const [shown, setShown] = useState<Record<Slot, boolean>>({ planned: true, recorded: true })
  const [routeError, setRouteError] = useState<string | null>(null)
  // Avalanche.org's forecast zones, fetched the first time the toggle is on.
  const [zones, setZones] = useState<ForecastZones | null>(null)
  const [zonesShown, setZonesShown] = useState(true)
  const [zonesError, setZonesError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const winter = lab.basemap === 'winter'

  // One tool at a time, areas or the line, so only one Terra Draw takes clicks.
  const [drawMode, setAreaMode] = useState<DrawMode>('off')
  const [lineMode, setLineToolMode] = useState<DrawMode>('off')
  const setDrawMode = (m: DrawMode) => {
    setAreaMode(m)
    if (m !== 'off') setLineToolMode('off')
  }
  const setLineMode = (m: DrawMode) => {
    setLineToolMode(m)
    if (m !== 'off') {
      setAreaMode('off')
      setShown((v) => ({ ...v, planned: true }))
    }
  }
  const [areas, setAreas] = useStoredAreas()

  // The station layers follow the map's view, from about a state's width.
  const [layers, updateLayers] = useStoredLayers()
  const view = useMapView(map)
  const snotel = useLayerData(layers.snotel, view, 6, api.getSnotel)
  const road = useLayerData(layers.road, view, 6, api.getRoadWeather)
  const snotelPins = useMemo(
    () => (snotel.data ? stationFeatures(snotel.data.stations, (s) => s.triplet, snotelLabel, (s) => s.observed_at) : null),
    [snotel.data],
  )
  const roadPins = useMemo(
    () => (road.data ? stationFeatures(road.data.stations, (s) => s.id, roadLabel, (s) => s.observed_at) : null),
    [road.data],
  )
  useStationLayer(map, 'snotel', snotelPins, (id) => {
    const s = snotel.data?.stations.find((x) => x.triplet === id)
    return s ? snotelPopup(s) : null
  })
  useStationLayer(map, 'road', roadPins, (id) => {
    const s = road.data?.stations.find((x) => x.id === id)
    return s ? roadPopup(s) : null
  })

  // The drawn line: stored when it's finished or an edit ends, and followed
  // on the map as it moves.
  const [storedLine, setStoredLine] = useStoredLine()
  const [liveLine, setLiveLine] = useState<LinePoint[] | null>(storedLine)
  const drawn = useElevatedLine(storedLine)
  const liveRoute = useMemo(() => (liveLine ? lineRoute(liveLine) : null), [liveLine])
  function clearLine() {
    setStoredLine(null)
    setLiveLine(null)
  }

  // Clicks draw or select areas or the line while those are on, rather than
  // opening a forecast, and a click on a station is left to its popup.
  usePickMarker(map, position ? { lat: position[0], lon: position[1] } : null, (lat, lon) => {
    if (drawMode !== 'off' || lineMode !== 'off') return
    if (map && stationAt(map, lat, lon)) return
    setPosition([lat, lon])
    openForecast(lat, lon)
  })
  // Drawn as in Reflect: the recorded track solid over the dashed plan. A
  // drawn line stands in for the plan: on the map as it moves, and in the
  // profile and figures with its elevations once they're in.
  const recorded = shown.recorded ? routes.recorded : null
  const planSource = liveRoute ? { name: DRAWN_NAME, geojson: liveRoute } : routes.planned
  const planned = shown.planned ? planSource : null
  const main = recorded ?? planned
  const overlay = recorded ? planned : null
  const { bounds } = useRouteLayers(map, main?.geojson ?? null, overlay?.geojson)
  const { drawing, selected } = useDrawAreas(map, drawMode, areas, setAreas)
  useForecastZones(map, zones, zonesShown)
  const line = useDrawLine(map, lineMode, liveLine, setLiveLine, setStoredLine, () => setLineToolMode('edit'))
  const plannedDetails = planned && liveRoute ? drawn.route : planned?.geojson
  const mainDetails = recorded ? recorded.geojson : plannedDetails
  const gpxUrl = useMemo(
    () => (drawn.route ? URL.createObjectURL(new Blob([routeToGpx(drawn.route, DRAWN_NAME)], { type: 'application/gpx+xml' })) : null),
    [drawn.route],
  )
  useEffect(() => () => {
    if (gpxUrl) URL.revokeObjectURL(gpxUrl)
  }, [gpxUrl])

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
    const popup = new maplibregl.Popup({ className: 'pf-popup', maxWidth: '340px', offset: [0, -38], focusAfterOpen: false })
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

  // Fly to the routes when they're loaded.
  useEffect(() => {
    if (map && bounds) map.fitBounds(bounds, { ...FIT, duration: 900 })
  }, [map, routes])

  // Start with the trip it was opened on, or the sample, so there's
  // something to look at.
  useEffect(() => {
    if (tripId) loadTrip(tripId)
    else loadSample()
  }, [tripId])

  // A trip with no route yet opens on its center's forecast zones.
  const tripTrip = tripLoad?.status === 'ready' ? tripLoad : null
  useEffect(() => {
    if (!map || !zones || !tripTrip || tripTrip.hasRoute || !tripTrip.trip.avalanche_center) return
    const id = tripTrip.trip.avalanche_center
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
    for (const f of zones.features) {
      if (f.properties.center_id?.toLowerCase() !== id) continue
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
      for (const poly of polys)
        for (const [lon, lat] of poly[0]) {
          w = Math.min(w, lon)
          e = Math.max(e, lon)
          s = Math.min(s, lat)
          n = Math.max(n, lat)
        }
    }
    if (w < e) map.fitBounds([[w, s], [e, n]], { ...FIT, duration: 900 })
  }, [map, zones, tripTrip])

  async function loadTrip(id: string) {
    setTripLoad({ status: 'loading' })
    try {
      const [trip, plan, track] = await Promise.all([api.getTrip(id), api.getRoute(id, 'planned'), api.getRoute(id, 'recorded')])
      setRoutes({
        planned: plan ? { name: `${trip.title} plan`, geojson: plan.geojson } : null,
        recorded: track ? { name: `${trip.title} track`, geojson: track.geojson } : null,
      })
      setShown({ planned: true, recorded: true })
      setRouteError(null)
      setTripLoad({ status: 'ready', trip, hasRoute: !!(plan || track) })
    } catch (e) {
      setTripLoad({ status: 'error', message: isNotFound(e) ? 'That trip wasn’t found, or isn’t one of yours.' : `The trip couldn’t be loaded: ${String(e)}` })
    }
  }

  // Load the forecast zones once, the first time they're shown.
  useEffect(() => {
    if (!zonesShown || zones) return
    api
      .getAvalancheZones()
      .then((z) => {
        setZones(z)
        setZonesError(null)
      })
      .catch((e) => setZonesError(String(e)))
  }, [zonesShown, zones])

  // The forecast's issue date, from the first zone that has one.
  const zonesIssued = zones?.features.map((f) => f.properties.start_date).find((d) => d) ?? null

  async function loadSample() {
    try {
      const [plan, track] = await Promise.all(
        (['planned', 'recorded'] as const).map(async (slot) => {
          const res = await fetch(SAMPLE[slot].url)
          if (!res.ok) throw new Error(String(res.status))
          return { name: SAMPLE[slot].name, geojson: await withTerrainElevations(parseRouteFile(`${slot}.json`, await res.text())) }
        }),
      )
      setRoutes({ planned: plan, recorded: track })
      setShown({ planned: true, recorded: true })
      setRouteError(null)
    } catch {
      setRouteError('The sample trip couldn’t be loaded.')
    }
  }

  // A file with timestamps is a recorded track; one without is a plan.
  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const geojson = await withTerrainElevations(parseRouteFile(file.name, await file.text()))
      const slot: Slot = routeElapsedMs(geojson) !== null ? 'recorded' : 'planned'
      setRoutes((r) => ({ ...r, [slot]: { name: file.name.replace(/\.[^.]+$/, ''), geojson } }))
      setShown((v) => ({ ...v, [slot]: true }))
      setRouteError(null)
    } catch (err) {
      setRouteError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read as a route.')
    }
  }

  return (
    <div>
      {forecast && createPortal(<PointForecastCard state={forecast} />, popupEl)}
      {tripLoad && <TripBar load={tripLoad} />}
      <section className="card map-lab" aria-labelledby="map-lab-title">
        <div className="card-head">
          <h2 className="card-title" id="map-lab-title">
            Map lab
          </h2>
          <span className="help">Slope angle and 3D are on the map. These settings stay in this browser.</span>
        </div>

        <div className="map-lab-controls">
          <fieldset className="lab-group">
            <legend>Base map</legend>
            <div className="segmented segmented-sm" role="radiogroup" aria-label="Base map">
              {(['winter', 'topo'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={lab.basemap === b}
                  onClick={() => updateLab({ basemap: b })}
                >
                  {b === 'winter' ? 'Winter' : 'Topo'}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="lab-group" disabled={!winter}>
            <legend>Winter layers</legend>
            <div className="lab-checks">
              {(
                [
                  ['hillshade', 'Hillshade'],
                  ['contours', 'Contours'],
                  ['labels', 'Labels'],
                ] as const
              ).map(([key, name]) => (
                <label key={key} className="check">
                  <input type="checkbox" checked={lab[key]} onChange={(e) => updateLab({ [key]: e.target.checked })} />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="lab-group">
            <legend>Slope shading</legend>
            <label className="lab-range">
              Opacity
              <input
                type="range"
                min={0.2}
                max={0.9}
                step={0.05}
                value={lab.slopeOpacity}
                onChange={(e) => updateLab({ slopeOpacity: Number(e.target.value) })}
              />
              <output className="mono">{Math.round(lab.slopeOpacity * 100)}%</output>
            </label>
          </fieldset>

          <fieldset className="lab-group">
            <legend>3D relief</legend>
            <label className="lab-range">
              Scale
              <input
                type="range"
                min={1}
                max={2}
                step={0.1}
                value={lab.exaggeration}
                onChange={(e) => updateLab({ exaggeration: Number(e.target.value) })}
              />
              <output className="mono">×{lab.exaggeration.toFixed(1)}</output>
            </label>
          </fieldset>

          <fieldset className="lab-group">
            <legend>Trip</legend>
            <div className="lab-route">
              <button type="button" className="btn btn-sm" onClick={loadSample}>
                Red Lady Bowl
              </button>
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => fileInput.current?.click()}>
                Open a file…
              </button>
              {(['planned', 'recorded'] as const).map((slot) => (
                <label key={slot} className="check">
                  <input
                    type="checkbox"
                    checked={shown[slot]}
                    disabled={slot === 'planned' ? !planSource : !routes[slot]}
                    onChange={(e) => setShown((v) => ({ ...v, [slot]: e.target.checked }))}
                  />
                  {slot === 'planned' ? 'Plan' : 'Recorded'}
                </label>
              ))}
              {(routes.planned || routes.recorded) && (
                <button type="button" className="link-btn" onClick={() => setRoutes({ planned: null, recorded: null })}>
                  Clear
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept={ROUTE_FILE_ACCEPT}
              onChange={onFile}
              hidden
              aria-label="Route file (GPX, KML, or GeoJSON)"
            />
          </fieldset>

          <fieldset className="lab-group">
            <legend>Areas</legend>
            <div className="lab-route">
              <div className="segmented segmented-sm" role="radiogroup" aria-label="Area tool">
                {(
                  [
                    ['off', 'View'],
                    ['draw', 'Draw'],
                    ['edit', 'Edit'],
                  ] as const
                ).map(([m, name]) => (
                  <button key={m} type="button" role="radio" aria-checked={drawMode === m} onClick={() => setDrawMode(m)}>
                    {name}
                  </button>
                ))}
              </div>
              {/* Links keep their place when they don't apply, so the map below never shifts under a click. */}
              <button
                type="button"
                className={`link-btn${areas.length ? '' : ' is-held'}`}
                onClick={() => setAreas([])}
                disabled={!areas.length}
              >
                Clear
              </button>
              <button
                type="button"
                className={`link-btn${drawMode === 'edit' ? '' : ' is-held'}`}
                onClick={() => setAreas(areas.filter((a) => !selected.has(a.id)))}
                disabled={drawMode !== 'edit' || selected.size === 0}
              >
                Delete selected
              </button>
            </div>
          </fieldset>

          <fieldset className="lab-group">
            <legend>Line</legend>
            <div className="lab-route">
              <div className="segmented segmented-sm" role="radiogroup" aria-label="Line tool">
                {(
                  [
                    ['off', 'View'],
                    ['draw', 'Draw'],
                    ['edit', 'Edit'],
                  ] as const
                ).map(([m, name]) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={lineMode === m}
                    disabled={m === 'edit' && !liveLine}
                    onClick={() => setLineMode(m)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`link-btn${liveLine ? '' : ' is-held'}`}
                onClick={clearLine}
                disabled={!liveLine}
              >
                Clear
              </button>
            </div>
          </fieldset>
        </div>

        <TopoMap
          className="is-pick map-lab-map"
          label="Map lab: click a point for its forecast"
          view={{ center: DEFAULT_CENTER, zoom: 9 }}
          lab={lab}
          slopeKey="always"
          onReady={setMap}
          toggles={[
            { label: 'Avalanche forecast', pressed: zonesShown, onToggle: () => setZonesShown((v) => !v) },
            {
              label: 'SNOTEL',
              pressed: layers.snotel,
              onToggle: () => updateLayers({ snotel: !layers.snotel }),
              icon: <SnotelFlake />,
            },
            {
              label: 'Road weather',
              pressed: layers.road,
              onToggle: () => updateLayers({ road: !layers.road }),
              icon: <i className="cx-toggle-square" aria-hidden="true" />,
            },
          ]}
          overlay={<ConditionsKey snotel={snotel} road={road} />}
        />
        {zonesShown && (zonesError || zones) && (
          <p className="help" role="status">
            {zonesError
              ? 'The avalanche forecast couldn’t be loaded.'
              : `Avalanche forecast from Avalanche.org, each zone’s highest danger rating for the day${
                  zonesIssued ? `, issued ${new Date(zonesIssued).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''
                }.`}
          </p>
        )}

        {(drawMode !== 'off' || areas.length > 0) && (
          <div className="map-lab-areas">
            <p className="help" role="status">
              {drawMode === 'draw'
                ? drawing
                  ? 'Keep clicking to add corners. Click the first corner, or press Enter, to close the area. Esc cancels it.'
                  : 'Click the map to start an area, one corner per click.'
                : drawMode === 'edit'
                  ? 'Click an area to select it, then drag it, a corner, or the dot between two corners (which adds one). Right-click a corner to remove it.'
                  : 'Switch to Draw or Edit to change areas.'}
            </p>
            <AreaList areas={areas} onChange={setAreas} selected={selected} />
          </div>
        )}

        {lineMode !== 'off' && (
          <div className="map-lab-areas">
            <p className="help" role="status">
              {lineMode === 'draw'
                ? line.drawing
                  ? (
                      <>
                        Keep clicking to add points. Double-click, click the last point, or press Enter to finish. Esc
                        cancels the line.{' '}
                        <button type="button" className="link-btn" onClick={line.undo} disabled={!line.canUndo}>
                          Undo last point
                        </button>
                      </>
                    )
                  : liveLine
                    ? 'Click the map to start a new line. It replaces the one you drew once you finish it.'
                    : 'Click the map to start a line, one point per click.'
                : 'Drag a point, or the dot between two points (which adds one). Right-click a point to remove it. Click the line to show its points again.'}
            </p>
          </div>
        )}

        {routeError && (
          <p className="callout callout-error map-lab-note" role="alert">
            {routeError}
          </p>
        )}
        {main && (
          <div className="map-lab-route">
            <p className="route-legend">
              {recorded && (
                <span>
                  <i className="route-key" aria-hidden="true" />
                  {recorded.name}
                </span>
              )}
              {planned && (
                <span>
                  <i className={`route-key${recorded ? ' route-key-overlay' : ''}`} aria-hidden="true" />
                  {planned.name}
                  {liveRoute && gpxUrl && (
                    <>
                      {' '}
                      <a className="link-btn route-legend-link" href={gpxUrl} download="drawn-route.gpx">
                        Download GPX
                      </a>
                    </>
                  )}
                </span>
              )}
            </p>
            {mainDetails && (
              <RouteDetails
                geojson={mainDetails}
                overlay={recorded ? plannedDetails : null}
                lookup={!recorded && liveRoute && drawn.pending ? 'pending' : null}
                drawn={!recorded && !!liveRoute}
              />
            )}
            <p className="help">
              Sample files:{' '}
              <a className="link-btn" href={SAMPLE.planned.url} download>
                plan
              </a>
              ,{' '}
              <a className="link-btn" href={SAMPLE.recorded.url} download>
                recorded track
              </a>
              .
            </p>
          </div>
        )}
      </section>
    </div>
  )
}

// The trip the page was opened on, above the lab: its name and day, a way
// back to its plan, and a way out to the plain page.
function TripBar({ load }: { load: TripLoad }) {
  if (load.status === 'loading') return <p className="cx-trip" role="status">Loading the trip…</p>
  if (load.status === 'error')
    return (
      <p className="callout callout-error cx-trip-error" role="alert">
        {load.message}
      </p>
    )
  const { trip, hasRoute } = load
  const center = avalancheCenter(trip.avalanche_center)
  return (
    <div className="cx-trip">
      <p className="cx-trip-name">
        <span className="cx-trip-kind">Trip</span>
        <a className="source-link" href={formatRoute({ view: 'trips', sub: { kind: 'trip', id: trip.id, tab: 'plan' } })}>
          {trip.title}
        </a>
        <span className="cx-trip-meta">{formatTripDay(trip.start_date, trip.start_time)}</span>
      </p>
      <p className="help">
        {hasRoute
          ? 'Its routes are on the map. Click anywhere for the forecast there.'
          : center
            ? `No planned route yet, so the map opens on ${center.abbr}’s forecast zones. Click anywhere for the forecast there.`
            : 'No planned route yet. Click anywhere for the forecast there.'}
      </p>
      <a className="link-btn cx-trip-close" href={formatRoute({ view: 'conditions' })}>
        Close the trip
      </a>
    </div>
  )
}
