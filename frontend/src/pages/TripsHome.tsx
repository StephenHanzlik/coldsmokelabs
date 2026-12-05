import { useEffect, useRef, type ReactNode } from 'react'
import type { Trip } from '../api/types'
import { STATUSES } from '../api/records'
import {
  CommunityList,
  PhaseChoice,
  Sort,
  YourList,
  useCommunityList,
  useCommunityTrips,
  useFreshReports,
  useOpenSet,
  useOwnSummaries,
  useYourList,
} from '../api/tripLists'
import Icon from '../components/Icon'
import { CommunityTable, ExpandAll, YoursTable } from '../components/TripsTable'

// The Trips page before a trip is opened: your trips, or trips other tourers
// have shared. Each tab is one full-width, sortable table with its search and
// filters in a single toolbar row; a row opens its trip report in place, and
// in Your trips the name opens the trip. The tab names are the page title.
//
// Only submitted trips are shared. Community shows only when the backend turns
// it on (COMMUNITY_ENABLED); without it, Your trips is the page's only title.
// Mock mode shows sample shared trips (api/sampleCommunity.ts).

export type TripsScope = 'yours' | 'community'

function Search({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <label className="filter-search">
      <Icon name="search" size={15} />
      <input type="search" placeholder={placeholder} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

// All, Plan, Tour, Reflect, or Submitted, each with how many trips it holds.
function PhaseChips({ f }: { f: YourList }) {
  const options: { value: PhaseChoice; label: string }[] = [
    { value: 'all', label: 'All' },
    ...STATUSES.map((s) => ({ value: s.status as PhaseChoice, label: s.label })),
  ]
  return (
    <div className="filter-chips" role="group" aria-label="Phase">
      {options.map((o) => (
        <button key={o.value} type="button" className="filter-chip" aria-pressed={f.phase === o.value} onClick={() => f.setPhase(o.value)}>
          {o.label}
          <span className="filter-chip-n">{f.counts[o.value]}</span>
        </button>
      ))}
    </div>
  )
}

// Stands in for the sortable column headers once the table stacks on a phone.
function SortSelect<K extends string>({ sort, setSort, options }: { sort: Sort<K>; setSort: (s: Sort<K>) => void; options: { label: string; sort: Sort<K> }[] }) {
  const id = (s: Sort<K>) => `${s.key}:${s.dir}`
  return (
    <select
      className="input input-sm list-sort"
      aria-label="Sort by"
      value={id(sort)}
      onChange={(e) => {
        const picked = options.find((o) => id(o.sort) === e.target.value)
        if (picked) setSort(picked.sort)
      }}
    >
      {options.map((o) => (
        <option key={id(o.sort)} value={id(o.sort)}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function ToolbarEnd({ shown, total, filtered, children }: { shown: number; total: number; filtered: boolean; children: ReactNode }) {
  return (
    <div className="list-toolbar-end">
      {filtered && (
        <span className="help" role="status">
          {shown} of {total}
        </span>
      )}
      {children}
    </div>
  )
}

function NoMatches({ what, onReset }: { what: string; onReset: () => void }) {
  return (
    <p className="list-empty">
      No {what} match.{' '}
      <button type="button" className="link-btn" onClick={onReset}>
        Clear filters
      </button>
    </p>
  )
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="card card-pad">
      <p className="callout callout-error">{message}</p>
      <button className="btn btn-quiet" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

function Skeleton({ label }: { label: string }) {
  return (
    <div className="skeleton-list" aria-label={label}>
      <span />
      <span />
      <span />
    </div>
  )
}

function YourTrips({
  trips,
  sheets,
  loading,
  error,
  onOpen,
  onNew,
  onRetry,
}: {
  trips: Trip[]
  sheets: Map<string, string>
  loading: boolean
  error: string | null
  onOpen: (id: string) => void
  onNew: () => void
  onRetry: () => void
}) {
  const f = useYourList(trips, sheets)
  const summaries = useOwnSummaries(trips)
  const open = useOpenSet()
  // Your trips opens with every report expanded, once the trips arrive;
  // after that, rows fold and open as usual. Each report still loads only
  // when it nears the screen (Lazy in TripsTable).
  const expanded = useRef(false)
  useEffect(() => {
    if (expanded.current || loading || trips.length === 0) return
    expanded.current = true
    open.set(trips.map((t) => t.id))
  }, [loading, trips, open])

  if (error) return <LoadError message={`Couldn’t load trips. ${error}`} onRetry={onRetry} />
  if (loading) return <Skeleton label="Loading trips" />
  if (trips.length === 0) {
    return (
      <div className="card empty empty-lg">
        <p className="empty-title">Plan your first trip</p>
        <p>
          Each trip moves through Plan, Tour, and Reflect. Start with the plan at your desk: who’s going, the conditions, the route, and
          what you’ll do if something goes wrong.
        </p>
        <button className="btn btn-accent" onClick={onNew}>
          <Icon name="plus" size={14} />
          New trip
        </button>
      </div>
    )
  }

  return (
    <section className="card" aria-label="Your trips">
      <div className="list-toolbar">
        <Search value={f.query} onChange={f.setQuery} placeholder="Search trips" label="Search your trips" />
        <PhaseChips f={f} />
        <SortSelect
          sort={f.sort}
          setSort={f.setSort}
          options={[
            { label: 'Newest first', sort: { key: 'date', dir: 'desc' } },
            { label: 'Oldest first', sort: { key: 'date', dir: 'asc' } },
            { label: 'Trip name', sort: { key: 'title', dir: 'asc' } },
            { label: 'Phase', sort: { key: 'phase', dir: 'asc' } },
          ]}
        />
        <ToolbarEnd shown={f.shown.length} total={trips.length} filtered={f.filtered}>
          <ExpandAll ids={f.shown.map((t) => t.id)} open={open} />
        </ToolbarEnd>
      </div>
      {f.shown.length === 0 ? (
        <NoMatches what="trips" onReset={f.reset} />
      ) : (
        <YoursTable f={f} sheets={sheets} summaries={summaries} open={open} onOpen={onOpen} />
      )}
    </section>
  )
}

function CommunitySelects({ f }: { f: CommunityList }) {
  return (
    <>
      <select className="input input-sm" aria-label="State" value={f.state} onChange={(e) => f.setState(e.target.value)}>
        <option value="">All states</option>
        {f.states.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      <select className="input input-sm" aria-label="Avalanche problem" value={f.problem} onChange={(e) => f.setProblem(e.target.value)}>
        <option value="">All problems</option>
        {f.problems.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
    </>
  )
}

function CommunityTrips() {
  const { items, loading, error, retry } = useCommunityTrips()
  const f = useCommunityList(items)
  const open = useOpenSet()

  if (error) return <LoadError message={`Couldn’t load shared trips. ${error}`} onRetry={retry} />
  if (loading) return <Skeleton label="Loading shared trips" />
  if (items.length === 0) {
    return (
      <div className="card empty empty-lg">
        <p className="empty-title">No shared trips yet</p>
        <p>
          When tourers share a trip, it shows up here with its route, the avalanche problems they planned for, and what they
          learned. To share one of yours, submit it from Reflect and choose Shared.
        </p>
      </div>
    )
  }

  return (
    <>
      <section className="card" aria-label="Shared trips">
        <div className="list-toolbar">
          <Search value={f.query} onChange={f.setQuery} placeholder="Search trips, places, or people" label="Search shared trips" />
          <CommunitySelects f={f} />
          <SortSelect
            sort={f.sort}
            setSort={f.setSort}
            options={[
              { label: 'Newest first', sort: { key: 'date', dir: 'desc' } },
              { label: 'Oldest first', sort: { key: 'date', dir: 'asc' } },
              { label: 'Highest danger', sort: { key: 'danger', dir: 'desc' } },
              { label: 'Trip name', sort: { key: 'title', dir: 'asc' } },
            ]}
          />
          <ToolbarEnd shown={f.shown.length} total={items.length} filtered={f.filtered}>
            <ExpandAll ids={f.shown.map((t) => t.id)} open={open} />
          </ToolbarEnd>
        </div>
        {f.shown.length === 0 ? <NoMatches what="shared trips" onReset={f.reset} /> : <CommunityTable f={f} open={open} />}
      </section>
      <p className="help list-footnote">
        Shared trips are each author’s own record of their day, not a forecast. Check today’s forecast before you go.
      </p>
    </>
  )
}

export default function TripsHome({
  scope,
  onScope,
  community,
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
  community: boolean
  trips: Trip[]
  sheets: Map<string, string>
  loading: boolean
  error: string | null
  onOpen: (id: string) => void
  onNew: () => void
  onRetry: () => void
}) {
  useFreshReports()
  return (
    <div className="trips-home">
      {/* With Community off there's nothing to switch to, so the title is a
          plain page title, as on Conditions and the Route planner. */}
      <header className={community ? 'trips-head' : 'trips-head trips-head-plain'}>
        {community ? (
          <>
            <h1 className="sr-only">Trips</h1>
            <div className="title-tabs" role="tablist" aria-label="Whose trips">
              <button role="tab" aria-selected={scope === 'yours'} onClick={() => onScope('yours')}>
                Your trips
              </button>
              <button role="tab" aria-selected={scope === 'community'} onClick={() => onScope('community')}>
                Community
              </button>
            </div>
          </>
        ) : (
          <h1 className="page-title">Your trips</h1>
        )}
        {scope === 'yours' && (
          <button className="btn btn-accent" onClick={onNew}>
            <Icon name="plus" size={14} />
            New trip
          </button>
        )}
      </header>
      {scope === 'yours' ? (
        <YourTrips trips={trips} sheets={sheets} loading={loading} error={error} onOpen={onOpen} onNew={onNew} onRetry={onRetry} />
      ) : (
        <CommunityTrips />
      )}
    </div>
  )
}
