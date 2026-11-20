import { useMemo, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import type { AvalancheProblem } from '../api/planForm'
import type { TripRoute } from '../api/types'
import { useRouteRunout } from '../api/useRouteRunout'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { useRunoutLayers } from '../map/useRunoutLayers'
import RunoutFindings, { RUNOUT_ERRORS } from './RunoutFindings'
import RunoutWorking from './RunoutWorking'

// Plan's avalanche path check, under the route map in Route and terrain:
// where avalanches could start above the planned route and how far they
// could run (the Flow-Py service, from 10 m elevation data and the plan's
// problems), judged against the plan's terrain exposure. Hidden where the
// server has no Flow-Py service.

export default function RunoutCheck({
  tripId,
  route,
  problems,
  exposure,
}: {
  tripId: string
  route: TripRoute | null
  problems: AvalancheProblem[]
  exposure: string
}) {
  const planKey = useMemo(
    () => JSON.stringify([route?.updated_at, exposure, problems.map((p) => [p.problem_type, p.size, p.cells])]),
    [route?.updated_at, exposure, problems],
  )
  const { state, start } = useRouteRunout(tripId, planKey)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const runout = state.status === 'ready' ? state.runout : null
  const { bounds } = useRouteLayers(map, route?.geojson ?? null)
  useRunoutLayers(map, runout, focus)

  if (!route || state.status === 'loading' || state.status === 'off') return null
  const { starting, error } = state
  const pending = runout?.status === 'pending'
  const done = runout?.status === 'done'
  // A current, finished check can only be cleared and run again; anything
  // else (none yet, stale, or failed) is checked again normally.
  const current = done && !runout.stale
  const label = !runout ? 'Check for avalanche paths' : current ? 'Clear and run again' : 'Check again'
  const show = (key: string, b: LngLatBoundsLike | null) => {
    setFocus(key)
    if (map && b) map.fitBounds(b, { ...FIT, maxZoom: 15.5 })
  }

  return (
    <section className="runout" aria-labelledby={`${tripId}-runout`}>
      <div className="runout-head">
        <h4 id={`${tripId}-runout`}>Avalanche paths</h4>
        {!pending && (
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => void start(current)}
            disabled={starting}
            title={current ? 'Clear this check and run the model again' : undefined}
          >
            {starting ? 'Starting…' : label}
          </button>
        )}
      </div>
      <p className="help">
        Models where avalanches could start above the planned route and how far they could run, from 10 m elevation data and the
        problems above. It’s a model, not an all-clear: it can miss small slopes, cornices, and anything the data can’t see.
      </p>

      {error && (
        <p className="callout callout-error" role="alert">
          {error}
        </p>
      )}
      {pending && <RunoutWorking startedAt={runout.started_at} />}
      {runout?.status === 'failed' && (
        <p className="callout callout-error" role="alert">
          {RUNOUT_ERRORS[runout.error ?? 'failed'] ?? RUNOUT_ERRORS.failed}
        </p>
      )}
      {runout?.stale && !pending && (
        <p className="callout">The route or the avalanche problems have changed since this check. Check again to bring it up to date.</p>
      )}

      {done && bounds && (
        <>
          <TopoMap className="route-map-box runout-map" label="Avalanche paths map" view={{ bounds }} cooperative onReady={setMap} fit={FIT} />
          <RunoutFindings runout={runout} problems={problems} focus={focus} onShow={show} />
        </>
      )}

    </section>
  )
}
