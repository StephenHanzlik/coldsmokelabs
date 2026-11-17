import { useId, useState } from 'react'
import { TripRoutes, missingRoutes } from '../api/useTripRoutes'
import RoutePrompt from './RoutePrompt'
import { RouteFileRow } from './RouteMapField'
import TripMap, { TripMapLayers, TripMapLegend } from './TripMap'

export interface PlaceValue {
  name: string
  lat: number | null
  lon: number | null
}

/** The trip map behind Tour's Where fields: what's on it, and the routes to prompt for. */
export interface WhereMap {
  layers: TripMapLayers
  routes: TripRoutes
}

// A place name plus an optional point, picked on the trip map: the route and
// every entry already placed, so the field record builds up on this one map.
// Above it, the prompt for the routes the trip doesn't have yet; below, each
// route file to replace or remove. A trip with nothing to draw keeps the map
// folded until asked for, so nobody gets an arbitrary map they didn't want.
export default function LocationPicker({
  value,
  onChange,
  map,
}: {
  value: PlaceValue
  onChange: (next: PlaceValue) => void
  map: WhereMap
}) {
  const id = useId()
  const { layers, routes } = map
  const hasPoint = value.lat !== null && value.lon !== null
  const hasContent = !!(layers.planned || layers.recorded || layers.pins.length)
  const [asked, setAsked] = useState(false)
  const showMap = hasContent || hasPoint || asked
  // Only a map with nothing on it folds away; fold or unfold it here.
  const foldable = !hasContent && !hasPoint && routes.status !== 'loading'

  return (
    <div className="field location">
      <label className="field-label" htmlFor={`${id}-name`}>
        Where
      </label>
      <input
        id={`${id}-name`}
        className="input"
        value={value.name}
        placeholder="e.g. Treeline bowl below the ridge"
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      <RoutePrompt missing={missingRoutes(routes, ['planned', 'recorded'])} routes={routes} />
      {routes.error && (
        <p className="callout callout-error" role="alert">
          {routes.error}
        </p>
      )}
      <div className="location-actions">
        {hasPoint ? (
          <>
            <span className="mono location-coords">
              {(value.lat as number).toFixed(4)}, {(value.lon as number).toFixed(4)}
            </span>
            <button type="button" className="link-btn" onClick={() => onChange({ ...value, lat: null, lon: null })}>
              Clear point
            </button>
          </>
        ) : foldable && !asked ? (
          <>
            <button type="button" className="link-btn" aria-expanded={false} onClick={() => setAsked(true)}>
              Place this entry on a map
            </button>
            <span className="help">It’s optional.</span>
          </>
        ) : (
          showMap && (
            <>
              <span className="help">Click the map to place this entry. It’s optional.</span>
              {foldable && (
                <button type="button" className="link-btn" aria-expanded onClick={() => setAsked(false)}>
                  Hide map
                </button>
              )}
            </>
          )
        )}
      </div>
      {showMap && (
        <>
          <TripMap
            className="route-map-box location-map"
            label="Trip map: click to place this entry"
            layers={layers}
            pick={{ point: hasPoint ? { lat: value.lat as number, lon: value.lon as number } : null, onPick: (lat, lon) => onChange({ ...value, lat, lon }) }}
          />
          {hasContent && <TripMapLegend layers={layers} />}
        </>
      )}
      {/* The trip's route files, small and below, as on Plan and Reflect. */}
      {[routes.planned, routes.recorded].map((r) => r && <RouteFileRow key={r.kind} route={r} routes={routes} />)}
    </div>
  )
}
