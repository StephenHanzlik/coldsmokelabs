import type { RoadWeatherResult, SnotelResult } from '../api/types'
import { LayerData, STATION_COLOURS } from '../map/useConditionLayers'

// The Conditions map's key for its station layers, under the map's toggles (so
// it goes into full screen with them): a line for each saying what it
// shows, or why it shows nothing.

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

export default function ConditionsKey({
  snotel,
  road,
}: {
  snotel: LayerData<SnotelResult>
  road: LayerData<RoadWeatherResult>
}) {
  if (snotel.status === 'off' && road.status === 'off') return null
  const failed = road.data?.sources.filter((s) => !s.ok) ?? []

  return (
    <div className="cx-key" aria-label="Weather layers key">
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
