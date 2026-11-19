import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { DEFAULT_LAB, IMAGERY_LAYER, MAX_ZOOM, MapLab, SLOPE_LAYER, TERRAIN_SOURCE, applyLab, maplibregl, showImagery, topoStyle } from './maplibre'
import { SLOPE_BANDS, SLOPE_MIN_ZOOM } from './slope'
import { setSlopeShading, useSlopeShading } from './slopePref'

// Every map in the app: the Winter base, zoom buttons, a scale, and four
// toggles: Slope angle (avalanche slope-angle shading and its key), 3D
// (raises the terrain and tilts the map), Satellite (aerial photography over
// the base), and Full screen. Pages draw their own things (a route, a picked
// point) on the map handed to `onReady`; lines and markers follow the ground
// in 3D. A page can add toggles of its own to the row (Reflect's Plan, the
// Conditions page's data layers) and a key under it, so they're there in full
// screen too, and can leave out Slope angle, 3D, and Satellite (the
// Conditions page does).

/** Tilt when 3D turns on: steep enough to read the relief, low enough to keep the route in view. */
const TILT_3D = 60
/** Tile detail toward the horizon in 3D: at most this many zoom levels on screen... */
const LOD_LEVELS = 2.5
/** ...within this many times the tiles a flat view loads. */
const LOD_TILE_RATIO = 4
/** Turning 3D on from further out zooms in to here: any further and the relief is too small to read. */
const ZOOM_3D = 11

/** A page's own toggle in the map's row, after 3D. */
export interface MapToggle {
  label: string
  pressed: boolean
  onToggle: () => void
  icon?: ReactNode
  /** An extra class on the chip, for a toggle that should stand out. */
  className?: string
}

export type TopoView =
  | { center: [number, number]; zoom: number } // [lon, lat]
  | { bounds: LngLatBoundsLike }

/** Fitting bounds: clear of the toggles, zoom buttons, and attribution (embedded maps show no slope key). */
export const FIT = { padding: { top: 56, right: 52, bottom: 44, left: 28 }, maxZoom: 15 }

export type FitOptions = typeof FIT

/** Fitting a map with labelled pins: room on the right for the labels, which run right of each pin. */
export const FIT_PINS: FitOptions = { ...FIT, padding: { ...FIT.padding, right: 180 } }

function showSlope(map: MapLibreMap, on: boolean) {
  map.setLayoutProperty(SLOPE_LAYER, 'visibility', on ? 'visible' : 'none')
}

// 2D is a north-up sheet; 3D lets you turn and tilt it (right-drag or
// Ctrl-drag, two fingers on touch, Shift + arrows on the keyboard).
function allowTurning(map: MapLibreMap, on: boolean) {
  if (on) {
    map.dragRotate.enable()
    map.touchPitch.enable()
    map.touchZoomRotate.enableRotation()
    map.keyboard.enableRotation()
  } else {
    map.dragRotate.disable()
    map.touchPitch.disable()
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
  }
}

// The default relief is true scale (DEFAULT_LAB.exaggeration): exaggerated
// relief makes every slope look steeper than its shading says.
const terrain = (exaggeration: number) => ({ source: TERRAIN_SOURCE, exaggeration })

/** Raises or lowers the terrain; the style must have loaded. */
function show3d(map: MapLibreMap, on: boolean, animate: boolean, exaggeration: number) {
  map.setTerrain(on ? terrain(exaggeration) : null)
  allowTurning(map, on)
  const camera = on
    ? { pitch: TILT_3D, zoom: Math.max(map.getZoom(), ZOOM_3D) }
    : { pitch: 0, bearing: 0 }
  if (animate) map.easeTo({ ...camera, duration: 900 })
  else map.jumpTo(camera)
}

function FullScreenIcon({ exit }: { exit: boolean }) {
  // Corners pointing out to enter, in to leave.
  const d = exit
    ? 'M5 1v4H1M11 1v4h4M5 15v-4H1M11 15v-4h4'
    : 'M1 5V1h4M15 5V1h-4M1 11v4h4M15 11v4h-4'
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// Full screen uses the browser's Fullscreen API where it has one, and
// otherwise (iPhone Safari) fills the window, with Escape to leave.
const nativeFullScreen = () => typeof document !== 'undefined' && document.fullscreenEnabled

// A photograph: a frame with a ridge and the sun in it.
function SatelliteIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2 12 6.2 7.4l2.6 2.8 1.7-1.6 3 3.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="11" cy="5.6" r="1.2" fill="currentColor" />
    </svg>
  )
}

