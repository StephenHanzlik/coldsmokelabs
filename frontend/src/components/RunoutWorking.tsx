import { useEffect, useState, type CSSProperties } from 'react'
import { formatRoute } from '../api/route'
import { TECHNICAL_NOTES } from '../api/auth'
import WorkingMark from './WorkingMark'

// What the avalanche path check says while it runs: a working phrase that
// changes in step with the mark's turn (3.6 s), its letters rising in one by
// one and a light running through them, then how long the check has run.
// The phrases are decoration, so they're hidden from screen readers, which
// hear one plain status line instead of a new phrase every few seconds.

export const RUNOUT_PHRASES = [
  'Checking tour plan against current conditions',
  'Accounting for overhead terrain',
  'Mapping start zones above the route',
  'Following debris paths to the valley floor',
  'Weighing aspects against today’s problems',
  'Measuring slope angles along the skin track',
  'Looking for terrain traps below the route',
]

// One turn of the working mark (`wm-mountain` in index.css).
const TURN_MS = 3600

// Any phrase but the one showing, so it never seems to stall.
export function nextPhrase(current: number, count: number, random = Math.random) {
  if (count < 2) return 0
  const step = 1 + Math.floor(random() * (count - 1))
  return (current + step) % count
}

export function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

export default function RunoutWorking({
  startedAt,
  finishedAt = null,
  className = 'callout',
}: {
  startedAt: string | null
  // Set once the run is done: the mark holds still, the phrase says so, and
  // the timer stops at the run's total time.
  finishedAt?: string | null
  className?: string
}) {
  const done = !!finishedAt
  const [phrase, setPhrase] = useState(() => Math.floor(Math.random() * RUNOUT_PHRASES.length))
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (done) return
    const id = window.setInterval(() => setPhrase((p) => nextPhrase(p, RUNOUT_PHRASES.length)), TURN_MS)
    return () => window.clearInterval(id)
  }, [done])

  useEffect(() => {
    if (done) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [done])

  const started = startedAt ? Date.parse(startedAt) : NaN
  const end = finishedAt ? Date.parse(finishedAt) : now
  const elapsed = Number.isNaN(started) || Number.isNaN(end) ? null : formatElapsed(end - started)
  const text = done ? 'Paths drawn' : RUNOUT_PHRASES[phrase]

  return (
    <div className={`${className} runout-pending${done ? ' is-done' : ''}`} role="status">
      <WorkingMark />
      <div className="runout-working">
        <span className="sr-only">{done ? `The run finished${elapsed ? ` in ${elapsed}` : ''}.` : 'Checking the route.'}</span>
        <p className="runout-phrase" aria-hidden="true">
          <span key={done ? 'done' : phrase} className="runout-phrase-text">
            {[...text].map((ch, i) =>
              ch === ' ' ? (
                ' '
              ) : (
                <span key={i} className="runout-letter" style={{ '--i': i } as CSSProperties}>
                  {ch}
                </span>
              ),
            )}
            {!done && <span className="runout-ellipsis">…</span>}
          </span>
          {elapsed && <span className="runout-elapsed">{done ? `in ${elapsed}` : elapsed}</span>}
        </p>
        <p className="runout-note">
          {done
            ? `Finished at ${new Date(end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}, from start to paths on the map.`
            : 'It takes a few minutes for each avalanche problem.'}{' '}
          {/* A new tab, so the check stays in view. */}
          {TECHNICAL_NOTES && (
            <a href={formatRoute({ view: 'technical-notes', note: 'tn-01' })} target="_blank" rel="noopener">
              How this works
            </a>
          )}
        </p>
      </div>
    </div>
  )
}
