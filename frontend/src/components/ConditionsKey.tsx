import type { ForecastGrid, RoadWeatherResult, SnotelResult } from '../api/types'
import { GRID_VARIABLES, GridVariable, gridVariable } from '../map/conditionLayers'
import { LayerData, STATION_COLOURS } from '../map/useConditionLayers'

// The Weather map's key for its data layers, under the map's toggles (so it
// goes into full screen with them): the forecast grid's variable and colour
// ramp, and a line for each station layer saying what it shows, or why it
// shows nothing.

function statusText(status: LayerData<unknown>['status'], what: string, error: string | null): string | null {
  switch (status) {
    case 'zoom':
      return `Zoom in to see ${what}`
    case 'loading':
      return 'Loading…'
    case 'error':
      return error ?? 'Couldn’t load'
    default:
      return null
  }
}

const hourText = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric' })

export default function ConditionsKey({
  grid,
  variable,
  onVariable,
  snotel,
  road,
}: {
  grid: LayerData<ForecastGrid>
  variable: GridVariable
  onVariable: (v: GridVariable) => void
  snotel: LayerData<SnotelResult>
  road: LayerData<RoadWeatherResult>
}) {
  if (grid.status === 'off' && snotel.status === 'off' && road.status === 'off') return null
  const def = gridVariable(variable)
  const lo = def.stops[0][0]
  const hi = def.stops[def.stops.length - 1][0]
  const gradient = `linear-gradient(90deg, ${def.stops.map(([v, c]) => `${c} ${((v - lo) / (hi - lo)) * 100}%`).join(', ')})`
  const gridNote = statusText(grid.status, 'the forecast grid', grid.error)
  const first = grid.data?.cells[0]?.valid_from
  const failed = road.data?.sources.filter((s) => !s.ok) ?? []

  return (
    <div className="cx-key" aria-label="Weather layers key">
      {grid.status !== 'off' && (
        <div className="cx-key-row cx-key-grid">
          <label className="cx-key-select">
            <span className="sr-only">Forecast grid shows</span>
            <select value={variable} onChange={(e) => onVariable(e.target.value as GridVariable)}>
              {GRID_VARIABLES.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <div className="cx-key-ramp" aria-hidden="true" style={{ background: gradient }} />
          <div className="cx-key-scale" aria-hidden="true">
            <span>{def.format(lo)}</span>
            <span>{def.format(hi)}+</span>
          </div>
          <p className="cx-key-note">
            {gridNote ?? (
              <>
                Open-Meteo model blend{first ? `, from ${hourText(first)}` : ''}
              </>
            )}
          </p>
        </div>
      )}
      {snotel.status !== 'off' && (
        <p className="cx-key-row">
          <i className="cx-key-dot" style={{ background: STATION_COLOURS.snotel }} aria-hidden="true" />
          <span>
            <b>SNOTEL</b> snow depth, 24 h change
            <span className="cx-key-note">
              {' '}
              {statusText(snotel.status, 'SNOTEL', snotel.error) ??
                `${snotel.data?.stations.length ?? 0} in view${snotel.data?.partial ? ', some without readings' : ''}`}
            </span>
          </span>
        </p>
      )}
      {road.status !== 'off' && (
        <p className="cx-key-row">
          <i className="cx-key-square" style={{ background: STATION_COLOURS.road }} aria-hidden="true" />
          <span>
            <b>Road weather</b> air temp, gusts
            <span className="cx-key-note">
              {' '}
              {statusText(road.status, 'road weather', road.error) ??
                `${road.data?.stations.length ?? 0} in view · ${road.data?.sources.map((s) => s.name).join(', ')}`}
              {failed.length > 0 && ` (${failed.map((s) => s.name).join(', ')} not answering)`}
            </span>
          </span>
        </p>
      )}
    </div>
  )
}
