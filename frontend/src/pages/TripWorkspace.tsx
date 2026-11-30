import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { syncPlanDraft } from '../api/planStore'
import type { Trip, TripStatus } from '../api/types'
import { TripPlace } from '../components/TripPlace'
import { formatTripDay } from '../api/format'
import { PHASES, Phase, phaseOf } from '../api/records'
import type { TripDetailsInput } from '../api/client'
import { useCommunity } from '../api/auth'
import TripDetailsFields, { TripDetailsDraft, detailsInput, detailsMissing, detailsOf, detailsReady, missingLine } from '../components/TripDetailsFields'
import Icon from '../components/Icon'
import DemoGuide from '../components/DemoGuide'
import PlanTab from './PlanTab'
import TourTab from './TourTab'
import ReflectTab from './ReflectTab'

export interface PhaseProps {
  trip: Trip
  sheet: string
  header: ReactNode
  onStatusChange: (status: TripStatus) => Promise<void>
  onGoTo: (phase: Phase) => void
  onUpdate: (input: TripDetailsInput) => Promise<void>
}

// Header and work on the left, the overview card on the right. On narrow
// screens the overview drops between the header and the work.
export function PhaseFrame({ header, aside, children }: { header: ReactNode; aside: ReactNode; children: ReactNode }) {
  return (
    <div className="ws">
      <div className="ws-head">{header}</div>
      <div className="ws-main">{children}</div>
      <aside className="ws-aside">{aside}</aside>
    </div>
  )
}

export default function TripWorkspace({
  trip,
  sheet,
  tab,
  onTab,
  onStatusChange,
  onUpdate,
  onDelete,
  onBack,
}: {
  trip: Trip
  sheet: string
  tab: Phase
  onTab: (tab: Phase) => void
  onStatusChange: (status: TripStatus) => Promise<void>
  onUpdate: (input: TripDetailsInput) => Promise<void>
  onDelete: () => Promise<void>
  onBack: () => void
}) {
  const current = phaseOf(trip.status)
  // A phase opens once the one before it is done: Tour with Plan's sign-off,
  // Reflect with "Go to Reflect". Earlier phases stay open to go back to.
  const reached = PHASES.findIndex((p) => p.id === current)
  const isOpen = (phase: Phase) => PHASES.findIndex((p) => p.id === phase) <= reached
  // A link to a phase that isn't open yet shows where the trip is instead.
  const shown = isOpen(tab) ? tab : current
  const [confirming, setConfirming] = useState(false)
  const [editing, setEditing] = useState(false)
  // The tabs read the Plan draft as they open, so it's synced with the
  // server first: a moment on first open, instant after that.
  const [synced, setSynced] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    syncPlanDraft(trip.id).then(() => live && setSynced(trip.id))
    return () => {
      live = false
    }
  }, [trip.id])

  const header = (
    <header className="trip-head">
      <div className="trip-head-text">
        <button className="back-link" onClick={onBack}>
          <Icon name="arrow-left" size={14} />
          All trips
        </button>
        <h1>{trip.title}</h1>
        <p className="trip-meta">
          <span className="mono">Sheet {sheet}</span>
          <span aria-hidden="true">·</span>
          <span>
            <TripPlace state={trip.state} center={trip.avalanche_center} other={trip.state_other} />
          </span>
          <span aria-hidden="true">·</span>
          <span>{formatTripDay(trip.start_date, trip.start_time)}</span>
          <span aria-hidden="true">·</span>
          <button
            className="trip-edit-link"
            aria-expanded={editing}
            onClick={() => {
              setEditing(true)
              setConfirming(false)
            }}
            disabled={editing}
          >
            Edit details
          </button>
          <span aria-hidden="true">·</span>
          <button
            className="trip-delete-link"
            aria-expanded={confirming}
            onClick={() => {
              setConfirming(true)
              setEditing(false)
            }}
          >
            Delete trip
          </button>
        </p>
      </div>
      <div className="segmented" role="tablist" aria-label="Phase">
        {PHASES.map((p, i) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={shown === p.id}
            disabled={!isOpen(p.id)}
            onClick={() => onTab(p.id)}
            title={
              p.id === current
                ? `${p.label}: where this trip is now`
                : !isOpen(p.id)
                  ? `Opens once ${PHASES[i - 1].label} is done`
                  : undefined
            }
          >
            {p.label}
            {p.id === current && <span className="tab-now" aria-label="(current phase)" />}
          </button>
        ))}
      </div>
      {editing && <EditTripDetails key={trip.id} trip={trip} onUpdate={onUpdate} onDone={() => setEditing(false)} />}
      {confirming && <DeleteTripConfirm key={trip.id} title={trip.title} onDelete={onDelete} onCancel={() => setConfirming(false)} />}
      <DemoGuide key={shown} id={shown} />
    </header>
  )

  const props: PhaseProps = { trip, sheet, header, onStatusChange, onGoTo: onTab, onUpdate }

  if (synced !== trip.id) {
    return (
      <p className="auth-loading" role="status">
        Loading…
      </p>
    )
  }

  return (
    <>
      {shown === 'plan' && <PlanTab key={`plan-${trip.id}`} {...props} />}
      {shown === 'tour' && <TourTab key={`tour-${trip.id}`} {...props} />}
      {shown === 'reflect' && <ReflectTab key={`reflect-${trip.id}`} {...props} />}
    </>
  )
}

