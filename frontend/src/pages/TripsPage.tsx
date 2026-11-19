import { FormEvent, useEffect, useMemo, useState } from 'react'
import { TripDetailsInput, api } from '../api/client'
import { clearPlanDraft } from '../api/planStore'
import { clearProfileDraft } from '../api/snowProfile'
import type { Trip, TripStatus } from '../api/types'
import { phaseOf, sheetNumbers } from '../api/records'
import type { TripsRoute } from '../api/route'
import { useCommunity } from '../api/auth'
import { Card } from '../components/Form'
import TripDetailsFields, { EMPTY_DETAILS, TripDetailsDraft, detailsInput, detailsReady } from '../components/TripDetailsFields'
import Icon from '../components/Icon'
import { OverviewCard } from '../components/Overview'
import TripWorkspace, { PhaseFrame } from './TripWorkspace'
import TripsHome from './TripsHome'

function NewTripForm({ nextSheet, onCreated, onCancel }: { nextSheet: string; onCreated: (t: Trip) => void; onCancel: () => void }) {
  const [details, setDetails] = useState<TripDetailsDraft>(EMPTY_DETAILS)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = detailsReady(details) && !saving

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      onCreated(await api.createTrip(detailsInput(details)))
    } catch (err) {
      setError(`Couldn’t create the trip: ${String(err)}`)
      setSaving(false)
    }
  }

  const header = (
    <header className="trip-head">
      <div className="trip-head-text">
        <button className="back-link" onClick={onCancel}>
          <Icon name="arrow-left" size={14} />
          All trips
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
          <TripDetailsFields value={details} onChange={setDetails} autoFocus />
          {error && <p className="callout callout-error">{error}</p>}
          <div className="form-foot">
            <span className="help">You can change the plan any time before you sign it off.</span>
            <div className="btn-row">
              <button type="button" className="btn btn-quiet" onClick={onCancel}>
                Cancel
              </button>
              <button type="submit" className="btn btn-accent" disabled={!ready}>
                {saving ? 'Creating…' : 'Create trip'}
              </button>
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
            nextSheet={nextSheet}
            onCancel={home}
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
