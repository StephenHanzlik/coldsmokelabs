import { ReactNode, useId } from 'react'
import Icon from './Icon'

// The foot every phase ends on, in the same place on Plan, Tour, and Reflect:
// what moving on does, and the one action that does it. Plan signs off to
// Tour, Tour moves on to Reflect, and Reflect submits the trip. Until then the
// title names what comes next and the action is the lime call to action; once
// the phase is done the title says so, with a check, and the action only goes
// on to the next phase. A choice that goes with moving on, such as Reflect's
// Community share, sits under the line as `control`.
export function PhaseFoot({
  title,
  done = false,
  status,
  error,
  control,
  actions,
  children,
}: {
  title: ReactNode
  done?: boolean
  status?: ReactNode
  error?: string | null
  control?: ReactNode
  actions: ReactNode
  children: ReactNode
}) {
  const id = useId()
  return (
    <section className={`card phase-foot${done ? ' is-done' : ''}`} aria-labelledby={id}>
      <div className="phase-foot-text">
        <h2 id={id} className="phase-foot-title">
          {done && <Icon name="check" size={15} />}
          {title}
        </h2>
        <p className="phase-foot-help">{children}</p>
        {control}
        {error ? (
          <p className="saved saved-error" role="alert">
            {error}
          </p>
        ) : (
          status && <p className="phase-foot-status">{status}</p>
        )}
      </div>
      <div className="btn-row">{actions}</div>
    </section>
  )
}
