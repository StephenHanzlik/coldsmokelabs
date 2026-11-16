import type { TripStatus } from '../api/types'
import { phaseLabel, phaseOf } from '../api/records'
import Icon from './Icon'

// A trip's current phase as one icon in a ringed disc: the folded map for
// Plan, the skin track for Ride, and the field notebook once debriefed.
// Plan and Ride are white and a debriefed trip is lime. The trip rail uses
// this; the Your trips table keeps the three linked steps (StatusMark).
export default function PhaseBadge({ status }: { status: TripStatus | string }) {
  const phase = phaseOf(status)
  const label = phaseLabel(status)
  return (
    <span className="status">
      <i className={`phase-badge${phase === 'debrief' ? ' is-done' : ''}`} title={label} aria-hidden="true">
        <Icon name={`phase-${phase}`} size={16} />
      </i>
      <span className="sr-only">{label}</span>
    </span>
  )
}
