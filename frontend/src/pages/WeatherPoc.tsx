import { ChangeEvent, useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { api } from '../api/client'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile } from '../api/routeFile'
import type { RouteGeoJSON, WeatherSummary } from '../api/types'
import { RouteDetails } from '../components/RouteMapField'
import { DEFAULT_LAB, MapLab } from '../map/maplibre'
import { DEFAULT_CENTER, usePickMarker } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'

// Weather POC, and for now the map lab: try base maps and layers on one map,
// with a sample tour (Red Lady Bowl on Mount Emmons, Crested Butte) or a GPX
// of your own. Clicking the map still looks up weather for that point.

const SAMPLE = { url: '/samples/red-lady-bowl.gpx', file: 'red-lady-bowl.gpx', name: 'Red Lady Bowl, Mount Emmons' }
const LAB_KEY = 'companion.mapLab'

// The lab's settings, remembered in this browser.
function useStoredLab(): [MapLab, (patch: Partial<MapLab>) => void] {
  const [lab, setLab] = useState<MapLab>(() => {
    try {
      return { ...DEFAULT_LAB, basemap: 'winter', ...JSON.parse(localStorage.getItem(LAB_KEY) ?? '{}') }
    } catch {
      return { ...DEFAULT_LAB, basemap: 'winter' }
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
  const [route, setRoute] = useState<LoadedRoute | null>(null)
  const [routeError, setRouteError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const winter = lab.basemap === 'winter'

  usePickMarker(map, position ? { lat: position[0], lon: position[1] } : null, handleSelect)
  const { bounds } = useRouteLayers(map, route?.geojson ?? null)

  // Fly to a route when one is loaded.
  useEffect(() => {
    if (map && route && bounds) map.fitBounds(bounds, { ...FIT, duration: 900 })
  }, [map, route])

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

  function showRoute(name: string, fileName: string, text: string) {
    try {
      setRoute({ name, geojson: parseRouteFile(fileName, text) })
      setRouteError(null)
    } catch (e) {
      setRouteError(e instanceof RouteFileError ? e.message : 'That file couldn’t be read as a route.')
    }
  }

  async function loadSample() {
    try {
      const res = await fetch(SAMPLE.url)
      if (!res.ok) throw new Error(String(res.status))
      showRoute(SAMPLE.name, SAMPLE.file, await res.text())
    } catch {
      setRouteError('The sample route couldn’t be loaded.')
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) showRoute(file.name.replace(/\.[^.]+$/, ''), file.name, await file.text())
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
            <legend>Route</legend>
            <div className="lab-route">
              <button type="button" className="btn btn-sm" onClick={loadSample}>
                Red Lady Bowl
              </button>
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => fileInput.current?.click()}>
                Open a GPX…
              </button>
              {route && (
                <button type="button" className="link-btn" onClick={() => setRoute(null)}>
                  Clear
                </button>
              )}
              <a className="link-btn" href={SAMPLE.url} download>
                Download sample
              </a>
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
        </div>

        <TopoMap
          className="is-pick map-lab-map"
          label="Map lab: click a point for weather"
          view={{ center: DEFAULT_CENTER, zoom: 9 }}
          lab={lab}
          onReady={setMap}
        />

        {routeError && (
          <p className="callout callout-error map-lab-note" role="alert">
            {routeError}
          </p>
        )}
        {route && (
          <div className="map-lab-route">
            <p className="map-lab-route-name">
              {route.name}
              {route.name === SAMPLE.name && (
                <span className="help"> Sample drawn from public elevation data, not a surveyed track. Not for navigation.</span>
              )}
            </p>
            <RouteDetails geojson={route.geojson} />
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
