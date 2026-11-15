import { Fragment, ReactNode, useEffect, useMemo, useState } from 'react'
import { api } from '../api/client'
import type { CommunityTrip, TripStatus } from '../api/types'
import { US_STATES, stateName } from '../api/states'
import { formatDate, formatDateRange } from '../api/format'
import { communityReport, turnedAround } from '../api/tripReport'
import { Card } from '../components/Form'
import Icon from '../components/Icon'
import { OverviewCard, OvList, OvNote } from '../components/Overview'
import Rose, { problemColor } from '../components/Rose'
import StatusMark from '../components/StatusMark'
import { ProblemKeys, RecordCounts, ReportDetails, useNearViewport } from '../components/TripReport'
import { PhaseFrame } from './TripWorkspace'
import ViewSwitch, { TripsView } from '../components/ViewSwitch'

// Trips other tourers have shared, as a table or as reports. Sharing isn't
// built yet, so against the real API this is empty; mock mode shows sample
// shared trips (api/sampleCommunity.ts).

// The phase a trip was in when it was shared.
const SHARED_AT: Record<TripStatus, string> = {
  planning: 'Plan',
  active: 'Ride',
  debriefed: 'Debrief',
}

type PhaseFilter = 'all' | 'planning' | 'debriefed'

function useFilters(items: CommunityTrip[], yourStates: Set<string>) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState('')
  const [phase, setPhase] = useState<PhaseFilter>('all')
  const [nearYou, setNearYou] = useState(false)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(
      (t) =>
        (!q || t.title.toLowerCase().includes(q) || t.zone.toLowerCase().includes(q) || t.author.toLowerCase().includes(q)) &&
        (!state || t.state === state) &&
        (phase === 'all' || t.status === phase) &&
        (!nearYou || yourStates.has(t.state)),
    )
  }, [items, query, state, phase, nearYou, yourStates])
  return { shown, query, setQuery, state, setState, phase, setPhase, nearYou, setNearYou }
}