function MountainIcon() {
  return (
    <svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true">
      <path d="M1 11 6 3l3 4.5L11 5l4 6Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  )
}

export default function TopoMap({
  view,
  onReady,
  cooperative = false,
  label,
  className = '',
  style,
  lab: labProp,
  slopeKey = 'full-screen',
  slopeToggle = true,
  reliefToggle = true,
  imageryToggle = true,
  fit = FIT,
  toggles = [],
  overlay,
  veil,
}: {
  /** Where the map opens. Read once; move the map through `onReady`'s map after that. */
  view: TopoView
  /** Called with the map once its style has loaded, and with null when it goes away. */
  onReady?: (map: MapLibreMap | null) => void
  /** Ctrl/⌘ + scroll to zoom and two fingers to pan, so the page scrolls past the map. */
  cooperative?: boolean
  label: string
  className?: string
  style?: CSSProperties
  /** Base map and layers (the Conditions page's map lab); other pages get the defaults. */
  lab?: Partial<MapLab>
  /**
   * When the slope key shows, with shading on: 'always' (the Conditions page), or
   * only in full screen (embedded maps, where it would crowd a small box).
   */
  slopeKey?: 'always' | 'full-screen'
  /** Offer Slope angle. Without it the map shows no shading, whatever the shared preference says. */
  slopeToggle?: boolean
  /** Offer 3D. */
  reliefToggle?: boolean
  /** Offer Satellite. */
  imageryToggle?: boolean
  /** How a map opened on bounds fits them, then and when its box resizes. */
  fit?: FitOptions
  toggles?: MapToggle[]
  /** A page's own key or panel, under the toggles and slope key. */
  overlay?: ReactNode
  /**
   * A word over the whole map, said in a few words ("Loading SNOTEL
   * stations", "Zoom in to see SNOTEL stations"). While it's set, a light
   * grey veil covers the map, under the controls, with the words in a pill
   * in the middle, and a spinner beside them when `spinner` is set. The map
   * still pans and zooms through it.
   */
  veil?: { label: string; spinner?: boolean } | null
}) {
  const lab: MapLab = { ...DEFAULT_LAB, ...labProp }
  const labRef = useRef(lab)
  labRef.current = lab
  const container = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  // Full screen through the browser's API, or by filling the window.
  const [fullMode, setFullMode] = useState<false | 'native' | 'window'>(false)
  const full = fullMode !== false
  // The map once its style has loaded, and only then: layers can be changed.
  const loadedRef = useRef<MapLibreMap | null>(null)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const viewRef = useRef(view)
  viewRef.current = view
  const fitRef = useRef(fit)
  fitRef.current = fit
  const slopePref = useSlopeShading()
  const slopeOn = slopeToggle && slopePref
  const slopeRef = useRef(slopeOn)
  slopeRef.current = slopeOn
  const [tooFar, setTooFar] = useState(false)
  // 3D is per map, not remembered: it's for looking around, not a setting.
  const [is3d, setIs3d] = useState(false)
  const is3dRef = useRef(is3d)
  is3dRef.current = is3d
  // Satellite is per map too: the Winter sheet is the map; the photo is a look.
  const [imagery, setImagery] = useState(false)
  const imageryRef = useRef(imagery)
  imageryRef.current = imagery
  // Once someone moves the map (or tilts it), stop refitting it for them.
  const movedRef = useRef(false)

  useEffect(() => {
    const v = viewRef.current
    const map = new maplibregl.Map({
      container: container.current!,
      style: topoStyle(slopeRef.current, labRef.current),
      ...('bounds' in v
        ? { bounds: v.bounds, fitBoundsOptions: fitRef.current }
        : { center: v.center, zoom: v.zoom }),
      maxZoom: MAX_ZOOM,
      maxPitch: 70,
      cooperativeGestures: cooperative,
      // The credits as plain small print, always shown: compact mode's (i)
      // button padded out the corner and hid them on small maps.
      attributionControl: { compact: false },
    })
    mapRef.current = map
    // Starts as a north-up sheet; 3D turns rotating and tilting on.
    allowTurning(map, false)
    // The compass (hidden in 2D) shows the heading and tilt, and resets both.
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
    // Above the attribution, which can run the map's full width.
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 90 }), 'bottom-right')

    // A map opened on bounds keeps them in view as its box settles (a card
    // opening, a column reflowing), until someone moves it themselves.
    if ('bounds' in v) {
      const refit = () => {
        const now = viewRef.current
        if (!movedRef.current && 'bounds' in now) map.fitBounds(now.bounds, { ...fitRef.current, duration: 0 })
      }
      map.on('resize', refit)
      map.on('movestart', (e: { originalEvent?: unknown }) => {
        if (e.originalEvent) movedRef.current = true
      })
    }

    // Raster tiles load at the rounded zoom, so shading shows from minzoom - 0.5.
    const syncZoom = () => setTooFar(Math.round(map.getZoom()) < SLOPE_MIN_ZOOM)
    syncZoom()
    map.on('zoomend', syncZoom)
    map.on('load', () => {
      // The preference may have changed while the style loaded.
      loadedRef.current = map
      // Tilted, distant ground is drawn from coarser tiles. Keep the topo and
      // slope tiles within fewer zoom levels of the centre than MapLibre's
      // default, so the far side doesn't drop into OpenTopoMap's brown
      // low-zoom tint or lose its shading; fog hides what's left.
      for (const id of ['topo', IMAGERY_LAYER, 'slope', 'ofm', 'contours', 'hillshade-dem']) {
        map.setSourceTileLodParams(LOD_LEVELS, LOD_TILE_RATIO, id)
      }
      // The lab may have changed while the style loaded.
      applyLab(map, labRef.current)
      showSlope(map, slopeRef.current)
      if (imageryRef.current) showImagery(map, true)
      if (is3dRef.current) show3d(map, true, true, labRef.current.exaggeration)
      onReadyRef.current?.(map)
    })

    return () => {
      onReadyRef.current?.(null)
      mapRef.current = null
      loadedRef.current = null
      map.remove()
    }
  }, [cooperative])

  useEffect(() => {
    if (loadedRef.current) showSlope(loadedRef.current, slopeOn)
  }, [slopeOn])

  // Lab changes after load: switch layers, and rescale raised terrain.
  const labKey = JSON.stringify(lab)
  useEffect(() => {
    const map = loadedRef.current
    if (!map) return
    applyLab(map, labRef.current)
    if (is3dRef.current) map.setTerrain(terrain(labRef.current.exaggeration))
  }, [labKey])

  // Track the browser's full screen (it can also be left with Escape).
  useEffect(() => {
    const sync = () =>
      setFullMode((mode) =>
        root.current && document.fullscreenElement === root.current ? 'native' : mode === 'native' ? false : mode,
      )
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  // Filling the window: Escape leaves, and the page stays put behind the map.
  useEffect(() => {
    if (fullMode !== 'window') return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFullMode(false)
    const overflow = document.body.style.overflow
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [fullMode])

  // Full screen has no page to scroll past, so plain scroll and one finger move the map.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !cooperative) return
    if (full) map.cooperativeGestures.disable()
    else map.cooperativeGestures.enable()
  }, [full, cooperative])

  async function toggleFull() {
    if (fullMode === 'native') {
      await document.exitFullscreen().catch(() => setFullMode(false))
    } else if (fullMode === 'window') {
      setFullMode(false)
    } else if (nativeFullScreen() && root.current) {
      // The browser can refuse (no user gesture, an iframe): fill the window instead.
      await root.current.requestFullscreen().catch(() => setFullMode('window'))
    } else {
      setFullMode('window')
    }
  }

  function toggleImagery() {
    const on = !imagery
    setImagery(on)
    if (loadedRef.current) showImagery(loadedRef.current, on)
  }

  function toggle3d() {
    const on = !is3d
    setIs3d(on)
    movedRef.current = true
    if (loadedRef.current) show3d(loadedRef.current, on, true, lab.exaggeration)
  }

  return (
    <div ref={root} className={`topo-map${is3d ? ' is-3d' : ''}${full ? ' is-full' : ''} ${className}`} style={style}>
      <div ref={container} className="topo-map-canvas" role="region" aria-label={label} aria-busy={veil?.spinner ? true : undefined} />
      {veil && (
        <div className="topo-veil" role="status">
          <span className="topo-veil-label">
            {veil.spinner && <i className="topo-spinner" aria-hidden="true" />}
            {veil.label}
          </span>
        </div>
      )}
      <div className="topo-slope">
        <div className="topo-toggles">
          {slopeToggle && (
            <button
              type="button"
              className="topo-toggle"
              aria-pressed={slopeOn}
              onClick={() => setSlopeShading(!slopeOn)}
            >
              <i className="topo-slope-swatch" aria-hidden="true" />
              Slope angle
            </button>
          )}
          {reliefToggle && (
            <button
              type="button"
              className="topo-toggle"
              aria-pressed={is3d}
              onClick={toggle3d}
            >
              <MountainIcon />
              3D
            </button>
          )}
          {imageryToggle && (
            <button type="button" className="topo-toggle" aria-pressed={imagery} onClick={toggleImagery}>
              <SatelliteIcon />
              Satellite
            </button>
          )}
          {toggles.map((t) => (
            <button
              key={t.label}
              type="button"
              className={`topo-toggle${t.className ? ` ${t.className}` : ''}`}
              aria-pressed={t.pressed}
              onClick={t.onToggle}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
          <button
            type="button"
            className="topo-toggle"
            aria-pressed={full}
            onClick={toggleFull}
          >
            <FullScreenIcon exit={full} />
            {full ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
        {is3d && <p className="topo-hint">Right-drag or Ctrl-drag to turn and tilt</p>}
        {/* The zoom-in hint shows on every map, so shading that hasn't
            appeared yet doesn't look broken; the bands follow slopeKey. */}
        {slopeOn && (tooFar || slopeKey === 'always' || full) && (
          <div className="topo-slope-key">
            {tooFar ? (
              <p>Zoom in to see slope angles</p>
            ) : (
              <ul aria-label="Slope angle key">
                {SLOPE_BANDS.map((b) => (
                  <li key={b.min}>
                    <i style={{ background: b.color }} aria-hidden="true" />
                    {b.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {overlay}
      </div>
    </div>
  )
}
