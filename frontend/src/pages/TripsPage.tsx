import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { TripDetailsInput, api } from '../api/client'
import { DRAWN_ROUTE_NAME } from '../api/drawnRoute'
import { navigate } from '../api/route'
import { routeStats } from '../api/routeFile'
import { PlannerDraft, clearPlannerDraft, loadPlannerDraft, placeOfRoute, titleFromFile } from '../api/routePlanner'
import type { ForecastZones, RouteGeoJSON } from '../api/types'
import { emptyPlanningForm } from '../api/planForm'
import { savePlanDraft } from '../api/planStore'
import { clearPlanDraft } from '../api/planStore'
import { clearProfileDraft } from '../api/snowProfile'
import type { Trip, TripStatus } from '../api/types'
import { phaseOf, sheetNumbers } from '../api/records'
import type { TripsRoute } from '../api/route'
import { useAuth, useCommunity } from '../api/auth'
import { Card } from '../components/Form'
import TripDetailsFields, { EMPTY_DETAILS, TripDetailsDraft, detailsInput, detailsMissing, detailsReady, missingLine } from '../components/TripDetailsFields'
import Icon from '../components/Icon'
import { OverviewCard } from '../components/Overview'
import TripWorkspace, { PhaseFrame } from './TripWorkspace'
import TripsHome from './TripsHome'
import DemoGuide from '../components/DemoGuide'
import { IS_DEMO } from '../api/demo'

/** The Route planner's work, once it has a route to start a trip with. */
type Planned = PlannerDraft & { geojson: RouteGeoJSON }

// New trip from the Route planner: the day picked there, the name of the
// file the route came from, and the state and center the route starts in,
// when those can be told (placeOfRoute). The zones arrive after the form
// opens; they replace the guess only until the planner changes the place.
function plannedDetails(planned: Planned, zones: ForecastZones | null, profileState: string | null): TripDetailsDraft {
  const { state, center } = placeOfRoute(planned.geojson, zones, profileState)
  return {
    ...EMPTY_DETAILS,
    title: planned.file_name === DRAWN_ROUTE_NAME ? '' : titleFromFile(planned.file_name),
    state,
    center: center || (state ? 'none' : ''),
    startDate: planned.day,
  }
}

const MI = 1609.344

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** The route the trip will start with, and what else the planner drew, in one line under the fields. */
function PlannedRouteLine({ planned }: { planned: Planned }) {
  const stats = useMemo(() => routeStats(planned.geojson), [planned])
  const name = planned.file_name === DRAWN_ROUTE_NAME ? 'Drawn in the route planner' : planned.file_name
  const more = [
    planned.areas.length > 0 && count(planned.areas.length, 'slope to avoid', 'slopes to avoid'),
    planned.turnaround && 'turnaround',
    planned.check_ins.length > 0 && count(planned.check_ins.length, 'check-in', 'check-ins'),
  ].filter(Boolean) as string[]
  return (
    <p className="nt-route">
      <i className="route-key" aria-hidden="true" />
      <span>
        <strong>Planned route</strong> · {name} · <span className="mono">{(stats.distanceM / MI).toFixed(1)} mi</span>
        {stats.gainM !== null && (
          <>
            {' '}
            · <span className="mono">+{(Math.round((stats.gainM * 3.28084) / 10) * 10).toLocaleString('en-US')} ft</span>
          </>
        )}
        {more.map((m) => ` · ${m}`).join('')}
      </span>
    </p>
  )
}

