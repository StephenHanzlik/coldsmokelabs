import { useEffect, useMemo, useState } from 'react'
import { api } from './client'
import { PHASES } from './records'
import { US_STATES, stateName } from './states'
import { TripReport, isSharedReport, loadTripReport } from './tripReport'
import type { CommunityTrip, Trip, TripStatus } from './types'

// Data, filters, and sorting behind the Trips list pages: Your trips and
// Community, each a sortable table whose rows open into a trip report.

// --- Shared trips ----------------------------------------------------------------

export function useCommunityTrips() {
  const [state, setState] = useState<{ items: CommunityTrip[]; loading: boolean; error: string | null }>({
    items: [],
    loading: true,
    error: null,
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true, error: null }))
    api.listCommunityTrips().then(
      (list) => live && setState({ items: list.filter(isSharedReport), loading: false, error: null }),
      (e) => live && setState({ items: [], loading: false, error: String(e) }),
    )
    return () => {
      live = false
    }
  }, [attempt])
  return { ...state, retry: () => setAttempt((n) => n + 1) }
}

// --- Your trips' reports ---------------------------------------------------------

// A report takes several requests, so each is kept for the visit.
const reports = new Map<string, Promise<TripReport>>()

function reportFor(trip: Trip): Promise<TripReport> {
  const key = `${trip.id}:${trip.updated_at}`
  let p = reports.get(key)
  if (!p) {
    p = loadTripReport(trip)
    reports.set(key, p)
    p.catch(() => reports.delete(key))
  }
  return p
}

// Reports are rebuilt each time the page is visited, so edits made inside a
// trip show up when you come back.
export function useFreshReports() {
  useMemo(() => reports.clear(), [])
}

export function useOwnReport(trip: Trip) {
  const [state, setState] = useState<{ id: string; report: TripReport | null; error: boolean }>({ id: trip.id, report: null, error: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    reportFor(trip).then(
      (report) => live && setState({ id: trip.id, report, error: false }),
      () => live && setState({ id: trip.id, report: null, error: true }),
    )
    return () => {
      live = false
    }
  }, [trip, attempt])
  const current = state.id === trip.id
  return { report: current ? state.report : null, error: current && state.error, retry: () => setAttempt((n) => n + 1) }
}

// Every trip's report at once, for the table's Problems and Field record
// columns. That is several requests per trip; a summary endpoint would
// replace it if the list grows.
export function useOwnSummaries(trips: Trip[]) {
  const [byId, setById] = useState<Map<string, TripReport>>(new Map())
  useEffect(() => {
    let live = true
    for (const t of trips) {
      reportFor(t).then(
        (r) => live && setById((m) => new Map(m).set(t.id, r)),
        () => undefined,
      )
    }
    return () => {
      live = false
    }
  }, [trips])
  return byId
}

// --- Text ------------------------------------------------------------------------

export const problemNames = (problems: { type: string }[]) => problems.map((p) => p.type).join(', ')

export function recordText(r: TripReport['records']): string {
  const parts: string[] = []
  if (r.obs) parts.push(`${r.obs} obs`)
  if (r.tests) parts.push(`${r.tests} ${r.tests === 1 ? 'test' : 'tests'}`)
  return parts.join(' · ')
}

// "in 7 days" for a date still ahead; null once it has passed.
export function untilText(date: string | null): string | null {
  if (!date) return null
  const [y, m, d] = date.split('-').map(Number)
  const now = new Date()
  const days = Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
  if (days < 0) return null
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

// What opening a trip leads to, by the phase it is in.
export const openLabel = (status: TripStatus | string) =>
  status === 'planning' ? 'Continue plan' : status === 'active' ? 'Write up the day' : 'Open trip'

// --- Filters and sorting ---------------------------------------------------------

export type PhaseChoice = 'all' | TripStatus

export interface Sort<K extends string> {
  key: K
  dir: 'asc' | 'desc'
}

// A column header flips its own direction, or takes over with its natural one.
function useSort<K extends string>(initial: Sort<K>, descFirst: K[]) {
  const [sort, setSort] = useState(initial)
  const toggleSort = (key: K) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: descFirst.includes(key) ? 'desc' : 'asc' }))
  return { sort, setSort, toggleSort }
}

export type YourSortKey = 'sheet' | 'title' | 'date' | 'phase'

