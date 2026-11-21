import { RefObject, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FieldEntry } from '../api/records'
import { FT_PER_M, formatElapsed, routeElapsedMs, routeStats } from '../api/routeFile'
import type { TripReport } from '../api/tripReport'
import { pinsOf } from '../map/useRecordPins'
import FieldEntryRow from './FieldEntryRow'
import Rose, { problemColor } from './Rose'
import RouteMap from './RouteMap'
import { CenterLink } from './TripPlace'

// The body of a trip report, shown when a Trips table row is opened, for your
// trips and for community trips. On the left the route map with the problem
// roses beside it, like a map sheet and its legend. On the right the route
// figures, one short note, and the field records (observations, snow tests,
// snow profiles, and notes), which scroll in the height the map sets so every
// open row stays about the same size.

const MI = 1609.344
const fmtFt = (m: number) => (Math.round((m * FT_PER_M) / 10) * 10).toLocaleString('en-US')

function Roses({ report }: { report: TripReport }) {
  if (report.problems.length === 0 && !report.side && !report.center) return null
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
      {report.center && (
        <p className="report-side">
          <span>Avalanche center</span>
          <CenterLink id={report.center} />
        </p>
      )}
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
  const recordId = useId()
  const main = report.recorded ?? report.planned
  const overlay = report.recorded ? report.planned : null
  const stats = useMemo(() => (main ? routeStats(main) : null), [main])
  const planStats = useMemo(() => (report.planned ? routeStats(report.planned) : null), [report.planned])
  const elapsed = useMemo(() => (report.recorded ? routeElapsedMs(report.recorded) : null), [report.recorded])
  const short = !!(stats && planStats && overlay && stats.distanceM < planStats.distanceM * 0.85)
  const hasRecord = report.record.length > 0
  const spots = report.plan?.spots ?? []
  const pins = useMemo(() => pinsOf(report.record), [report.record])

  return (
    <div className={`report${hasRecord ? ' has-record' : ''}`}>
      {main ? (
        <figure className={`report-figure${report.problems.length === 0 && !report.side ? ' is-map-only' : ''}`}>
          <div className="report-map">
            <RouteMap geojson={main} overlay={overlay} fitKey={mapKey} pins={pins}
              areas={report.plan?.areas}
              turnaround={report.plan?.turnaround}
              checkIns={report.plan?.checkIns}
            />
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
          <p className="help">No route yet. Add a planned route in Plan’s Route and terrain, or a recorded track in Reflect.</p>
        </div>
      )}

      <div className="report-notes">
        <div className="report-notes-fill">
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
              {elapsed !== null && (
                <div>
                  <dt>Time</dt>
                  <dd>{formatElapsed(elapsed)}</dd>
                </div>
              )}
            </dl>
          )}

          {report.party !== null && (
            <dl className="route-stats report-plan">
              <div>
                <dt>Party</dt>
                <dd>{report.party === 1 ? '1 member' : `${report.party} members`}</dd>
              </div>
            </dl>
          )}

          {report.note && (
            <p className="report-note">
              <span>{report.note.label}</span>
              {report.note.text}
            </p>
          )}

          {hasRecord || spots.length > 0 ? (
            <section className="report-record">
              <h3 className="report-record-head" id={recordId}>
                {hasRecord && spots.length > 0 ? 'Plan and field records' : hasRecord ? 'Field records' : 'Plan'}
                <span>
                  {[spots.length > 0 && `${spots.length} ${spots.length === 1 ? 'spot' : 'spots'}`, hasRecord && recordSummary(report.record)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </h3>
              {/* Focusable so the list can be scrolled from the keyboard. */}
              <div className="report-record-scroll" role="region" aria-labelledby={recordId} tabIndex={0}>
                <ol className="report-entries">
                  {spots.map((s) => (
                    <li key={`${s.kind}-${s.code}`} className="entry report-spot">
                      <div className="entry-when">
                        <span className="mono">{s.code}</span>
                      </div>
                      <div className="entry-body">
                        <strong>{s.title}</strong>
                        {s.meta && <span className="report-spot-meta">{s.meta}</span>}
                      </div>
                    </li>
                  ))}
                  {report.record.map((e) => (
                    <FieldEntryRow key={e.id} e={e} plotHeight={190} />
                  ))}
                </ol>
              </div>
            </section>
          ) : (
            <p className="help">No field records yet.</p>
          )}
        </div>
      </div>
    </div>
  )
}

// True once the element has come within a screen of the viewport, so a long
// run of open reports only loads (and draws maps for) the trips someone
// scrolls to.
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
