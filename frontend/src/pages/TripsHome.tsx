import { Fragment, useEffect, useState } from 'react'
import { api } from '../api/client'
import type { Trip, TripStatus } from '../api/types'
import { stateName } from '../api/states'
import { formatDate, formatDateRange } from '../api/format'
import { PHASES, isInProgress } from '../api/records'
import { TripReport, isEmptyReport, isSharedReport, loadTripReport, turnedAround } from '../api/tripReport'
import { Card } from '../components/Form'
import Icon from '../components/Icon'
import { OverviewCard, OvList, OvNote } from '../components/Overview'
import StatusMark from '../components/StatusMark'
import { ReportDetails, useNearViewport } from '../components/TripReport'
import CommunityTrips from './CommunityTrips'
import ViewSwitch, { useViewPreference } from '../components/ViewSwitch'
import { PhaseFrame } from './TripWorkspace'

// The Trips page before a trip is opened: your trips, or trips other tourers
// have shared, each as a table or as a list of reports. In the table a trip's
// name opens the trip and the rest of the row opens its report in place. The table or reports choice is one setting for both tabs,
// remembered in this browser.

export type TripsScope = 'yours' | 'community'

function ScopeControl({ scope, onScope, yours, community }: { scope: TripsScope; onScope: (s: TripsScope) => void; yours: number | null; community: number | null }) {
  return (
    <div className="segmented" role="tablist" aria-label="Whose trips">
      <button role="tab" aria-selected={scope === 'yours'} onClick={() => onScope('yours')}>
        Your trips
        {yours !== null && <span className="seg-count">{yours}</span>}
      </button>
      <button role="tab" aria-selected={scope === 'community'} onClick={() => onScope('community')}>
        Community
        {community !== null && <span className="seg-count">{community}</span>}
      </button>
    </div>
  )
}

// --- Your trips' reports ---------------------------------------------------------

// Reports are built from several requests, so keep each one for the visit.
const reportCache = new Map<string, Promise<TripReport>>()

function useTripReport(trip: Trip, enabled: boolean) {
  const [state, setState] = useState<{ report: TripReport | null; error: boolean }>({ report: null, error: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    const key = `${trip.id}:${trip.updated_at}`
    let p = reportCache.get(key)
    if (!p) {
      p = loadTripReport(trip)
      reportCache.set(key, p)
    }
    p.then(
      (report) => live && setState({ report, error: false }),
      () => {
        reportCache.delete(key)
        if (live) setState({ report: null, error: true })
      },
    )
    return () => {
      live = false
    }
  }, [trip, enabled, attempt])
  return { ...state, retry: () => setAttempt((n) => n + 1) }
}

function OwnReportBody({ trip, report, error, onRetry }: { trip: Trip; report: TripReport | null; error: boolean; onRetry: () => void }) {
  if (error) {
    return (
      <p className="callout callout-error">
        This trip’s report couldn’t be loaded.{' '}
        <button type="button" className="link-btn" onClick={onRetry}>
          Try again
        </button>
      </p>
    )
  }
  if (!report) return <p className="help report-loading">Loading the report…</p>
  if (isEmptyReport(report)) {
    return (
      <p className="help">
        Nothing to show yet. Avalanche problems come from Plan 2.0, the route from Plan 3.0 or a recorded track in Debrief, and
        the lesson from Debrief.
      </p>
    )
  }
  return <ReportDetails report={report} mapKey={trip.id} />
}

function OwnReportRow({ trip, colSpan, onOpen }: { trip: Trip; colSpan: number; onOpen: (id: string) => void }) {
  const { report, error, retry } = useTripReport(trip, true)
  return (
    <tr className="row-report" id={`report-${trip.id}`}>
      <td colSpan={colSpan}>
        <div className="row-report-body">
          <OwnReportBody trip={trip} report={report} error={error} onRetry={retry} />
          <div className="report-foot">
            <button className="btn btn-quiet btn-sm" onClick={() => onOpen(trip.id)}>
              Open trip
              <Icon name="arrow-right" size={14} />
            </button>
          </div>
        </div>
      </td>
    </tr>
  )
}

