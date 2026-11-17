import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { api } from '../api/client'
import { ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile, routeElapsedMs, routeToGpx } from '../api/routeFile'
import type { MapArea, RouteGeoJSON, ForecastZones } from '../api/types'
import { RouteDetails } from '../components/RouteMapField'
import { DEFAULT_LAB, MapLab } from '../map/maplibre'
import { withTerrainElevations } from '../map/terrainElevation'
import { DEFAULT_CENTER } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { useForecastZones } from '../map/useForecastZones'
import { DrawMode, useDrawAreas } from '../map/useDrawAreas'
import { LinePoint, useDrawLine } from '../map/useDrawLine'
import AreaList from '../components/AreaList'

// Conditions page: the map lab (try base maps and layers on one map, with a
// sample trip, Red Lady Bowl on Mount Emmons, Crested Butte: a plan and the
// track recorded on 2/20/2022, with field record labels, or files of your
// own) and Avalanche.org's forecast zones. Areas and a line drawn by hand are
// proofs of concept, kept in this browser: red areas drawn on the map, and a
// route line that stands in for the plan while there is one.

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

export default function ConditionsPage() {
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

  // Drawn as in Debrief: the recorded track solid over the dashed plan. A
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

  // Fly to the routes when they're loaded.
  useEffect(() => {
    if (map && bounds) map.fitBounds(bounds, { ...FIT, duration: 900 })
  }, [map, routes])

  // Start with the sample, so there's something to look at.
  useEffect(() => {
    loadSample()
  }, [])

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
          label="Map lab"
          view={{ center: DEFAULT_CENTER, zoom: 9 }}
          lab={lab}
          slopeKey="always"
          onReady={setMap}
          toggles={[{ label: 'Avalanche forecast', pressed: zonesShown, onToggle: () => setZonesShown((v) => !v) }]}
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
