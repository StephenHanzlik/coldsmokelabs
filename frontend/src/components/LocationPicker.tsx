import { useState } from 'react'
import { TripRoutes, missingRoutes } from '../api/useTripRoutes'
import RoutePrompt from './RoutePrompt'
import { RouteFileRow } from './RouteMapField'
import TripMap, { TripMapLayers, TripMapLegend } from './TripMap'
import type { Rings } from '../map/useDrawOutline'
import type { DrawMode } from '../map/useDrawAreas'

export interface PlaceValue {
  lat: number | null
  lon: number | null
}

/** An avalanche's outline on the entry map, with what was read from it ("Fall 880 ft"). */
export interface OutlineValue {
  value: Rings | null
  onChange: (next: Rings | null) => void
  summary?: string
}

/** The trip map behind Tour's entry forms: what's on it, and the routes to prompt for. */
export interface EntryMap {
  layers: TripMapLayers
  routes: TripRoutes
}

// An optional point, picked on the trip map: the route and every entry
// already placed, so the field record builds up on this one map.
// Above it, the prompt for the routes the trip doesn't have yet; below, each
// route file to replace or remove. A trip with nothing to draw keeps the map
// folded until asked for, so nobody gets an arbitrary map they didn't want.
export default function LocationPicker({
  value,
  onChange,
  map,
  outline,
}: {
  value: PlaceValue
  onChange: (next: PlaceValue) => void
  map: EntryMap
  /** An avalanche: its outline can be drawn on the map too. */
  outline?: OutlineValue
}) {
  const { layers, routes } = map
  const hasPoint = value.lat !== null && value.lon !== null
  const hasOutline = !!outline?.value
  const hasContent = !!(layers.planned || layers.recorded || layers.pins.length)
  const [asked, setAsked] = useState(false)
  const [outlineMode, setOutlineMode] = useState<DrawMode>('off')
  const showMap = hasContent || hasPoint || hasOutline || asked || outlineMode !== 'off'
  // Only a map with nothing on it folds away; fold or unfold it here.
  const foldable = !hasContent && !hasPoint && !hasOutline && outlineMode === 'off' && routes.status !== 'loading'
  const outlineHelp =
    outlineMode === 'draw'
      ? 'Click around the avalanche, from the crown down to the toe of the debris. Click the first corner to close it.'
      : outlineMode === 'edit'
        ? 'Drag the outline or its corners. Drag a dot between corners to add one.'
        : null

  return (
    <div className="field location">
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
            <button type="button" className="link-btn" onClick={() => onChange({ lat: null, lon: null })}>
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
          showMap &&
          outlineMode === 'off' && (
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
      {outline && (
        <div className="location-actions outline-actions">
          {hasOutline ? (
            <>
              <span className="outline-summary">
                <i className="area-key area-key-avalanche" aria-hidden="true" />
                {outline.summary ?? 'Avalanche outlined'}
              </span>
              <button type="button" className="link-btn" aria-pressed={outlineMode === 'edit'} onClick={() => setOutlineMode(outlineMode === 'edit' ? 'off' : 'edit')}>
                {outlineMode === 'edit' ? 'Done reshaping' : 'Reshape'}
              </button>
              <button type="button" className="link-btn" onClick={() => setOutlineMode('draw')} disabled={outlineMode === 'draw'}>
                Redraw
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  outline.onChange(null)
                  setOutlineMode('off')
                }}
              >
                Remove outline
              </button>
            </>
          ) : outlineMode === 'draw' ? (
            <button type="button" className="link-btn" onClick={() => setOutlineMode('off')}>
              Cancel outline
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-dashed btn-sm outline-start" onClick={() => setOutlineMode('draw')}>
                <i className="area-key area-key-avalanche" aria-hidden="true" />
                Outline the avalanche
              </button>
              <span className="help">Draw it on the map, from the crown to the toe of the debris. It’s optional.</span>
            </>
          )}
          {outlineHelp && <span className="help outline-help">{outlineHelp}</span>}
        </div>
      )}
      {showMap && (
        <>
          <TripMap
            className="route-map-box location-map"
            label="Trip map: click to place this entry"
            layers={layers}
            pick={{ point: hasPoint ? { lat: value.lat as number, lon: value.lon as number } : null, onPick: (lat, lon) => onChange({ lat, lon }) }}
            outline={
              outline
                ? {
                    outline: outline.value,
                    mode: outlineMode,
                    onChange: outline.onChange,
                    onFinish: () => setOutlineMode('off'),
                  }
                : undefined
            }
          />
          {hasContent && <TripMapLegend layers={layers} />}
        </>
      )}
      {/* The trip's route files, small and below, as on Plan and Reflect. */}
      {[routes.planned, routes.recorded].map((r) => r && <RouteFileRow key={r.kind} route={r} routes={routes} />)}
    </div>
  )
}