// The details New trip asked for, edited under the header. Escape backs
// out, and saving unchanged details just closes.
function EditTripDetails({ trip, onUpdate, onDone }: { trip: Trip; onUpdate: (input: TripDetailsInput) => Promise<void>; onDone: () => void }) {
  const [details, setDetails] = useState<TripDetailsDraft>(() => detailsOf(trip))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = detailsReady(details) && !saving
  const missing = detailsMissing(details)

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    const input = detailsInput(details)
    if (JSON.stringify(input) === JSON.stringify(detailsInput(detailsOf(trip)))) return onDone()
    setSaving(true)
    setError(null)
    try {
      await onUpdate(input)
      onDone()
    } catch (err) {
      setError(`Couldn’t save the trip details: ${String(err)}`)
      setSaving(false)
    }
  }

  return (
    <form
      className="trip-edit"
      aria-label="Edit trip details"
      onSubmit={handleSave}
      onKeyDown={(e) => e.key === 'Escape' && !saving && onDone()}
    >
      <TripDetailsFields value={details} onChange={setDetails} autoFocus disabled={saving} />
      {error && (
        <p className="callout callout-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-foot">
        {missing.length > 0 && (
          <p className="help" aria-live="polite">
            {missingLine(missing, 'save the details')}
          </p>
        )}
        <div className="btn-row">
          <button type="button" className="btn btn-quiet btn-sm" onClick={onDone} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!ready}>
            {saving ? 'Saving…' : 'Save details'}
          </button>
        </div>
      </div>
    </form>
  )
}

// Asked in the page rather than a browser dialog. Keep trip takes focus, so a
// stray Enter keeps the trip, and Escape backs out.
function DeleteTripConfirm({ title, onDelete, onCancel }: { title: string; onDelete: () => Promise<void>; onCancel: () => void }) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const community = useCommunity()

  useEffect(() => keepRef.current?.focus(), [])

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      await onDelete()
    } catch (err) {
      setError(`Couldn’t delete the trip: ${String(err)}`)
      setDeleting(false)
    }
  }

  return (
    <div
      className="trip-delete"
      role="alertdialog"
      aria-label="Delete this trip"
      onKeyDown={(e) => e.key === 'Escape' && !deleting && onCancel()}
    >
      <p>
        <strong>Delete “{title}”?</strong> Its plan, field record, routes, and reflection go with it
        {community ? ', and it comes off Community if it’s shared' : ''}. This can’t be undone.
      </p>
      {error && <p className="trip-delete-error">{error}</p>}
      <div className="btn-row">
        <button ref={keepRef} className="btn btn-quiet btn-sm" onClick={onCancel} disabled={deleting}>
          Keep trip
        </button>
        <button className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete trip'}
        </button>
      </div>
    </div>
  )
}
