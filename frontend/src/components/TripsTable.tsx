import { Fragment, ReactNode } from 'react'
import type { Trip } from '../api/types'
import { stateName } from '../api/states'
import { CenterAbbr } from './TripPlace'
import { formatDateRange } from '../api/format'
import { TripReport, communityReport, isEmptyReport } from '../api/tripReport'
import {
  CommunityList,
  OpenSet,
  Sort,
  YourList,
  openLabel,
  problemNames,
  recordText,
  useMedia,
  useOwnReport,
} from '../api/tripLists'
import { profileHref } from '../api/community'
import type { CommunityAuthor } from '../api/types'
import Avatar from './Avatar'
import Icon from './Icon'
import StatusMark from './StatusMark'
import { ReportDetails, useNearViewport } from './TripReport'

// The Trips page tables: Your trips and Community. A row opens its report in
// place; in Your trips the name opens the trip itself. Below 1100px the
// secondary columns drop, and below 760px a row stacks as the trip over a
// line of details (the cell-* classes place the cells).

const TIGHT = '(max-width: 1100px)'

function SortTh<K extends string>({
  label,
  k,
  sort,
  onSort,
  className,
}: {
  label: string
  k: K
  sort: Sort<K>
  onSort: (k: K) => void
  className?: string
}) {
  const active = sort.key === k
  return (
    <th scope="col" className={className} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="th-sort" onClick={() => onSort(k)}>
        {label}
        <Icon name="chevron-down" size={13} className={`th-sort-arrow${active ? ' is-on' : ''}${active && sort.dir === 'asc' ? ' is-asc' : ''}`} />
      </button>
    </th>
  )
}

function Toggle({ id, title, isOpen, onToggle }: { id: string; title: string; isOpen: boolean; onToggle: () => void }) {
  return (
    <td className="cell-chevron">
      <button
        type="button"
        className="icon-btn row-toggle"
        aria-expanded={isOpen}
        aria-controls={`report-${id}`}
        aria-label={`${isOpen ? 'Hide' : 'Show'} the report for ${title}`}
        onClick={(e) => (e.stopPropagation(), onToggle())}
      >
        <Icon name="chevron-down" size={16} />
      </button>
    </td>
  )
}

// Holds off drawing a report (and its map) until it is near the viewport, so
// Expand all only loads what someone scrolls to.
function Lazy({ children }: { children: ReactNode }) {
  const [ref, near] = useNearViewport<HTMLDivElement>()
  return <div ref={ref}>{near ? children : <div className="report-placeholder" />}</div>
}

function OwnReport({ trip }: { trip: Trip }) {
  const { report, error, retry } = useOwnReport(trip)
  if (error) {
    return (
      <p className="callout callout-error">
        This trip’s report couldn’t be loaded.{' '}
        <button type="button" className="link-btn" onClick={retry}>
          Try again
        </button>
      </p>
    )
  }
  if (!report) return <p className="help report-loading">Loading the report…</p>
  if (isEmptyReport(report)) {
    return (
      <p className="help">
        Nothing to show yet. Avalanche problems come from Plan 2.0, the route from Plan 3.0 or a recorded track in Reflect, and
        the lesson from Reflect.
      </p>
    )
  }
  return <ReportDetails report={report} mapKey={trip.id} />
}

const dash = <span className="cell-muted">—</span>

