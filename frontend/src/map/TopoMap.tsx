import { CSSProperties, useEffect, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { MAX_ZOOM, SLOPE_LAYER, maplibregl, topoStyle } from './maplibre'
import { SLOPE_BANDS, SLOPE_MIN_ZOOM } from './slope'
import { setSlopeShading, useSlopeShading } from './slopePref'

// Every map in the app: the outdoor topo base, zoom buttons, a scale, and a
// Slope angle toggle that lays avalanche slope-angle shading over the terrain
// and shows its key. Pages draw their own things (a route, a picked point) on
// the map handed to `onReady`.

export type TopoView =
  | { center: [number, number]; zoom: number } // [lon, lat]
  | { bounds: LngLatBoundsLike }

/** Fitting bounds: clear of the slope toggle and key, zoom buttons, and attribution. */
export const FIT = { padding: { top: 72, right: 52, bottom: 44, left: 28 }, maxZoom: 15 }

function showSlope(map: MapLibreMap, on: boolean) {
  map.setLayoutProperty(SLOPE_LAYER, 'visibility', on ? 'visible' : 'none')
}

export default function TopoMap({
  view,
  onReady,
  cooperative = false,
  label,
  className = '',
  style,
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
}) {
  const container = useRef<HTMLDivElement>(null)
  // The map once its style has loaded, and only then: layers can be changed.
  const loadedRef = useRef<MapLibreMap | null>(null)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const viewRef = useRef(view)
  viewRef.current = view
  const slopeOn = useSlopeShading()
  const slopeRef = useRef(slopeOn)
  slopeRef.current = slopeOn
  const [tooFar, setTooFar] = useState(false)

  useEffect(() => {
    const v = viewRef.current
    const map = new maplibregl.Map({
      container: container.current!,
      style: topoStyle(slopeRef.current),
      ...('bounds' in v
        ? { bounds: v.bounds, fitBoundsOptions: FIT }
        : { center: v.center, zoom: v.zoom }),
      maxZoom: MAX_ZOOM,
      // A topo sheet reads north-up: no rotating or tilting.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: cooperative,
      attributionControl: { compact: true },
    })
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    // Above the attribution, which can run the map's full width.
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 90 }), 'bottom-right')

    // A map opened on bounds keeps them in view as its box settles (a card
    // opening, a column reflowing), until someone moves it themselves.
    if ('bounds' in v) {
      const refit = () => {
        const now = viewRef.current
        if ('bounds' in now) map.fitBounds(now.bounds, { ...FIT, duration: 0 })
      }
      const stopRefitting = (e: { originalEvent?: unknown }) => {
        if (e.originalEvent) map.off('resize', refit)
      }
      map.on('resize', refit)
      map.on('movestart', stopRefitting)
    }

    // Raster tiles load at the rounded zoom, so shading shows from minzoom - 0.5.
    const syncZoom = () => setTooFar(Math.round(map.getZoom()) < SLOPE_MIN_ZOOM)
    syncZoom()
    map.on('zoomend', syncZoom)
    map.on('load', () => {
      // The preference may have changed while the style loaded.
      loadedRef.current = map
      showSlope(map, slopeRef.current)
      onReadyRef.current?.(map)
    })

    return () => {
      onReadyRef.current?.(null)
      loadedRef.current = null
      map.remove()
    }
  }, [cooperative])

  useEffect(() => {
    if (loadedRef.current) showSlope(loadedRef.current, slopeOn)
  }, [slopeOn])

  return (
    <div className={`topo-map ${className}`} style={style}>
      <div ref={container} className="topo-map-canvas" role="region" aria-label={label} />
      <div className="topo-slope">
        <button
          type="button"
          className="topo-slope-btn"
          aria-pressed={slopeOn}
          onClick={() => setSlopeShading(!slopeOn)}
        >
          <i aria-hidden="true" />
          Slope angle
        </button>
        {slopeOn && (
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
      </div>
    </div>
  )
}
