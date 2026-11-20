import type { AvalancheProblem } from '../api/planForm'
import { TERRAIN_EXPOSURES } from '../api/planForm'
import type { RouteRunout, RunoutFinding } from '../api/types'
import { boundsOf } from '../map/useRouteLayers'
import { RUNOUT_RED, RUNOUT_STEEP, RUNOUT_TERRAIN } from '../map/useRunoutLayers'
import type { LngLatBoundsLike } from 'maplibre-gl'

// A finished avalanche path check's map key, summary, and findings, under
// its map: Plan's check (RunoutCheck) and the Flow-Py playground. A finding
// clicked calls onShow with the key to outline and the bounds to fit.

const MI = 1609.344
const miles = (m: number) => (m / MI).toFixed(1)

export const RUNOUT_ERRORS: Record<string, string> = {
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

export default function RunoutFindings({
  runout,
  problems,
  focus,
  onShow,
}: {
  runout: RouteRunout
  problems: AvalancheProblem[]
  focus: string | null
  onShow: (key: string, bounds: LngLatBoundsLike | null) => void
}) {
  const show = (f: RunoutFinding, key: string) => onShow(f.path_id ?? key, findingBounds(f, runout))
  return (
    <>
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
  )
}
