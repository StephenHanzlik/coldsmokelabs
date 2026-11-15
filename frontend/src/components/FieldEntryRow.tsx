import type { FieldEntry } from '../api/records'
import { formatTime } from '../api/records'
import Icon from './Icon'
import { SnowProfileFigure } from './SnowProfileEditor'

// One entry in a trip's field record: code and time on the left, then its
// badges, title, facts, place, text, snow profile, and why it matters. Used
// on the Ride tab and inside a trip report.
export default function FieldEntryRow({ e, plotHeight }: { e: FieldEntry; plotHeight?: number }) {
  return (
    <li className="entry">
      <div className="entry-when">
        <span className="mono">{e.code}</span>
        <time dateTime={e.at}>{formatTime(e.at)}</time>
      </div>
      <div className="entry-body">
        <div className="badges">
          {e.badges.map((b) => (
            <span key={b.label} className={`badge${b.tone === 'flag' ? ' badge-flag' : ''}`}>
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
        {e.where && (
          <p className="entry-where">
            <Icon name="pin" size={14} />
            {e.where}
          </p>
        )}
        {e.body && <p className="entry-text">{e.body}</p>}
        {e.profile && <SnowProfileFigure profile={e.profile} plotHeight={plotHeight} />}
        {e.why && (
          <p className="entry-why">
            <span>Why it matters</span>
            {e.why}
          </p>
        )}
      </div>
    </li>
  )
}
