import type { RouteRunout, RunoutFinding } from '../api/types'
import { boundsOf } from '../map/useRouteLayers'
import type { LngLatBoundsLike } from 'maplibre-gl'

// A finished avalanche path run's summary and findings, under Vertex's map
// (for either engine): where the route crosses the problems' paths, and,
// with showSteep, where the route itself is on a 30°+ slope. The summary
// line is always shown; the findings fold under it, closed until opened, to
// keep the page quiet. Each finding carries a dot in each of its problems'
// layer colours. A finding clicked calls onShow with the key to outline and
// the bounds to fit.

const MI = 1609.344
const miles = (m: number) => (m / MI).toFixed(1)

export const RUNOUT_ERRORS: Record<string, string> = {
  too_large: 'The route covers too much ground to check: with its 1.5 km margin, it must fit in 400 square kilometres.',
  no_elevation_data: 'There’s no 10 m elevation data for this route. The check covers the United States only.',
  failed: 'The check didn’t finish. Try again.',
}

export interface FindingProblem {
  // The problem's type, to name it, and its layer's colour.
  type: string
  color: string
}

const joinAnd = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

function describe(f: RunoutFinding, problems: FindingProblem[]): { what: string; why: string } {
  if (f.kind === 'steep_slope') {
    return {
      what: `${Math.round(f.max_slope_deg ?? 0)}° slope facing ${(f.aspects ?? []).join(', ')}`,
      why: 'The route itself is on avalanche terrain.',
    }
  }
  const types = [...new Set(f.problems.map((i) => problems[i]?.type.toLowerCase()).filter(Boolean))]
  const from = types.length ? `the ${joinAnd(types)} start zones` : 'these start zones'
  return { what: 'Under an avalanche path', why: `Avalanches from ${from} could reach here.` }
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

function Summary({ runout, findings, several }: { runout: RouteRunout; findings: RunoutFinding[]; several: boolean }) {
  const crossed = new Set(findings.flatMap((f) => (f.kind === 'runout_path' && f.path_id ? [f.path_id] : [])))
  const pathCount = crossed.size || (runout.paths?.features.length ?? 0)
  const crossings = findings.filter((f) => f.kind === 'runout_path').length
  const steep = findings.length - crossings
  const whose = several ? 'problems’' : 'problem’s'
  if (!findings.length) {
    return <span className="runout-summary">The route crosses none of the {whose} modelled paths.</span>
  }
  const parts = [
    crossings && `${crossings} ${crossings === 1 ? 'crossing' : 'crossings'} of the ${whose} paths`,
    steep && `${steep} ${steep === 1 ? 'stretch' : 'stretches'} on a 30°+ slope`,
  ].filter(Boolean)
  return (
    <span className="runout-summary">
      <strong>{parts.join(' and ')}</strong>
      {crossings ? `, from ${pathCount} ${pathCount === 1 ? 'path' : 'paths'}` : ''}.
    </span>
  )
}

export default function RunoutFindings({
  runout,
  problems,
  showSteep,
  focus,
  onShow,
}: {
  runout: RouteRunout
  // The problems the run was made with, by the index the findings use.
  problems: FindingProblem[]
  showSteep: boolean
  focus: string | null
  onShow: (key: string, bounds: LngLatBoundsLike | null) => void
}) {
  const findings = runout.findings.filter((f) => showSteep || f.kind !== 'steep_slope')
  const show = (f: RunoutFinding, key: string) => onShow(f.path_id ?? key, findingBounds(f, runout))
  const summary = <Summary runout={runout} findings={findings} several={problems.length > 1} />
  if (!findings.length) return <p className="runout-fold runout-fold-empty">{summary}</p>
  return (
    <details className="runout-fold">
      <summary>
        {summary}
        <span className="runout-fold-hint">
          <span className="runout-fold-open">Show the {findings.length === 1 ? 'finding' : `${findings.length} findings`}</span>
          <span className="runout-fold-close">Hide</span>
        </span>
      </summary>
      <ol className="runout-findings">
          {findings.map((f, i) => {
            const key = `steep-${f.from_m}`
            const { what, why } = describe(f, problems)
            const on = focus === (f.path_id ?? key)
            return (
              <li key={`${f.kind}-${f.path_id ?? ''}-${f.from_m}-${i}`}>
                <button type="button" className={`runout-finding${on ? ' is-on' : ''}`} onClick={() => show(f, key)}>
                  <span className={`runout-badge runout-badge-${f.severity}`}>{f.severity === 'flag' ? 'Flag' : 'Warn'}</span>
                  <span className="runout-where">
                    <span className="runout-dots" aria-hidden="true">
                      {f.problems.map((i) => problems[i] && <i key={i} style={{ background: problems[i].color }} />)}
                    </span>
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
    </details>
  )
}