function YourTripsTable({ trips, sheets, onOpen }: { trips: Trip[]; sheets: Map<string, string>; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <div className="table-wrap">
      <table className="table table-trips table-yours table-expand">
        <thead>
          <tr>
            <th scope="col">Sheet</th>
            <th scope="col">Trip</th>
            <th scope="col">State</th>
            <th scope="col">Dates</th>
            <th scope="col">Phase</th>
            <th scope="col">
              <span className="sr-only">Report</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {trips.map((t) => {
            const isOpen = open.has(t.id)
            return (
              <Fragment key={t.id}>
                <tr onClick={() => toggle(t.id)} className={isOpen ? 'is-open' : undefined}>
                  <td className="mono cell-muted">{sheets.get(t.id)}</td>
                  <td>
                    <button className="row-link" onClick={(e) => (e.stopPropagation(), onOpen(t.id))}>
                      {t.title}
                    </button>
                  </td>
                  <td>{stateName(t.state) ?? '—'}</td>
                  <td className="cell-nowrap">{formatDateRange(t.start_date, t.end_date)}</td>
                  <td>
                    <StatusMark status={t.status} withLabel />
                  </td>
                  <td className="cell-chevron">
                    <button
                      type="button"
                      className="icon-btn row-toggle"
                      aria-expanded={isOpen}
                      aria-controls={`report-${t.id}`}
                      aria-label={`${isOpen ? 'Hide' : 'Show'} the report for ${t.title}`}
                      onClick={(e) => (e.stopPropagation(), toggle(t.id))}
                    >
                      <Icon name="chevron-down" size={16} />
                    </button>
                  </td>
                </tr>
                {isOpen && <OwnReportRow trip={t} colSpan={6} onOpen={onOpen} />}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function YourReportEntry({ trip, sheet, onOpen }: { trip: Trip; sheet: string; onOpen: (id: string) => void }) {
  const [ref, near] = useNearViewport<HTMLElement>()
  const { report, error, retry } = useTripReport(trip, near)
  return (
    <article ref={ref} className="entry entry-report">
      <div className="entry-when">
        <span className="mono">Sheet {sheet}</span>
        {trip.start_date ? (
          <time dateTime={trip.start_date}>{formatDate(trip.start_date)}</time>
        ) : (
          <span className="entry-when-sub">No date</span>
        )}
      </div>
      <div className="entry-body">
        <div className="badges">
          <span className="badge">
            <StatusMark status={trip.status} withLabel />
          </span>
          {report && turnedAround(report) && <span className="badge">Turned around</span>}
        </div>
        <h3 className="entry-title">
          <button className="row-link" onClick={() => onOpen(trip.id)}>
            {trip.title}
          </button>
        </h3>
        <p className="entry-where">
          <Icon name="pin" size={14} />
          {stateName(trip.state) ?? 'No state'} · {formatDateRange(trip.start_date, trip.end_date)}
          {report?.party ? ` · party of ${report.party}` : ''}
        </p>
        <OwnReportBody trip={trip} report={near ? report : null} error={error} onRetry={retry} />
      </div>
    </article>
  )
}

// --- Phase filter ----------------------------------------------------------------

type PhaseChoice = 'all' | TripStatus

// All, Planning, Ride, or Debriefed, each with its count and status mark.
function PhaseFilter({ trips, phase, onPhase }: { trips: Trip[]; phase: PhaseChoice; onPhase: (p: PhaseChoice) => void }) {
  const options: { value: PhaseChoice; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: trips.length },
    ...PHASES.map((p) => ({ value: p.status, label: p.statusLabel, count: trips.filter((t) => t.status === p.status).length })),
  ]
  return (
    <div className="list-filters">
      <div className="segmented segmented-sm phase-filter" role="group" aria-label="Phase">
        {options.map((o) => (
          <button key={o.value} aria-pressed={phase === o.value} onClick={() => onPhase(o.value)}>
            {o.value !== 'all' && <StatusMark status={o.value} />}
            {o.label}
            <span className="seg-count">{o.count}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// --- Page ---------------------------------------------------------------------------

export default function TripsHome({
  scope,
  onScope,
  trips,
  sheets,
  loading,
  error,
  onOpen,
  onNew,
  onRetry,
}: {
  scope: TripsScope
  onScope: (s: TripsScope) => void
  trips: Trip[]
  sheets: Map<string, string>
  loading: boolean
  error: string | null
  onOpen: (id: string) => void
  onNew: () => void
  onRetry: () => void
}) {
  const [view, setView] = useViewPreference()
  const [phase, setPhase] = useState<PhaseChoice>('all')
  const shown = phase === 'all' ? trips : trips.filter((t) => t.status === phase)
  const [communityCount, setCommunityCount] = useState<number | null>(null)

  // Reports are rebuilt each time the page is visited, so edits made inside a
  // trip show up when you come back.
  useEffect(() => {
    reportCache.clear()
  }, [])

  const header = (
    <header className="trip-head">
      <div className="trip-head-text">
        <h1>Trips</h1>
        <p className="trip-meta">
          {loading ? 'Loading…' : `${trips.length} ${trips.length === 1 ? 'trip' : 'trips'} · ${trips.filter(isInProgress).length} in progress`}
        </p>
      </div>
      <div className="trip-head-actions">
        <ScopeControl scope={scope} onScope={onScope} yours={loading ? null : trips.length} community={communityCount} />
        {scope === 'yours' && (
          <button className="btn btn-accent" onClick={onNew}>
            <Icon name="plus" size={14} />
            New trip
          </button>
        )}
      </div>
    </header>
  )

  if (scope === 'community') {
    return (
      <CommunityTrips
        header={header}
        view={view}
        onView={setView}
        onCount={setCommunityCount}
      />
    )
  }

  return (
    <PhaseFrame header={header} aside={<YourOverview trips={trips} sheets={sheets} loading={loading} onOpen={onOpen} />}>
      <CommunityCount onCount={setCommunityCount} />
      {error ? (
        <div className="card card-pad">
          <p className="callout callout-error">Couldn’t load trips. {error}</p>
          <button className="btn btn-quiet" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="skeleton-list" aria-label="Loading trips">
          <span />
          <span />
          <span />
        </div>
      ) : trips.length === 0 ? (
        <div className="card empty empty-lg">
          <p className="empty-title">Plan your first trip</p>
          <p>
            Each trip moves through Plan, Ride, and Debrief. Start with the plan at your desk: who’s going, the hazard, your terrain
            choices, and an emergency plan.
          </p>
          <button className="btn btn-accent" onClick={onNew}>
            <Icon name="plus" size={14} />
            New trip
          </button>
        </div>
      ) : (
        <Card title="All trips" aside={<ViewSwitch view={view} onView={setView} />}>
          <PhaseFilter trips={trips} phase={phase} onPhase={setPhase} />
          {shown.length === 0 ? (
            <p className="list-empty">No trips in {PHASES.find((p) => p.status === phase)?.statusLabel ?? 'this phase'}.</p>
          ) : view === 'table' ? (
            <YourTripsTable trips={shown} sheets={sheets} onOpen={onOpen} />
          ) : (
            <div className="feed">
              {shown.map((t) => (
                <YourReportEntry key={t.id} trip={t} sheet={sheets.get(t.id) ?? '—'} onOpen={onOpen} />
              ))}
            </div>
          )}
        </Card>
      )}
    </PhaseFrame>
  )
}

// Fills in the Community tab's count while you're on Your trips.
function CommunityCount({ onCount }: { onCount: (n: number) => void }) {
  useEffect(() => {
    let live = true
    api.listCommunityTrips().then(
      (items) => live && onCount(items.filter(isSharedReport).length),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [onCount])
  return null
}

function YourOverview({
  trips,
  sheets,
  loading,
  onOpen,
}: {
  trips: Trip[]
  sheets: Map<string, string>
  loading: boolean
  onOpen: (id: string) => void
}) {
  const planning = trips.filter((t) => t.status === 'planning')
  const riding = trips.filter((t) => t.status === 'active')
  const done = trips.filter((t) => t.status === 'debriefed')
  const today = new Date().toISOString().slice(0, 10)
  const next = [...planning].filter((t) => t.start_date && t.start_date >= today).sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0]

  return (
    <OverviewCard label="Trips overview" title="Your trips" meta="All seasons">
      <OvList
        rows={[
          { label: 'Planning', value: loading ? '—' : planning.length, empty: loading || planning.length === 0 },
          { label: 'In Ride, not yet debriefed', value: loading ? '—' : riding.length, empty: loading || riding.length === 0 },
          { label: 'Debriefed', value: loading ? '—' : done.length, empty: loading || done.length === 0 },
          {
            label: 'Next trip',
            value: loading ? '—' : next ? `${formatDate(next.start_date)} · ${sheets.get(next.id)}` : 'None scheduled',
            empty: loading || !next,
          },
        ]}
      />
      {riding.length > 0 && (
        <>
          <h3 className="ov-subhead">Waiting for a debrief</h3>
          <ul className="ov-decisions">
            {riding.map((t) => (
              <li key={t.id}>
                <button className="ov-link" onClick={() => onOpen(t.id)}>
                  {t.title}
                </button>
                <span className="mono">{sheets.get(t.id)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <OvNote>A trip moves to Ride when its plan is signed off, and to Debriefed when the debrief is submitted.</OvNote>
    </OverviewCard>
  )
}