function NewTripForm({
  nextSheet,
  withRoute,
  onCreated,
  onCancel,
}: {
  nextSheet: string
  /** Started from the Route planner: its route becomes the trip's planned route. */
  withRoute?: boolean
  onCreated: (t: Trip) => void
  onCancel: () => void
}) {
  const { state: auth } = useAuth()
  const profileState = auth.status === 'signed-in' ? auth.user.state : null
  const [planned] = useState<Planned | null>(() => {
    const d = withRoute ? loadPlannerDraft() : null
    return d?.geojson ? (d as Planned) : null
  })
  const [details, setDetails] = useState<TripDetailsDraft>(() => (planned ? plannedDetails(planned, null, profileState) : EMPTY_DETAILS))
  const placeTouched = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // The zone polygons place the route better than the centers' boxes.
  useEffect(() => {
    if (!planned) return
    let live = true
    api.getAvalancheZones().then(
      (zones) => {
        if (!live || placeTouched.current) return
        const better = plannedDetails(planned, zones, profileState)
        if (better.state) setDetails((d) => ({ ...d, state: better.state, center: better.center }))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [planned, profileState])

  function change(d: TripDetailsDraft) {
    if (d.state !== details.state || d.center !== details.center) placeTouched.current = true
    setDetails(d)
  }

  const ready = detailsReady(details) && !saving
  const missing = detailsMissing(details)

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!ready || IS_DEMO) return
    setSaving(true)
    setError(null)
    let trip: Trip
    try {
      trip = await api.createTrip(detailsInput(details))
    } catch (err) {
      setError(`Couldn’t create the trip: ${String(err)}`)
      setSaving(false)
      return
    }
    // The planner's route becomes the trip's planned route, and its slopes
    // to avoid, turnaround, and check-ins go into the trip's plan. If the
    // route can't be saved, the planner keeps everything, so it can still
    // be added in Plan.
    if (planned) {
      const { areas, turnaround, check_ins } = planned
      if (areas.length || turnaround || check_ins.length) {
        savePlanDraft(trip.id, {
          form: {
            ...emptyPlanningForm(),
            avoid_map_areas: areas,
            turnaround_at: turnaround?.at ?? null,
            turnaround_point: turnaround?.title ?? '',
            turnaround_time: turnaround?.time ?? '',
            check_ins,
          },
          savedAt: new Date().toISOString(),
          signedOffAt: null,
          snapshot: null,
        })
      }
      try {
        await api.saveRoute(trip.id, 'planned', { file_name: planned.file_name, geojson: planned.geojson })
        clearPlannerDraft()
      } catch {
        // Plan's Route and terrain asks for the route, as for any new trip.
      }
    }
    onCreated(trip)
  }

  const header = (
    <header className="trip-head">
      <div className="trip-head-text">
        <button className="back-link" onClick={onCancel}>
          <Icon name="arrow-left" size={14} />
          {planned ? 'Route planner' : 'All trips'}
        </button>
        <h1>New trip</h1>
        <p className="trip-meta">
          <span className="mono">Sheet {nextSheet}</span>
        </p>
      </div>
    </header>
  )

  const aside = (
    <OverviewCard label="What happens next" title="What happens next" meta={<span className="mono">Sheet {nextSheet}</span>}>
      <ol className="ov-steps">
        <li>
          <strong>Plan</strong>
          <span>Work through the party, the conditions, the route, and what happens if it goes wrong, at your desk.</span>
        </li>
        <li>
          <strong>Tour</strong>
          <span>Take the essentials in your field book. Write up the day when you get home.</span>
        </li>
        <li>
          <strong>Reflect</strong>
          <span>Reflect on the decision points and capture what you’d change.</span>
        </li>
      </ol>
    </OverviewCard>
  )

  return (
    <PhaseFrame header={header} aside={aside}>
      <Card title="Trip details" className="card-form">
        <form onSubmit={handleCreate} className="card-body">
          <TripDetailsFields value={details} onChange={change} autoFocus />
          {planned && <PlannedRouteLine planned={planned} />}
          {error && <p className="callout callout-error">{error}</p>}
          <div className="form-foot">
            {/* Says why Create trip is greyed out, rather than leaving it a puzzle. */}
            <p className="help" id="new-trip-missing" aria-live="polite">
              {missing.length > 0 && missingLine(missing, 'create the trip')}
            </p>
            <div className="btn-row">
              <button type="button" className="btn btn-quiet" onClick={onCancel}>
                Cancel
              </button>
              {IS_DEMO ? (
                // The demo's form works, so a visitor can try the places and
                // centers, but it creates nothing. Not `disabled`, which
                // would take the hover and focus that show the tip.
                <span className="demo-lock">
                  <button type="submit" className="btn btn-accent" aria-disabled="true" aria-describedby="demo-lock-tip">
                    Create trip
                  </button>
                  <span id="demo-lock-tip" role="tooltip" className="demo-lock-tip">
                    You can’t create a new trip in the demo.
                  </span>
                </span>
              ) : (
                <button type="submit" className="btn btn-accent" disabled={!ready} aria-describedby="new-trip-missing">
                  {saving ? 'Creating…' : 'Create trip'}
                </button>
              )}
            </div>
          </div>
        </form>
      </Card>
    </PhaseFrame>
  )
}

export default function TripsPage({
  route,
  onNavigate,
}: {
  route: TripsRoute
  onNavigate: (r: TripsRoute, opts?: { replace?: boolean }) => void
}) {
  const [trips, setTrips] = useState<Trip[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  function load() {
    setLoading(true)
    setError(null)
    return api
      .listTrips()
      .then((t) => setTrips(t ?? []))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const sheets = useMemo(() => sheetNumbers(trips), [trips])
  const nextSheet = String(trips.length + 1).padStart(3, '0')
  const selected = route.kind === 'trip' ? trips.find((t) => t.id === route.id) ?? null : null

  // A trip opened without a tab lands on the phase it is in.
  useEffect(() => {
    if (route.kind === 'trip' && !route.tab && selected) {
      onNavigate({ kind: 'trip', id: selected.id, tab: phaseOf(selected.status) }, { replace: true })
    }
  }, [route, selected, onNavigate])

  async function changeStatus(tripId: string, status: TripStatus) {
    const updated = await api.updateTripStatus(tripId, status)
    setTrips((ts) => ts.map((t) => (t.id === tripId ? updated : t)))
  }

  async function updateTrip(tripId: string, input: TripDetailsInput) {
    const updated = await api.updateTrip(tripId, input)
    setTrips((ts) => ts.map((t) => (t.id === tripId ? updated : t)))
  }

  async function deleteTrip(tripId: string) {
    await api.deleteTrip(tripId)
    // The Plan draft and any unfinished snow profile live in this browser,
    // not the database, so they go here.
    clearPlanDraft(tripId)
    clearProfileDraft(tripId)
    setTrips((ts) => ts.filter((t) => t.id !== tripId))
    onNavigate({ kind: 'home' }, { replace: true })
  }

  const open = (id: string) => {
    const t = trips.find((x) => x.id === id)
    onNavigate({ kind: 'trip', id, tab: t ? phaseOf(t.status) : undefined })
  }
  const home = () => onNavigate({ kind: 'home' })
  // With Community off, #/trips/community shows Your trips.
  const community = useCommunity()
  const offCommunity = route.kind === 'community' && !community
  useEffect(() => {
    if (offCommunity) onNavigate({ kind: 'home' }, { replace: true })
  }, [offCommunity, onNavigate])
  const missing = route.kind === 'trip' && !loading && !selected
  // Every view is full width: the lists are one table, and a trip's header
  // links back to it (All trips).
  const listing = route.kind === 'home' || route.kind === 'community' || missing || (route.kind === 'trip' && loading)

  return (
    <div className="trips-page">
      <div className="trips-content">
        {route.kind === 'new' && (
          <NewTripForm
            key={route.withRoute ? 'route' : 'plain'}
            nextSheet={nextSheet}
            withRoute={route.withRoute}
            onCancel={route.withRoute ? () => navigate({ view: 'route-planner' }) : home}
            onCreated={(t) => {
              setTrips((ts) => [t, ...ts])
              onNavigate({ kind: 'trip', id: t.id, tab: 'plan' })
            }}
          />
        )}
        {route.kind === 'trip' && selected && (
          <TripWorkspace
            trip={selected}
            sheet={sheets.get(selected.id) ?? '—'}
            tab={route.tab ?? phaseOf(selected.status)}
            onTab={(tab) => onNavigate({ kind: 'trip', id: selected.id, tab })}
            onStatusChange={(s) => changeStatus(selected.id, s)}
            onUpdate={(input) => updateTrip(selected.id, input)}
            onDelete={() => deleteTrip(selected.id)}
            onBack={home}
          />
        )}
        {listing && route.kind === 'home' && <DemoGuide id="trips" />}
        {listing && (
          <TripsHome
            scope={route.kind === 'community' && community ? 'community' : 'yours'}
            community={community}
            onScope={(s) => onNavigate({ kind: s === 'community' ? 'community' : 'home' })}
            trips={trips}
            sheets={sheets}
            loading={loading}
            error={error ?? (missing ? 'That trip wasn’t found. It may have been removed.' : null)}
            onOpen={open}
            onNew={() => onNavigate({ kind: 'new' })}
            onRetry={() => (missing ? home() : load())}
          />
        )}
      </div>
    </div>
  )
}
