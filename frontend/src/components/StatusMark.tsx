import { Fragment } from 'react'
import type { TripStatus } from '../api/types'
import { PHASES, phaseLabel } from '../api/records'
import Icon from './Icon'

type Step = 'done' | 'current' | 'ahead'

const STEP_TEXT: Record<Step, string> = { done: 'done', current: 'underway', ahead: 'to come' }

// Where a trip stands, as three linked steps: Plan, Ride, and Debrief.
// Done steps are pale lime, the current step is ringed in graphite, and
// steps still ahead are a faint icon. A debriefed trip has all three done.
export default function StatusMark({ status, withLabel = false }: { status: TripStatus | string; withLabel?: boolean }) {
  const at = status === 'debriefed' ? PHASES.length : Math.max(0, PHASES.findIndex((p) => p.status === status))
  const steps = PHASES.map((p, i) => ({ ...p, step: (i < at ? 'done' : i === at ? 'current' : 'ahead') as Step }))
  const label = phaseLabel(status)
  return (
    <span className="status">
      <span className="steps" title={steps.map((s) => `${s.label} ${STEP_TEXT[s.step]}`).join(', ')} aria-hidden="true">
        {steps.map((s, i) => (
          <Fragment key={s.id}>
            {i > 0 && <i className={`step-link${s.step === 'ahead' ? '' : ' is-on'}`} />}
            <i className={`step is-${s.step}`}>
              <Icon name={`phase-${s.id}`} size={16} />
            </i>
          </Fragment>
        ))}
      </span>
      {withLabel ? <span>{label}</span> : <span className="sr-only">{label}</span>}
    </span>
  )
}