export function useYourList(trips: Trip[], sheets: Map<string, string>) {
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<PhaseChoice>('all')
  const { sort, setSort, toggleSort } = useSort<YourSortKey>({ key: 'date', dir: 'desc' }, ['date', 'sheet'])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const order = PHASES.map((p) => p.status)
    const byDate = (a: Trip, b: Trip) => (a.start_date ?? '').localeCompare(b.start_date ?? '')
    const compare: Record<YourSortKey, (a: Trip, b: Trip) => number> = {
      sheet: (a, b) => (sheets.get(a.id) ?? '').localeCompare(sheets.get(b.id) ?? ''),
      title: (a, b) => a.title.localeCompare(b.title),
      date: byDate,
      phase: (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
    }
    return trips
      .filter(
        (t) =>
          (phase === 'all' || t.status === phase) &&
          (!q ||
            t.title.toLowerCase().includes(q) ||
            (stateName(t.state) ?? '').toLowerCase().includes(q) ||
            (sheets.get(t.id) ?? '').includes(q)),
      )
      .sort((a, b) => compare[sort.key](a, b) * (sort.dir === 'asc' ? 1 : -1) || byDate(b, a))
  }, [trips, sheets, query, phase, sort])

  const counts: Record<PhaseChoice, number> = {
    all: trips.length,
    planning: trips.filter((t) => t.status === 'planning').length,
    active: trips.filter((t) => t.status === 'active').length,
    debriefed: trips.filter((t) => t.status === 'debriefed').length,
  }
  const filtered = query.trim() !== '' || phase !== 'all'
  const reset = () => (setQuery(''), setPhase('all'))
  return { query, setQuery, phase, setPhase, sort, setSort, toggleSort, shown, counts, filtered, reset }
}

export type CommunitySortKey = 'title' | 'date' | 'danger'

// "3 · Considerable" sorts by its number; "Not yet issued" sorts last.
const dangerRank = (t: CommunityTrip) => parseInt(t.danger, 10) || 0

export function useCommunityList(items: CommunityTrip[]) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState('')
  const [problem, setProblem] = useState('')
  const { sort, setSort, toggleSort } = useSort<CommunitySortKey>({ key: 'date', dir: 'desc' }, ['date', 'danger'])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const byDate = (a: CommunityTrip, b: CommunityTrip) => a.start_date.localeCompare(b.start_date)
    const compare: Record<CommunitySortKey, (a: CommunityTrip, b: CommunityTrip) => number> = {
      title: (a, b) => a.title.localeCompare(b.title),
      date: byDate,
      danger: (a, b) => dangerRank(a) - dangerRank(b),
    }
    return items
      .filter(
        (t) =>
          (!q || t.title.toLowerCase().includes(q) || t.zone.toLowerCase().includes(q) || t.author.toLowerCase().includes(q)) &&
          (!state || t.state === state) &&
          (!problem || t.problems.some((p) => p.type === problem)),
      )
      .sort((a, b) => compare[sort.key](a, b) * (sort.dir === 'asc' ? 1 : -1) || byDate(b, a))
  }, [items, query, state, problem, sort])

  // Only the states and problem types that shared trips actually carry.
  const states = useMemo(() => US_STATES.filter(([code]) => items.some((t) => t.state === code)), [items])
  const problems = useMemo(() => [...new Set(items.flatMap((t) => t.problems.map((p) => p.type)))].sort(), [items])

  const filtered = query.trim() !== '' || state !== '' || problem !== ''
  const reset = () => (setQuery(''), setState(''), setProblem(''))
  return { query, setQuery, state, setState, problem, setProblem, sort, setSort, toggleSort, shown, states, problems, filtered, reset }
}

export type YourList = ReturnType<typeof useYourList>
export type CommunityList = ReturnType<typeof useCommunityList>

// --- Small state -------------------------------------------------------------------

// Which rows have their report open.
export function useOpenSet() {
  const [open, setOpen] = useState<Set<string>>(new Set())
  return {
    has: (id: string) => open.has(id),
    toggle: (id: string) =>
      setOpen((o) => {
        const next = new Set(o)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    set: (ids: string[]) => setOpen(new Set(ids)),
  }
}

export type OpenSet = ReturnType<typeof useOpenSet>

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}
