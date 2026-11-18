import type { PointForecast } from '../api/types'
import { pointSummary } from '../map/forecastChart'
import { feet } from '../map/pointForecast'
import { ForecastFoot, ForecastHead } from './ForecastCard'
import ForecastChart from './ForecastChart'

// The forecast for a clicked point, in a popup on the Conditions map, at the
// ground's elevation there: the same card as Plan's weather on the route,
// anchored on now instead of a trip day. The point up top (its elevation,
// the temperature now, and the snow either side of now in words), then the
// chart from 72 hours ago to 72 ahead. All from Open-Meteo, adjusted to the
// point's elevation; the past hours are the model's own run, not
// measurements.

export type PointForecastState =
  | { status: 'loading'; elevationFt: number | null }
  | { status: 'error'; message: string }
  | { status: 'ready'; forecast: PointForecast }

const KIND = 'Forecast at this point'

export default function PointForecastCard({ state }: { state: PointForecastState }) {
  if (state.status === 'loading') {
    return (
      <div className="pf fc" aria-busy="true">
        <ForecastHead sky={null} kind={KIND} title={state.elevationFt != null ? feet(state.elevationFt) : 'Reading the elevation…'} />
        <p className="fc-foot">Loading the forecast…</p>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="pf fc">
        <p className="fc-kind">{KIND}</p>
        <p className="pf-error" role="alert">
          {state.message}
        </p>
      </div>
    )
  }

  const f = state.forecast
  const next24 = f.periods.find((p) => p.from_hour === 0)
  return (
    <div className="pf fc">
      <ForecastHead
        sky={next24?.sky ?? null}
        kind={KIND}
        title={feet(f.elevation_ft)}
        soft={f.temp_now_f != null ? ` · ${f.temp_now_f}°F now` : undefined}
        sub={pointSummary(f.hourly, f.valid_from)}
      />
      <ForecastChart
        hourly={f.hourly}
        anchor={f.valid_from}
        mode="now"
        anchorLabel="Next 24 h"
        label={`At ${feet(f.elevation_ft)}.`}
      />
      <ForecastFoot model={f.model} attribution={f.attribution} />
    </div>
  )
}
