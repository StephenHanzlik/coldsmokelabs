import { ChangeEvent, useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { api } from '../api/client'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile, routeElapsedMs } from '../api/routeFile'
import type { MapArea, RouteGeoJSON, WeatherSummary } from '../api/types'
import { RouteDetails } from '../components/RouteMapField'
import { DEFAULT_LAB, MapLab } from '../map/maplibre'
import { withTerrainElevations } from '../map/terrainElevation'
import { DEFAULT_CENTER, usePickMarker } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { DrawMode, useDrawAreas } from '../map/useDrawAreas'
import AreaList from '../components/AreaList'

// Weather POC, and for now the map lab: try base maps and layers on one map,
// with a sample trip (Red Lady Bowl on Mount Emmons, Crested Butte: a plan and
// the track recorded on 2/20/2022, with field record labels) or files of your
// own. Clicking the map still looks up weather for that point, except while
// drawing or editing areas (a proof of concept: red areas drawn on the map,
// kept in this browser).

const SAMPLE = {
  planned: { url: '/samples/red-lady-bowl-planned.json', name: 'Red Lady Bowl plan' },
  recorded: { url: '/samples/red-lady-bowl-recorded.json', name: 'Red Lady Bowl, 2/20/2022' },
}
type Slot = keyof typeof SAMPLE
const LAB_KEY = 'companion.mapLab'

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

const AREAS_KEY = 'companion.mapLab.areas'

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

interface LoadedRoute {
  name: string
  geojson: RouteGeoJSON
}

export default function WeatherPoc() {
  const [position, setPosition] = useState<[number, number] | null>(null)
  const [weather, setWeather] = useState<WeatherSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [lab, updateLab] = useStoredLab()
  const [routes, setRoutes] = useState<Record<Slot, LoadedRoute | null>>({ planned: null, recorded: null })
  const [shown, setShown] = useState<Record<Slot, boolean>>({ planned: true, recorded: true })
  const [routeError, setRouteError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const winter = lab.basemap === 'winter'

  const [drawMode, setDrawMode] = useState<DrawMode>('off')
  const [areas, setAreas] = useStoredAreas()

  // Clicks draw or select areas while those are on, rather than looking up weather.
  usePickMarker(map, position ? { lat: position[0], lon: position[1] } : null, (lat, lon) => {
    if (drawMode === 'off') handleSelect(lat, lon)
  })
  // Drawn as in Debrief: the recorded track solid over the dashed plan.
  const recorded = shown.recorded ? routes.recorded : null
  const planned = shown.planned ? routes.planned : null
  const main = recorded ?? planned
  const overlay = recorded ? planned : null
  const { bounds } = useRouteLayers(map, main?.geojson ?? null, overlay?.geojson)
  const { drawing, selected } = useDrawAreas(map, drawMode, areas, setAreas)

  // Fly to the routes when they're loaded.
  useEffect(() => {
    if (map && bounds) map.fitBounds(bounds, { ...FIT, duration: 900 })
  }, [map, routes])

  // Start with the sample, so there's something to look at.
  useEffect(() => {
    loadSample()
  }, [])

  async function handleSelect(lat: number, lon: number) {
    setPosition([lat, lon])
    setWeather(null)
    setError(null)
    setLoading(true)
    try {
      const data = await api.getWeather(lat, lon)
      setWeather(data)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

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
      <p className="muted">
        NWS (api.weather.gov) point lookup POC — US coverage only, nothing here is persisted. Click the map
        to select a point.
      </p>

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
                    disabled={!routes[slot]}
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
              {drawMode === 'edit' && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setAreas(areas.filter((a) => !selected.has(a.id)))}
                  disabled={selected.size === 0}
                >
                  Delete selected
                </button>
              )}
              {areas.length > 0 && (
                <button type="button" className="link-btn" onClick={() => setAreas([])}>
                  Clear
                </button>
              )}
            </div>
          </fieldset>
        </div>

        <TopoMap
          className="is-pick map-lab-map"
          label="Map lab: click a point for weather"
          view={{ center: DEFAULT_CENTER, zoom: 9 }}
          lab={lab}
          slopeKey="always"
          onReady={setMap}
        />

        {(drawMode !== 'off' || areas.length > 0) && (
          <div className="map-lab-areas">
            <p className="help" role="status">
              {drawMode === 'draw'
                ? drawing
                  ? 'Keep clicking to add corners. Click the first corner, or press Enter, to close the area. Esc cancels it.'
                  : 'Click the map to start an area, one corner per click.'
                : drawMode === 'edit'
                  ? 'Click an area to select it, then drag it, a corner, or the dot between two corners (which adds one). Right-click a corner to remove it.'
                  : 'Switch to Draw or Edit to change areas. Clicking the map looks up weather.'}
            </p>
            <AreaList areas={areas} onChange={setAreas} selected={selected} />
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
                </span>
              )}
            </p>
            <RouteDetails geojson={main.geojson} overlay={overlay?.geojson} />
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

      <div className="card">
        <h3>Point data</h3>
        {!position && <p className="muted">No point selected yet.</p>}
        {position && (
          <p className="muted">
            {position[0].toFixed(4)}, {position[1].toFixed(4)}
          </p>
        )}
        {loading && <p className="muted">Fetching weather.gov data…</p>}
        {error && <p style={{ color: 'crimson' }}>{error}</p>}

        {weather && (
          <div>
            <p>
              <strong>
                {weather.city || 'Unknown location'}
                {weather.state ? `, ${weather.state}` : ''}
              </strong>
            </p>
            {weather.elevation_ft != null && (
              <p>
                Elevation: {Math.round(weather.elevation_ft)} ft ({Math.round(weather.elevation_m ?? 0)} m){' '}
                <span className="muted">
                  ({weather.elevation_source === 'usgs' ? 'USGS terrain data at this point' : 'estimated'})
                </span>
              </p>
            )}
            {weather.temp_f != null && (
              <p>
                Current: {Math.round(weather.temp_f)}°F ({weather.temp_c?.toFixed(1)}°C)
                {weather.conditions ? ` — ${weather.conditions}` : ''}
              </p>
            )}
            {weather.wind_kph != null && <p>Wind: {weather.wind_kph.toFixed(1)} km/h</p>}
            {weather.relative_humidity_pct != null && (
              <p>Humidity: {Math.round(weather.relative_humidity_pct)}%</p>
            )}
            {weather.station_id && (
              <p className="muted">
                Nearest station: {weather.station_id}
                {weather.station_distance_mi != null && ` (${weather.station_distance_mi.toFixed(1)} mi away)`}
                {weather.observed_at && ` · observed ${new Date(weather.observed_at).toLocaleString()}`}
              </p>
            )}

            {weather.forecast.length > 0 && (
              <div>
                <h4>Forecast</h4>
                {weather.forecast.map((p) => (
                  <div key={p.name} className="list-item">
                    <strong>{p.name}</strong>: {p.temperature}°{p.temperature_unit} — {p.short_forecast}
                    <div className="muted">
                      Wind {p.wind_speed} {p.wind_direction}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