export function YoursTable({
  f,
  sheets,
  summaries,
  open,
  onOpen,
}: {
  f: YourList
  sheets: Map<string, string>
  summaries: Map<string, TripReport>
  open: OpenSet
  onOpen: (id: string) => void
}) {
  const wide = !useMedia(TIGHT)
  return (
    <div className="table-wrap">
      <table className="table trips-table">
        <thead>
          <tr>
            <SortTh label="Sheet" k="sheet" sort={f.sort} onSort={f.toggleSort} className="col-sheet" />
            <SortTh label="Trip" k="title" sort={f.sort} onSort={f.toggleSort} />
            {wide && (
              <th scope="col" className="col-state">
                State
              </th>
            )}
            <SortTh label="Dates" k="date" sort={f.sort} onSort={f.toggleSort} className="col-date" />
            <SortTh label="Phase" k="phase" sort={f.sort} onSort={f.toggleSort} className="col-phase" />
            <th scope="col" className="col-problems">
              Problems
            </th>
            {wide && (
              <th scope="col" className="col-record">
                Field record
              </th>
            )}
            <th scope="col" className="col-chevron">
              <span className="sr-only">Report</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {f.shown.map((t) => {
            const isOpen = open.has(t.id)
            const r = summaries.get(t.id)
            const problems = r ? problemNames(r.problems) : ''
            return (
              <Fragment key={t.id}>
                <tr onClick={() => open.toggle(t.id)} className={isOpen ? 'is-open' : undefined}>
                  <td className="mono cell-muted cell-wide-only">{sheets.get(t.id)}</td>
                  <td className="cell-main">
                    <button className="row-link" onClick={(e) => (e.stopPropagation(), onOpen(t.id))}>
                      {t.title}
                    </button>
                  </td>
                  {wide && (
                    <td>
                      {stateName(t.state) ?? dash}
                      {t.avalanche_center && (
                        <span className="row-sub">
                          <CenterAbbr id={t.avalanche_center} />
                        </span>
                      )}
                    </td>
                  )}
                  <td className="cell-detail">
                    {formatDateRange(t.start_date, t.end_date)}
                  </td>
                  <td className="cell-detail">
                    <StatusMark status={t.status} withLabel />
                  </td>
                  <td className={`cell-quiet cell-line${problems ? '' : ' is-empty'}`}>{r && (problems || dash)}</td>
                  {wide && <td className="cell-quiet">{r && (recordText(r.records) || dash)}</td>}
                  <Toggle id={t.id} title={t.title} isOpen={isOpen} onToggle={() => open.toggle(t.id)} />
                </tr>
                {isOpen && (
                  <tr className="row-report" id={`report-${t.id}`}>
                    <td colSpan={wide ? 8 : 6}>
                      <div className="row-report-body">
                        <Lazy>
                          <OwnReport trip={t} />
                        </Lazy>
                        <div className="report-foot">
                          <button className="btn btn-quiet btn-sm" onClick={() => onOpen(t.id)}>
                            {openLabel(t.status)}
                            <Icon name="arrow-right" size={14} />
                          </button>
                        </div>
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

// showAuthor is off on a public profile, where every row is the same person's.
export function CommunityTable({ f, open, showAuthor = true }: { f: CommunityList; open: OpenSet; showAuthor?: boolean }) {
  const wide = !useMedia(TIGHT)
  return (
    <div className="table-wrap">
      <table className="table trips-table">
        <thead>
          <tr>
            <SortTh label="Trip" k="title" sort={f.sort} onSort={f.toggleSort} />
            <SortTh label="Date" k="date" sort={f.sort} onSort={f.toggleSort} className="col-date" />
            <SortTh label="Forecast danger" k="danger" sort={f.sort} onSort={f.toggleSort} className="col-danger" />
            <th scope="col" className="col-problems">
              Problems
            </th>
            {wide && (
              <>
                <th scope="col" className="col-record">
                  Field record
                </th>
                {showAuthor && (
                  <th scope="col" className="col-by">
                    Shared by
                  </th>
                )}
              </>
            )}
            <th scope="col" className="col-chevron">
              <span className="sr-only">Report</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {f.shown.map((t) => {
            const isOpen = open.has(t.id)
            return (
              <Fragment key={t.id}>
                <tr onClick={() => open.toggle(t.id)} className={isOpen ? 'is-open' : undefined}>
                  <td className="cell-main">
                    <span className="row-title">{t.title}</span>
                    <span className="row-sub">
                      {[t.zone, stateName(t.state)].filter(Boolean).join(', ')}
                      {t.avalanche_center && (
                        <>
                          {' · '}
                          <CenterAbbr id={t.avalanche_center} />
                        </>
                      )}
                    </span>
                    {!wide && (showAuthor || t.party) ? (
                      <span className="row-sub">
                        {showAuthor && <AuthorLink author={t.author} />}
                        {t.party ? `${showAuthor ? ', p' : 'P'}arty of ${t.party}` : ''}
                      </span>
                    ) : null}
                  </td>
                  <td className="cell-detail">{formatDateRange(t.start_date, t.end_date)}</td>
                  <td className="cell-detail">{t.danger || dash}</td>
                  <td className={`cell-quiet cell-line${t.problems.length ? '' : ' is-empty'}`}>{problemNames(t.problems) || dash}</td>
                  {wide && (
                    <>
                      <td className="cell-quiet">{recordText(t.records) || dash}</td>
                      {showAuthor && (
                        <td className="cell-quiet">
                          <AuthorLink author={t.author} avatar />
                          {t.party ? <span className="row-sub">party of {t.party}</span> : null}
                        </td>
                      )}
                    </>
                  )}
                  <Toggle id={t.id} title={t.title} isOpen={isOpen} onToggle={() => open.toggle(t.id)} />
                </tr>
                {isOpen && (
                  <tr className="row-report" id={`report-${t.id}`}>
                    <td colSpan={(wide ? 7 : 5) - (wide && !showAuthor ? 1 : 0)}>
                      <div className="row-report-body">
                        <Lazy>
                          <ReportDetails report={communityReport(t)} mapKey={t.id} />
                        </Lazy>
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

// Who shared a trip, linking to their public profile. The click stays on
// the link, so it doesn't also open the row's report.
function AuthorLink({ author, avatar }: { author: CommunityAuthor; avatar?: boolean }) {
  return (
    <a className="author-link" href={profileHref(author.username)} onClick={(e) => e.stopPropagation()}>
      {avatar && <Avatar user={author} size={20} />}
      {author.username}
    </a>
  )
}

// Opens every listed row's report, or closes them all again.
export function ExpandAll({ ids, open }: { ids: string[]; open: OpenSet }) {
  const all = ids.length > 0 && ids.every((id) => open.has(id))
  return (
    <button type="button" className="link-btn" onClick={() => open.set(all ? [] : ids)}>
      {all ? 'Collapse all' : 'Expand all'}
    </button>
  )
}
