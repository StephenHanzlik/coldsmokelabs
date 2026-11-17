import { FormEvent, useEffect, useId, useMemo, useState } from 'react'
import { api } from '../api/client'
import { clearPlanDraft } from '../api/planStore'
import { clearProfileDraft } from '../api/snowProfile'
import type { Trip, TripStatus } from '../api/types'
import { US_STATES } from '../api/states'
import { phaseOf, sheetNumbers } from '../api/records'
import type { TripsRoute } from '../api/route'
import { Card, Field } from '../components/Form'
import Icon from '../components/Icon'
import { OverviewCard } from '../components/Overview'
import TripRail from '../components/TripRail'
import TripWorkspace, { PhaseFrame } from './TripWorkspace'
import TripsHome from './TripsHome'

function NewTripForm({ nextSheet, onCreated, onCancel }: { nextSheet: string; onCreated: (t: Trip) => void; onCancel: () => void }) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [state, setState] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const datesValid = !startDate || !endDate || endDate >= startDate
  const ready = title.trim().length > 0 && state !== '' && datesValid && !saving

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      const t = await api.createTrip({
        title: title.trim(),
        state,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      })
      onCreated(t)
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
          <span>Work through your group, the hazard, terrain, and emergency plan at your desk.</span>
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
          <Field label="Name" help="— area and objective" htmlFor={`${id}-title`}>
            <input
              id={`${id}-title`}
              className="input"
              placeholder="e.g. Berthoud Pass — Current Creek"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="State" htmlFor={`${id}-state`}>
            <select id={`${id}-state`} className="input" value={state} onChange={(e) => setState(e.target.value)} required>
              <option value="">Choose a state</option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid-2">
            <Field label="Start date" htmlFor={`${id}-start`}>
              <input id={`${id}-start`} className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="End date" htmlFor={`${id}-end`}>
              <input
                id={`${id}-end`}
                className="input"
                type="date"
                value={endDate}
                min={startDate || undefined}
                aria-invalid={!datesValid}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </Field>
          </div>
          {!datesValid && <p className="callout callout-error">The end date is before the start date.</p>}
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
  const missing = route.kind === 'trip' && !loading && !selected
  // The list pages (Your trips, Community) are one full-width table, so the
  // rail, which would list the same trips beside it, stays out of the way.
  const listing = route.kind === 'home' || route.kind === 'community' || missing || (route.kind === 'trip' && loading)

  return (
    <div className={`trips-page${route.kind === 'home' || route.kind === 'community' ? '' : ' has-focus'}${listing ? ' is-list' : ''}`}>
      {!listing && (
        <TripRail
          trips={trips}
          sheets={sheets}
          selectedId={selected?.id ?? null}
          loading={loading}
          onSelect={open}
          onHome={home}
          onNew={() => onNavigate({ kind: 'new' })}
        />
      )}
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
            onDelete={() => deleteTrip(selected.id)}
            onBack={home}
          />
        )}
        {listing && (
          <TripsHome
            scope={route.kind === 'community' ? 'community' : 'yours'}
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
