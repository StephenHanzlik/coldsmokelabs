import { useEffect, useId, useState } from 'react'
import { api, type TripDetailsInput } from '../api/client'
import type { ForecastZones, Trip } from '../api/types'
import { CENTER_STATES, centersIn, defaultCenter } from '../api/avalancheCenters'
import { MAX_TRIP_TITLE } from '../api/records'
import { US_STATES } from '../api/states'
import { Field } from './Form'
import ZonePicker from './ZonePicker'

const NONE = 'none'
// The State list's last choice: somewhere with no avalanche center, typed in.
const OTHER = 'other'

// A trip's details as the form holds them: the state is a code, OTHER, or ''
// before one is chosen, and the center an id, or NONE for N/A.
export interface TripDetailsDraft {
  title: string
  state: string
  center: string
  zone: string
  other: string
  startDate: string
  startTime: string
}

export const EMPTY_DETAILS: TripDetailsDraft = { title: '', state: '', center: '', zone: '', other: '', startDate: '', startTime: '' }

export function detailsOf(trip: Trip): TripDetailsDraft {
  const isOther = !trip.state && !!trip.state_other
  return {
    title: trip.title,
    state: isOther ? OTHER : (trip.state ?? ''),
    center: trip.avalanche_center ?? NONE,
    zone: trip.avalanche_zone ?? '',
    other: trip.state_other ?? '',
    startDate: trip.start_date ?? '',
    startTime: trip.start_time ?? '',
  }
}

// What a trip still needs before it can be saved: a name, a place, and a
// day. The center may be N/A and the place Other, for tourers outside the
// listed states; Plan then points to avalanche.org. The zone and the start
// time are optional: Plan's ratings card offers the zone again.
export function detailsMissing(d: TripDetailsDraft): string[] {
  const missing: string[] = []
  if (d.title.trim() === '') missing.push('a name')
  if (d.state === '') missing.push('a state')
  else if (d.state === OTHER && d.other.trim() === '') missing.push('where the trip is')
  if (d.startDate === '') missing.push('a date')
  return missing
}

export const detailsReady = (d: TripDetailsDraft) => detailsMissing(d).length === 0

// "Add a name, a state, and a date to create the trip."
export function missingLine(missing: string[], action: string): string {
  const list =
    missing.length <= 2 ? missing.join(' and ') : `${missing.slice(0, -1).join(', ')}, and ${missing[missing.length - 1]}`
  return `Add ${list} to ${action}.`
}

// What the API takes: every field, so a move to Other clears the state and
// center, and a cleared date or time is cleared on the trip too.
export function detailsInput(d: TripDetailsDraft): TripDetailsInput {
  const isOther = d.state === OTHER
  return {
    title: d.title.trim(),
    state: isOther ? null : d.state,
    state_other: isOther ? d.other.trim() : null,
    avalanche_center: !isOther && d.center && d.center !== NONE ? d.center : null,
    // A zone is only ever within a center, so it goes with the center.
    avalanche_zone: !isOther && d.center && d.center !== NONE && d.zone ? d.zone : null,
    start_date: d.startDate || null,
    start_time: d.startTime || null,
  }
}

// Name, place, avalanche center, day, and start time: New trip asks for
// them, and a trip's header edits them.
export default function TripDetailsFields({
  value,
  onChange,
  autoFocus,
  disabled,
}: {
  value: TripDetailsDraft
  onChange: (d: TripDetailsDraft) => void
  autoFocus?: boolean
  disabled?: boolean
}) {
  const id = useId()
  const set = (patch: Partial<TripDetailsDraft>) => onChange({ ...value, ...patch })
  const { state } = value
  const isOther = state === OTHER
  // The center's zones, for the zone list. Only a center with zones gets one.
  const [zones, setZones] = useState<ForecastZones | null>(null)
  const center = !isOther && value.center !== NONE ? value.center : ''
  useEffect(() => {
    if (!center) {
      setZones(null)
      return
    }
    let live = true
    api
      .getCenterZones(center)
      .then((z) => live && setZones(z))
      .catch(() => live && setZones(null))
    return () => {
      live = false
    }
  }, [center])
  // A trip from before the list was cut to the states with a center keeps
  // its own state on offer.
  const states =
    state && !isOther && !CENTER_STATES.some(([code]) => code === state)
      ? [...CENTER_STATES, ...US_STATES.filter(([code]) => code === state)]
      : CENTER_STATES

  return (
    <>
      <Field label="Name" htmlFor={`${id}-title`}>
        <input
          id={`${id}-title`}
          className="input"
          placeholder="e.g. Berthoud Pass — Current Creek"
          maxLength={MAX_TRIP_TITLE}
          value={value.title}
          onChange={(e) => set({ title: e.target.value })}
          autoFocus={autoFocus}
          disabled={disabled}
        />
      </Field>
      <div className="grid-2">
        <Field label="State" htmlFor={`${id}-state`}>
          <select
            id={`${id}-state`}
            className="input"
            value={state}
            onChange={(e) => {
              const s = e.target.value
              set({ state: s, center: s === OTHER ? NONE : (defaultCenter(s) ?? NONE), zone: '' })
            }}
            required
            disabled={disabled}
          >
            <option value="">Choose a state</option>
            {states.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
            <option disabled>──────────</option>
            <option value={OTHER}>Other</option>
          </select>
        </Field>
        <Field label="Avalanche center" htmlFor={`${id}-center`}>
          <select
            id={`${id}-center`}
            className="input"
            value={value.center}
            onChange={(e) => set({ center: e.target.value, zone: '' })}
            disabled={disabled || !state || isOther}
          >
            {!state && <option value="">Choose a state first</option>}
            {centersIn(state).map((c) => (
              <option key={c.id} value={c.id}>
                {c.abbr} — {c.name}
              </option>
            ))}
            {state && <option value={NONE}>N/A: no avalanche center</option>}
          </select>
        </Field>
      </div>
      {zones && zones.features.length > 0 && (
        <Field label="Forecast zone" htmlFor={`${id}-zone`}>
          {zones && <ZonePicker id={`${id}-zone`} zones={zones} value={value.zone || null} onChange={(z) => set({ zone: z })} disabled={disabled} />}
        </Field>
      )}
      {isOther && (
        <Field label="Where" help="— a state, province, or country" htmlFor={`${id}-other`}>
          <input
            id={`${id}-other`}
            className="input"
            placeholder="e.g. Vermont, or British Columbia"
            maxLength={100}
            value={value.other}
            onChange={(e) => set({ other: e.target.value })}
            // Picking Other moves on to typing the place.
            autoFocus={!value.other}
            required
            disabled={disabled}
          />
        </Field>
      )}
      <div className="grid-2">
        <Field label="Date" htmlFor={`${id}-start`}>
          <input
            id={`${id}-start`}
            className="input"
            type="date"
            value={value.startDate}
            onChange={(e) => set({ startDate: e.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label="Start time" help="— optional" htmlFor={`${id}-time`}>
          <input
            id={`${id}-time`}
            className="input"
            type="time"
            value={value.startTime}
            onChange={(e) => set({ startTime: e.target.value })}
            disabled={disabled}
          />
        </Field>
      </div>
    </>
  )
}