function Filters({ f, items, canNearYou }: { f: ReturnType<typeof useFilters>; items: CommunityTrip[]; canNearYou: boolean }) {
  const states = US_STATES.filter(([code]) => items.some((t) => t.state === code))
  return (
    <div className="community-filters">
      <label className="filter-search">
        <Icon name="search" size={15} />
        <input
          type="search"
          placeholder="Search trips, zones, or people"
          aria-label="Search shared trips"
          value={f.query}
          onChange={(e) => f.setQuery(e.target.value)}
        />
      </label>
      <select className="input input-sm" aria-label="State" value={f.state} onChange={(e) => f.setState(e.target.value)}>
        <option value="">All states</option>
        {states.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      <div className="segmented segmented-sm" role="group" aria-label="Shared at">
        {(
          [
            ['all', 'All'],
            ['planning', 'Plans'],
            ['debriefed', 'Debriefs'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} aria-pressed={f.phase === v} onClick={() => f.setPhase(v)}>
            {label}
          </button>
        ))}
      </div>
      {canNearYou && (
        <label className="check-inline">
          <input type="checkbox" checked={f.nearYou} onChange={(e) => f.setNearYou(e.target.checked)} />
          In states you tour
        </label>
      )}
    </div>
  )
}

function CommunityTable({ items }: { items: CommunityTrip[] }) {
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
      <table className="table table-trips table-community table-expand">
        <thead>
          <tr>
            <th scope="col">Trip</th>
            <th scope="col">Dates</th>
            <th scope="col">Shared at</th>
            <th scope="col">Problems</th>
            <th scope="col">Field record</th>
            <th scope="col">
              <span className="sr-only">Report</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => {
            const isOpen = open.has(t.id)
            return (
              <Fragment key={t.id}>
                <tr onClick={() => toggle(t.id)} className={isOpen ? 'is-open' : undefined}>
                  <td>
                    <button
                      className="row-link"
                      aria-expanded={isOpen}
                      aria-controls={`report-${t.id}`}
                      onClick={(e) => (e.stopPropagation(), toggle(t.id))}
                    >
                      {t.title}
                    </button>
                    <span className="row-sub">
                      {stateName(t.state)} · {t.author}, party of {t.party}
                    </span>
                  </td>
                  <td className="cell-nowrap">{formatDateRange(t.start_date, t.end_date)}</td>
                  <td className="cell-nowrap">
                    <StatusMark status={t.status} />
                    <span className="shared-at">{SHARED_AT[t.status]}</span>
                  </td>
                  <td>
                    <ProblemKeys problems={t.problems} />
                  </td>
                  <td className="cell-nowrap">
                    <RecordCounts r={t.records} />
                  </td>
                  <td className="cell-chevron" aria-hidden="true">
                    <Icon name="chevron-down" size={16} />
                  </td>
                </tr>
                {isOpen && (
                  <tr className="row-report" id={`report-${t.id}`}>
                    <td colSpan={6}>
                      <div className="row-report-body">
                        <ReportDetails report={communityReport(t)} mapKey={t.id} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function CommunityReportEntry({ t }: { t: CommunityTrip }) {
  const [ref, near] = useNearViewport<HTMLElement>()
  const report = useMemo(() => communityReport(t), [t])
  return (
    <article ref={ref} className="entry entry-report">
      <div className="entry-when">
        <span className="mono">{t.code}</span>
        <time dateTime={t.shared_at}>{formatDate(t.shared_at)}</time>
        <span className="entry-when-sub">Shared</span>
      </div>
      <div className="entry-body">
        <div className="badges">
          <span className="badge">
            <StatusMark status={t.status} />
            {SHARED_AT[t.status]}
          </span>
          {t.records.flags > 0 && (
            <span className="badge badge-flag">
              {t.records.flags} red flag{t.records.flags === 1 ? '' : 's'}
            </span>
          )}
          {turnedAround(report) && <span className="badge">Turned around</span>}
        </div>
        <h3 className="entry-title">{t.title}</h3>
        <p className="entry-where">
          <Icon name="pin" size={14} />
          {stateName(t.state)} · {t.zone} · {formatDateRange(t.start_date, t.end_date)} · {t.author}, party of {t.party}
        </p>
        {near ? <ReportDetails report={report} mapKey={t.id} /> : <div className="report-placeholder" />}
      </div>
    </article>
  )
}

const daysAgo = (date: string) => (Date.now() - new Date(date).getTime()) / 86_400_000

// What the community is reporting: problem types tallied across shared trips,
// with the most reported one drawn as the union of where authors put it.
function CommunityOverview({ items }: { items: CommunityTrip[] }) {
  const tally = new Map<string, { trips: number; cells: Set<string> }>()
  for (const t of items) {
    for (const p of t.problems) {
      const e = tally.get(p.type) ?? { trips: 0, cells: new Set<string>() }
      e.trips += 1
      p.cells.forEach((c) => e.cells.add(c))
      tally.set(p.type, e)
    }
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1].trips - a[1].trips)
  const top = ranked[0]
  const flags = items.reduce((n, t) => n + t.records.flags, 0)
  const states = [...new Set(items.map((t) => t.state))]

  return (
    <OverviewCard label="Community overview" title="Community trips" meta="Shared by other tourers">
      <OvList
        rows={[
          { label: 'Shared trips', value: items.length, empty: items.length === 0 },
          { label: 'Shared in the last 7 days', value: items.filter((t) => daysAgo(t.shared_at) <= 7).length },
          { label: 'Red flags logged', value: flags, empty: flags === 0 },
          { label: 'States', value: states.length ? states.join(', ') : '—', empty: states.length === 0 },
        ]}
      />
      {ranked.length > 0 && (
        <>
          <h3 className="ov-subhead">Problems reported</h3>
          <ul className="ov-decisions">
            {ranked.map(([type, e]) => (
              <li key={type}>
                <span>{type}</span>
                <span>
                  {e.trips} trip{e.trips === 1 ? '' : 's'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {top && (
        <div className="ov-roses ov-pulse">
          <figure className="ov-rose">
            <Rose cells={[...top[1].cells]} color={problemColor(0)} />
            <figcaption>
              <i style={{ background: problemColor(0) }} aria-hidden="true" />
              {top[0]}, everywhere authors recorded it
            </figcaption>
          </figure>
        </div>
      )}
      <OvNote>Shared trips are each author’s own record of their day, not a forecast. Check today’s forecast before you go.</OvNote>
    </OverviewCard>
  )
}

export default function CommunityTrips({
  header,
  view,
  onView,
  onCount,
  yourStates,
}: {
  header: ReactNode
  view: TripsView
  onView: (v: TripsView) => void
  onCount: (n: number) => void
  yourStates: Set<string>
}) {
  const [items, setItems] = useState<CommunityTrip[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const f = useFilters(items, yourStates)

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    api
      .listCommunityTrips()
      .then((list) => {
        if (!live) return
        const sorted = [...list].sort((a, b) => b.shared_at.localeCompare(a.shared_at))
        setItems(sorted)
        onCount(sorted.length)
      })
      .catch((e) => live && setError(String(e)))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [attempt, onCount])

  let body: ReactNode
  if (error) {
    body = (
      <div className="card card-pad">
        <p className="callout callout-error">Couldn’t load shared trips. {error}</p>
        <button className="btn btn-quiet" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </div>
    )
  } else if (loading) {
    body = (
      <div className="skeleton-list" aria-label="Loading shared trips">
        <span />
        <span />
        <span />
      </div>
    )
  } else if (items.length === 0) {
    body = (
      <div className="card empty empty-lg">
        <p className="empty-title">No shared trips yet</p>
        <p>
          When tourers share a trip, it shows up here with its route, the avalanche problems they planned for, and what they
          learned. Sharing your own trips is coming later.
        </p>
      </div>
    )
  } else {
    body = (
      <Card title="Shared trips" aside={<ViewSwitch view={view} onView={onView} />}>
        <Filters f={f} items={items} canNearYou={yourStates.size > 0} />
        {f.shown.length === 0 ? (
          <p className="community-empty">No shared trips match these filters.</p>
        ) : view === 'table' ? (
          <CommunityTable items={f.shown} />
        ) : (
          <div className="feed">
            {f.shown.map((t) => (
              <CommunityReportEntry key={t.id} t={t} />
            ))}
          </div>
        )}
      </Card>
    )
  }

  return (
    <PhaseFrame header={header} aside={<CommunityOverview items={items} />}>
      {body}
    </PhaseFrame>
  )
}
