import { useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { AvalancheProblem } from '../api/planForm'
import { TERRAIN_EXPOSURES } from '../api/planForm'
import type { RouteRunout, RunoutFinding, TripRoute } from '../api/types'
import { useRouteRunout } from '../api/useRouteRunout'
import TopoMap, { FIT } from '../map/TopoMap'
import { boundsOf, useRouteLayers } from '../map/useRouteLayers'
import { RUNOUT_RED, RUNOUT_STEEP, RUNOUT_TERRAIN, useRunoutLayers } from '../map/useRunoutLayers'
import { useRunoutTuning } from '../api/auth'
import RunoutModelSettings from './RunoutModelSettings'
import RunoutWorking from './RunoutWorking'

// Plan's avalanche path check, under the route map in Route and terrain:
// where avalanches could start above the planned route and how far they
// could run (the Flow-Py service, from 10 m elevation data and the plan's
// problems), judged against the plan's terrain exposure. Hidden where the
// server has no Flow-Py service.

const MI = 1609.344
const miles = (m: number) => (m / MI).toFixed(1)

const ERRORS: Record<string, string> = {
  too_large: 'The route covers too much ground to check: with its 1.5 km margin, it must fit in 400 square kilometres.',
  no_elevation_data: 'There’s no 10 m elevation data for this route. The check covers the United States only.',
  failed: 'The check didn’t finish. Try again.',
}

const exposureName = (v: string) => TERRAIN_EXPOSURES.find((m) => m.value === v)?.short

function problemNames(ids: number[], problems: AvalancheProblem[]) {
  const names = ids.map((i) => problems[i]?.problem_type.trim() || `problem ${i + 1}`)
  return [...new Set(names)].join(', ').toLowerCase()
}

function describe(f: RunoutFinding, problems: AvalancheProblem[]): { what: string; why: string } {
  const named = problemNames(f.problems, problems)
  if (f.kind === 'steep_slope') {
    const what = `${Math.round(f.max_slope_deg ?? 0)}° slope facing ${(f.aspects ?? []).join(', ')}`
    switch (f.reason) {
      case 'problem_aspect':
        return { what, why: `On the aspects of the ${named}.` }
      case 'steep_35':
        return { what, why: 'Steep enough to flag on any aspect.' }
      default:
        return { what, why: 'The route is on avalanche terrain.' }
    }
  }
  return f.reason === 'problem_path'
    ? { what: 'Under an avalanche path', why: `Avalanches from the ${named} start zones could reach here.` }
    : { what: 'Under an avalanche path', why: 'Avalanches from steep terrain above could reach here.' }
}

function findingBounds(f: RunoutFinding, runout: RouteRunout) {
  if (f.kind === 'runout_path') {
    const g = runout.paths?.features.find((p) => p.properties.id === f.path_id)?.geometry
    if (!g) return null
    const rings = g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()
    return boundsOf(rings.flat())
  }
  const g = runout.steep?.features.find((s) => s.properties.from_m === f.from_m)?.geometry
  return g ? boundsOf(g.coordinates) : null
}

function Summary({ runout, problems }: { runout: RouteRunout; problems: AvalancheProblem[] }) {
  const flags = runout.findings.filter((f) => f.severity === 'flag').length
  const warns = runout.findings.length - flags
  const judged = exposureName(runout.terrain_exposure)
  const by = judged
    ? `for “${judged}”`
    : `as “${exposureName('avoid')}”, since the plan doesn’t pick how much avalanche terrain to take on`
  const pathCount = runout.paths?.features.length ?? 0
  const located = problems.filter((p) => p.problem_type.trim() && p.cells.length).length
  if (!runout.findings.length) {
    return (
      <p className="runout-summary">
        Nothing to flag {by}. {pathCount ? `${pathCount} modelled paths come near the route; none of them count under this choice.` : ''}
      </p>
    )
  }
  const parts = [flags && `${flags} ${flags === 1 ? 'flag' : 'flags'}`, warns && `${warns} ${warns === 1 ? 'warning' : 'warnings'}`].filter(Boolean)
  return (
    <p className="runout-summary">
      <strong>{parts.join(' and ')}</strong> {by}
      {located ? '' : '. No avalanche problem above has a type and a place on its rose, so only general steep terrain was modelled'}.
    </p>
  )
}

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
  const tuning = useRunoutTuning()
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
  const show = (f: RunoutFinding, key: string) => {
    setFocus(f.path_id ?? key)
    const b = runout && findingBounds(f, runout)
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
          {ERRORS[runout.error ?? 'failed'] ?? ERRORS.failed}
        </p>
      )}
      {runout?.stale && !pending && (
        <p className="callout">The route or the avalanche problems have changed since this check. Check again to bring it up to date.</p>
      )}

      {done && bounds && (
        <>
          <TopoMap className="route-map-box runout-map" label="Avalanche paths map" view={{ bounds }} cooperative onReady={setMap} fit={FIT} />
          <ul className="runout-key" aria-label="Map key">
            <li>
              <i style={{ background: RUNOUT_RED }} /> Path from a problem’s start zones
            </li>
            <li>
              <i style={{ background: RUNOUT_TERRAIN }} /> Path from other steep terrain
            </li>
            <li>
              <i className="runout-key-line" style={{ background: RUNOUT_STEEP }} /> Route on a 30°+ slope
            </li>
          </ul>
          <Summary runout={runout} problems={problems} />
          {runout.findings.length > 0 && (
            <ol className="runout-findings">
              {runout.findings.map((f, i) => {
                const key = `steep-${f.from_m}`
                const { what, why } = describe(f, problems)
                const on = focus === (f.path_id ?? key)
                return (
                  <li key={`${f.kind}-${f.path_id ?? ''}-${f.from_m}-${i}`}>
                    <button type="button" className={`runout-finding${on ? ' is-on' : ''}`} onClick={() => show(f, key)}>
                      <span className={`runout-badge runout-badge-${f.severity}`}>{f.severity === 'flag' ? 'Flag' : 'Warn'}</span>
                      <span className="runout-where">
                        Mile {miles(f.from_m)}
                        {f.to_m - f.from_m >= 0.05 * MI ? `–${miles(f.to_m)}` : ''}
                      </span>
                      <span className="runout-what">
                        <strong>{what}</strong> {why}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </>
      )}

      {tuning && <RunoutModelSettings runout={runout} busy={starting || pending} onRun={(m) => void start(true, m)} />}
    </section>
  )
}
