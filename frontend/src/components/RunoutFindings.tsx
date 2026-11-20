import type { RouteRunout, RunoutFinding } from '../api/types'
import { boundsOf } from '../map/useRouteLayers'
import { RUNOUT_RED, RUNOUT_STEEP } from '../map/useRunoutLayers'
import type { LngLatBoundsLike } from 'maplibre-gl'

// A finished avalanche path run's map key, summary, and findings, under the
// Flow-Py playground's map: where the route crosses the problem's paths,
// and, with showSteep, where the route itself is on a 30°+ slope. A finding
// clicked calls onShow with the key to outline and the bounds to fit.

const MI = 1609.344
const miles = (m: number) => (m / MI).toFixed(1)

export const RUNOUT_ERRORS: Record<string, string> = {
  too_large: 'The route covers too much ground to check: with its 1.5 km margin, it must fit in 400 square kilometres.',
  no_elevation_data: 'There’s no 10 m elevation data for this route. The check covers the United States only.',
  failed: 'The check didn’t finish. Try again.',
}

function describe(f: RunoutFinding, problem: string): { what: string; why: string } {
  if (f.kind === 'steep_slope') {
    return {
      what: `${Math.round(f.max_slope_deg ?? 0)}° slope facing ${(f.aspects ?? []).join(', ')}`,
      why: 'The route itself is on avalanche terrain.',
    }
  }
  return { what: 'Under an avalanche path', why: `Avalanches from the ${problem.toLowerCase()} start zones could reach here.` }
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

function Summary({ runout, findings }: { runout: RouteRunout; findings: RunoutFinding[] }) {
  const pathCount = runout.paths?.features.length ?? 0
  const crossings = findings.filter((f) => f.kind === 'runout_path').length
  const steep = findings.length - crossings
  if (!findings.length) {
    return <p className="runout-summary">The route crosses none of the problem’s modelled paths.</p>
  }
  const parts = [
    crossings && `${crossings} ${crossings === 1 ? 'crossing' : 'crossings'} of the problem’s paths`,
    steep && `${steep} ${steep === 1 ? 'stretch' : 'stretches'} on a 30°+ slope`,
  ].filter(Boolean)
  return (
    <p className="runout-summary">
      <strong>{parts.join(' and ')}</strong>
      {crossings ? `, from ${pathCount} ${pathCount === 1 ? 'path' : 'paths'}` : ''}.
    </p>
  )
}

export default function RunoutFindings({
  runout,
  problem,
  showSteep,
  focus,
  onShow,
}: {
  runout: RouteRunout
  // The problem's type, to name it.
  problem: string
  showSteep: boolean
  focus: string | null
  onShow: (key: string, bounds: LngLatBoundsLike | null) => void
}) {
  const findings = runout.findings.filter((f) => showSteep || f.kind !== 'steep_slope')
  const show = (f: RunoutFinding, key: string) => onShow(f.path_id ?? key, findingBounds(f, runout))
  return (
    <>
      <ul className="runout-key" aria-label="Map key">
        <li>
          <i style={{ background: RUNOUT_RED }} /> Path from the problem’s start zones
        </li>
        {showSteep && (
          <li>
            <i className="runout-key-line" style={{ background: RUNOUT_STEEP }} /> Route on a 30°+ slope
          </li>
        )}
      </ul>
      <Summary runout={runout} findings={findings} />
      {findings.length > 0 && (
        <ol className="runout-findings">
          {findings.map((f, i) => {
            const key = `steep-${f.from_m}`
            const { what, why } = describe(f, problem)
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
