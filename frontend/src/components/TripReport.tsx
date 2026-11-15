import { RefObject, useEffect, useMemo, useRef, useState } from 'react'
import type { FieldEntry } from '../api/records'
import { FT_PER_M, formatElapsed, routeElapsedMs, routeStats } from '../api/routeFile'
import type { TripReport } from '../api/tripReport'
import FieldEntryRow from './FieldEntryRow'
import Rose, { problemColor } from './Rose'
import RouteMap from './RouteMap'

// The body of a trip report: the route map with the problem roses beside it,
// like a map sheet and its legend, then the route figures, the field records
// (observations, snow tests, snow profiles, and notes) on request, and one
// short note. Used in an opened Trips table row
// and in the Reports view, for your trips and for community trips.

const MI = 1609.344
const fmtFt = (m: number) => (Math.round((m * FT_PER_M) / 10) * 10).toLocaleString('en-US')

export function ProblemKeys({ problems }: { problems: { type: string }[] }) {
  if (problems.length === 0) return <span className="cell-muted">—</span>
  return (
    <span className="pkeys" title={problems.map((p) => p.type).join(', ')}>
      {problems.map((p, i) => (
        <span key={`${p.type}-${i}`} className="pkey">
          <i style={{ background: problemColor(i) }} aria-hidden="true" />
          <span className="sr-only">{p.type}</span>
        </span>
      ))}
    </span>
  )
}

export function RecordCounts({ r }: { r: TripReport['records'] }) {
  if (r.obs + r.tests === 0) return <span className="cell-muted">None yet</span>
  return (
    <span className="rec-counts">
      <span className="mono">
        {r.obs} OBS · {r.tests} TEST
      </span>
      {r.flags > 0 && (
        <span className="badge badge-flag">
          {r.flags} red flag{r.flags === 1 ? '' : 's'}
        </span>
      )}
    </span>
  )
}

function Roses({ report }: { report: TripReport }) {
  if (report.problems.length === 0 && !report.side) return null
  return (
    <div className="report-roses" aria-label="Avalanche problems">
      {report.problems.map((p, i) => (
        <figure key={`${p.type}-${i}`}>
          <Rose cells={p.cells} color={problemColor(i)} />
          <figcaption>
            <i style={{ background: problemColor(i) }} aria-hidden="true" />
            {p.type}
          </figcaption>
        </figure>
      ))}
      {report.problems.length === 0 && <p className="report-none">No avalanche problems recorded.</p>}
      {report.side && (
        <p className="report-side">
          <span>{report.side.label}</span>
          {report.side.value}
        </p>
      )}
    </div>
  )
}

// "1 snow profile · 1 test · 2 obs · 1 note"
function recordSummary(record: FieldEntry[]): string {
  const count = (k: FieldEntry['kind']) => record.filter((e) => e.kind === k).length
  const parts: [number, string, string][] = [
    [count('profile'), 'snow profile', 'snow profiles'],
    [count('test'), 'test', 'tests'],
    [count('observation'), 'obs', 'obs'],
    [count('note'), 'note', 'notes'],
  ]
  return parts
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
    .join(' · ')
}

export function ReportDetails({ report, mapKey }: { report: TripReport; mapKey: string }) {
  const [showRecord, setShowRecord] = useState(false)
  const main = report.recorded ?? report.planned
  const overlay = report.recorded ? report.planned : null
  const stats = useMemo(() => (main ? routeStats(main) : null), [main])
  const planStats = useMemo(() => (report.planned ? routeStats(report.planned) : null), [report.planned])
  const elapsed = useMemo(() => (report.recorded ? routeElapsedMs(report.recorded) : null), [report.recorded])
  const short = !!(stats && planStats && overlay && stats.distanceM < planStats.distanceM * 0.85)

  return (
    <div className="report">
      {main ? (
        <figure className={`report-figure${report.problems.length === 0 && !report.side ? ' is-map-only' : ''}`}>
          <div className="report-map">
            <RouteMap geojson={main} overlay={overlay} fitKey={mapKey} />
            <p className="route-legend">
              {overlay ? (
                <>
                  <span>
                    <i className="route-key" aria-hidden="true" />
                    Recorded track
                  </span>
                  <span>
                    <i className="route-key route-key-overlay" aria-hidden="true" />
                    Planned route
                  </span>
                </>
              ) : report.recorded ? (
                <span>
                  <i className="route-key" aria-hidden="true" />
                  Recorded track
                </span>
              ) : (
                <span>
                  <i className="route-key" aria-hidden="true" />
                  Planned route, not yet skied
                </span>
              )}
            </p>
          </div>
          <Roses report={report} />
        </figure>
      ) : (
        <div className="report-noroute">
          <Roses report={report} />
          <p className="help">No route yet. Add a planned route in Plan 3.0, or a recorded track in Debrief.</p>
        </div>
      )}

      {stats && (
        <dl className="route-stats report-stats">
          <div>
            <dt>Distance</dt>
            <dd>
              {(stats.distanceM / MI).toFixed(1)} mi
              {overlay && planStats && <small> of {(planStats.distanceM / MI).toFixed(1)} planned</small>}
            </dd>
          </div>
          <div>
            <dt>Climb</dt>
            <dd>{stats.gainM !== null ? `+${fmtFt(stats.gainM)} ft` : '—'}</dd>
          </div>
          <div>
            <dt>High point</dt>
            <dd>
              {stats.highM !== null ? `${fmtFt(stats.highM)} ft` : '—'}
              {short && planStats?.highM != null && <small> of {fmtFt(planStats.highM)}</small>}
            </dd>
          </div>
          <div>
            <dt>{elapsed !== null ? 'Time' : 'Field record'}</dt>
            <dd>
              {elapsed !== null
                ? formatElapsed(elapsed)
                : report.records.obs + report.records.tests === 0
                  ? 'None yet'
                  : `${report.records.obs} obs, ${report.records.tests} tests`}
            </dd>
          </div>
        </dl>
      )}

      {report.record.length > 0 ? (
        <div className="report-record">
          <p className="report-record-toggle">
            <button type="button" className="link-btn" aria-expanded={showRecord} onClick={() => setShowRecord((v) => !v)}>
              {showRecord ? 'Hide field records' : 'Show field records'}
            </button>
            <span className="help">{recordSummary(report.record)}</span>
          </p>
          {showRecord && (
            <ol className="report-entries">
              {report.record.map((e) => (
                <FieldEntryRow key={e.id} e={e} plotHeight={190} />
              ))}
            </ol>
          )}
        </div>
      ) : (
        <p className="help report-record-none">No field records yet.</p>
      )}

      {report.note && (
        <p className="entry-why">
          <span>{report.note.label}</span>
          {report.note.text}
        </p>
      )}
    </div>
  )
}

// True once the element has come within a screen of the viewport, so a long
// Reports list only loads (and draws maps for) the trips someone scrolls to.
export function useNearViewport<T extends Element>(): [RefObject<T>, boolean] {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: '100% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  return [ref, near]
}
