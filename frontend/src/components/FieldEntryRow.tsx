import type { ReactNode } from 'react'
import type { FieldEntry } from '../api/records'
import { formatTime } from '../api/records'
import { SnowProfileFigure } from './SnowProfileEditor'

// One entry in a trip's field record: code and time on the left, then its
// badges, title, facts, text, and snow profile. Used on the Tour tab, where
// `actions` (Edit, Delete) sit under the time and `children` (the delete
// confirmation) spans the row, and inside a trip report.
export default function FieldEntryRow({
  e,
  plotHeight,
  actions,
  className,
  children,
}: {
  e: FieldEntry
  plotHeight?: number
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <li className={className ? `entry ${className}` : 'entry'}>
      <div className="entry-when">
        <span className="mono">{e.code}</span>
        <time dateTime={e.at}>{formatTime(e.at)}</time>
        {actions && <div className="entry-actions">{actions}</div>}
      </div>
      <div className="entry-body">
        <div className="badges">
          {e.badges.map((b) => (
            <span key={b.label} className="badge">
              {b.label}
            </span>
          ))}
        </div>
        <h3 className="entry-title">{e.title}</h3>
        {e.facts && e.facts.length > 0 && (
          <dl className="facts">
            {e.facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {e.body && <p className="entry-text">{e.body}</p>}
        {e.profile && <SnowProfileFigure profile={e.profile} plotHeight={plotHeight} />}
      </div>
      {children}
    </li>
  )
}
