import { Fragment, useEffect, useId, useMemo, useState } from 'react'
import { api, isNotFound } from '../api/client'
import type { Reflection, DecisionReflection, Observation, SnowProfileTest, TripShare } from '../api/types'
import { shareSummary } from '../api/share'
import { buildFieldRecord, formatTime } from '../api/records'
import { placeName } from '../api/states'
import { formatDate, formatTripDay } from '../api/format'
import { Card, Field } from '../components/Form'
import Icon from '../components/Icon'
import { OverviewCard, OvList, OvNote, Progress } from '../components/Overview'
import RouteMapField from '../components/RouteMapField'
import { useTripRoutes } from '../api/useTripRoutes'
import { RouteSparkline } from '../components/RouteProfile'
import { formatElapsed, routeElapsedMs, routeProfile, routeStats } from '../api/routeFile'
import { PhaseFrame, PhaseProps } from './TripWorkspace'
import { pinsOf } from '../map/useRecordPins'
import { loadPlanDraft } from '../api/planStore'
import type { TurnaroundPin } from '../map/useTurnaroundPin'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const newReflection = (): DecisionReflection => ({
  id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()),
  decision: '',
  reflection: '',
  entry_ids: [],
})

function readReflections(raw: unknown): DecisionReflection[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r): r is Partial<DecisionReflection> => !!r && typeof r === 'object')
    .map((r) => ({ ...newReflection(), ...r, entry_ids: Array.isArray(r.entry_ids) ? r.entry_ids : [] }))
}

export default function ReflectTab({ trip, sheet, header, onStatusChange, onGoTo }: PhaseProps) {
  const ids = useId()
  const [stored, setStored] = useState<Reflection | null>(null)
  const [observations, setObservations] = useState<Observation[]>([])
  const [tests, setTests] = useState<SnowProfileTest[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [summary, setSummary] = useState('')
  const [reflections, setReflections] = useState<DecisionReflection[]>([])
  const [lessons, setLessons] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The trip's Community share as saved, null while private, and the
  // switch's choice, which saving applies. Only a submitted trip can be
  // shared; it can be made private again at any time.
  const [share, setShare] = useState<TripShare | null>(null)
  const [wantShared, setWantShared] = useState(false)
  // The trip map's routes: the GPS track over the plan. The track also fills
  // the overview card's Recorded row.
  const routes = useTripRoutes(trip.id)
  const { planned, recorded } = routes

  const recordedSummary = useMemo(() => {
    if (!recorded) return null
    const miles = (routeStats(recorded.geojson).distanceM / 1609.344).toFixed(1)
    const elapsed = routeElapsedMs(recorded.geojson)
    return {
      text: elapsed !== null ? `${miles} mi · ${formatElapsed(elapsed)}` : `${miles} mi`,
      points: routeProfile(recorded.geojson),
      overlay: planned ? routeProfile(planned.geojson) : [],
    }
  }, [recorded, planned])

  useEffect(() => {
    let alive = true
    Promise.all([
      api.getReflection(trip.id).catch((e) => {
        // No reflection yet is the normal starting state.
        if (isNotFound(e)) return null
        throw e
      }),
      api.listObservations(trip.id),
      api.listSnowTests(trip.id),
      api.getShare(trip.id).catch(() => null),
    ])
      .then(([d, o, t, sh]) => {
        if (!alive) return
        setStored(d)
        setSummary(d?.summary ?? '')
        setLessons(d?.lessons_learned ?? '')
        setReflections(readReflections(d?.decision_reflections))
        setObservations(o ?? [])
        setTests(t ?? [])
        setShare(sh)
        setWantShared(!!sh)
      })
      .catch((e) => alive && setLoadError(String(e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [trip.id])

  const record = useMemo(() => buildFieldRecord(observations, tests), [observations, tests])
  const codeOf = useMemo(() => new Map(record.map((e) => [e.id, e.code])), [record])
  // Tour's placed entries stay on the map under the recorded track.
  const pins = useMemo(() => pinsOf(record), [record])
  // The plan's slopes to avoid and turnaround, from the Plan draft (kept in
  // this browser), drawn under the day as it went.
  const [plan] = useState(() => loadPlanDraft(trip.id).form)
  const turnaround: TurnaroundPin | null = plan.turnaround_at
    ? {
        at: plan.turnaround_at,
        title: [plan.turnaround_point.trim(), plan.turnaround_time].filter(Boolean).join(' · '),
      }
    : null

  const edit = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v)
    setDirty(true)
  }
  const setReflection = (i: number, patch: Partial<DecisionReflection>) => {
    setReflections((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
    setDirty(true)
  }

  const canShare = trip.status === 'submitted'
  const shareChanged = wantShared !== !!share
  const unsaved = dirty || shareChanged

  // Saves the reflection, then applies the share switch. A shared trip's summary
  // is refreshed on every save, so Community shows the lesson as it now reads.
  async function save(): Promise<Reflection | null> {
    setSaving(true)
    setError(null)
    let saved: Reflection
    try {
      saved = await api.upsertReflection(trip.id, {
        summary,
        lessons_learned: lessons,
        decision_reflections: reflections.filter((r) => r.decision.trim() || r.reflection.trim()),
      })
      setStored(saved)
      setDirty(false)
    } catch (e) {
      setError(`Couldn’t save the reflection: ${errorText(e)}`)
      setSaving(false)
      return null
    }
    try {
      if (wantShared && canShare) {
        setShare(await api.shareTrip(trip.id, shareSummary(trip.id, saved.lessons_learned)))
      } else if (!wantShared && share) {
        await api.unshareTrip(trip.id)
        setShare(null)
      }
    } catch (e) {
      // The switch stays where it was put, so saving again retries.
      setError(`Saved, but couldn’t ${wantShared ? 'share the trip' : 'make the trip private'}: ${errorText(e)}`)
    } finally {
      setSaving(false)
    }
    return saved
  }

  async function submit() {
    setSubmitting(true)
    setError(null)
    try {
      if (unsaved || !stored) {
        const saved = await save()
        if (!saved) return
      }
      const done = await api.submitReflection(trip.id)
      setStored(done)
      if (trip.status !== 'submitted') await onStatusChange('submitted')
    } catch (e) {
      setError(`Couldn’t submit the reflection: ${String(e)}`)
    } finally {
      setSubmitting(false)
    }
  }

  const filledReflections = reflections.filter((r) => r.decision.trim())
  const linked = new Set(reflections.flatMap((r) => r.entry_ids))
  const steps = [summary.trim().length > 0, filledReflections.length > 0, lessons.trim().length > 0, !!stored?.submitted_at]

  const aside = (
    <OverviewCard
      label="Reflect overview"
      title={trip.title}
      meta={<><span className="mono">Sheet {sheet}</span> · {placeName(trip.state, trip.state_other) ?? 'No state'} · {trip.start_date ? formatTripDay(trip.start_date, trip.start_time) : 'No date'}</>}
    >
      <Progress
        steps={steps.map((s, i) => (s ? 'done' : i === steps.findIndex((x) => !x) ? 'current' : 'ahead'))}
        label="Reflect"
        value={stored?.submitted_at ? 'Submitted' : unsaved ? 'Unsaved changes' : stored ? 'Saved' : 'Not started'}
      />
      <OvList rows={[{ label: 'Recorded', value: recordedSummary?.text ?? 'Not yet', empty: !recordedSummary }]} />
      {recordedSummary && <RouteSparkline points={recordedSummary.points} overlay={recordedSummary.overlay} />}
      <OvList
        rows={[
          { label: 'Field record', value: `${record.length} ${record.length === 1 ? 'entry' : 'entries'}`, empty: record.length === 0 },
          { label: 'Decision points', value: filledReflections.length || 'None yet', empty: filledReflections.length === 0 },
          { label: 'Entries referenced', value: linked.size ? `${linked.size} of ${record.length}` : 'None yet', empty: linked.size === 0 },
          {
            label: 'Submitted',
            value: stored?.submitted_at ? formatDate(stored.submitted_at.slice(0, 10)) : 'Not yet',
            empty: !stored?.submitted_at,
          },
          { label: 'Community', value: share ? `Shared · ${share.code}` : 'Private', empty: !share },
        ]}
      />
      {filledReflections.length > 0 && (
        <>
          <h3 className="ov-subhead">Decisions</h3>
          <ul className="ov-decisions">
            {filledReflections.map((r) => (
              <li key={r.id}>
                <span>{r.decision}</span>
                {r.entry_ids.length > 0 && (
                  <span className="mono">
                    {r.entry_ids
                      .map((id) => codeOf.get(id))
                      .filter(Boolean)
                      .map((code, i) => (
                        <Fragment key={code}>
                          {i > 0 && ' · '}
                          <span>{code}</span>
                        </Fragment>
                      ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <OvNote>Link each decision to the entries behind it, so next season you can see why you chose what you did.</OvNote>
    </OverviewCard>
  )

  if (loading) {
    return (
      <PhaseFrame header={header} aside={aside}>
        <div className="skeleton-list" aria-label="Loading reflection">
          <span />
          <span />
          <span />
        </div>
      </PhaseFrame>
    )
  }

  return (
    <PhaseFrame header={header} aside={aside}>
      <div className="stack">
        {loadError && <p className="callout callout-error">Couldn’t load the reflection. {loadError}</p>}

        <Card title="Summary">
          <div className="card-body">
            <Field label="How did the day go?" help="— where you went, conditions, how the plan held up" htmlFor={`${ids}-sum`}>
              <textarea id={`${ids}-sum`} className="input" rows={4} value={summary} onChange={(e) => edit(setSummary)(e.target.value)} />
              <RouteMapField
                routes={routes}
                expects={['planned', 'recorded']}
                pins={pins}
                areas={plan.avoid_map_areas}
                turnaround={turnaround}
                planToggle
              />
            </Field>
          </div>
        </Card>

        <Card title="Decision points" aside={<span className="count">{filledReflections.length || 'None yet'}</span>}>
          <div className="card-body">
            <p className="help help-lead">
              Pick the moments that mattered: where you committed, changed plans, or turned around. Say what you decided, what you based it
              on, and whether you’d decide the same way again.
            </p>
            <div className="reflections">
              {reflections.map((r, i) => (
                <div key={r.id} className="reflection">
                  <Field label="Decision" htmlFor={`${ids}-d-${i}`}>
                    <input
                      id={`${ids}-d-${i}`}
                      className="input"
                      placeholder="e.g. Turned around at the first bench"
                      value={r.decision}
                      onChange={(e) => setReflection(i, { decision: e.target.value })}
                    />
                  </Field>
                  <Field label="Looking back" htmlFor={`${ids}-r-${i}`}>
                    <textarea
                      id={`${ids}-r-${i}`}
                      className="input"
                      rows={3}
                      placeholder="What did you base it on? Would you decide the same way again?"
                      value={r.reflection}
                      onChange={(e) => setReflection(i, { reflection: e.target.value })}
                    />
                  </Field>
                  <fieldset className="field">
                    <legend className="field-label">
                      Based on <span className="field-help">— entries from the field record</span>
                    </legend>
                    {record.length === 0 ? (
                      <p className="help">
                        No field record yet.{' '}
                        <button type="button" className="link-btn" onClick={() => onGoTo('tour')}>
                          Write up the day in Tour
                        </button>{' '}
                        to link entries here.
                      </p>
                    ) : (
                      <div className="link-list">
                        {record.map((e) => {
                          const on = r.entry_ids.includes(e.id)
                          return (
                            <button
                              key={e.id}
                              type="button"
                              className="link-pick"
                              aria-pressed={on}
                              onClick={() =>
                                setReflection(i, {
                                  entry_ids: on ? r.entry_ids.filter((x) => x !== e.id) : [...r.entry_ids, e.id],
                                })
                              }
                            >
                              <span className="mono">{e.code}</span>
                              <span className="link-pick-title">{e.title}</span>
                              <span className="link-pick-time">{formatTime(e.at)}</span>
                              {on && <Icon name="check" size={14} />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </fieldset>
                  <button
                    type="button"
                    className="icon-btn reflection-remove"
                    aria-label={`Remove decision point ${i + 1}`}
                    onClick={() => {
                      setReflections((rs) => rs.filter((_, idx) => idx !== i))
                      setDirty(true)
                    }}
                  >
                    <Icon name="x" size={15} />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-dashed"
              onClick={() => {
                setReflections((rs) => [...rs, newReflection()])
                setDirty(true)
              }}
            >
              <Icon name="plus" size={14} />
              Add decision point
            </button>
          </div>
        </Card>

        <Card title="Lessons learned">
          <div className="card-body">
            <Field label="What would you do differently?" htmlFor={`${ids}-les`}>
              <textarea id={`${ids}-les`} className="input" rows={4} value={lessons} onChange={(e) => edit(setLessons)(e.target.value)} />
            </Field>
          </div>
        </Card>

        <Card title="Share to Community" aside={<span className="count">{share ? share.code : 'Private'}</span>}>
          <div className="card-body">
            <p className="help help-lead">
              Share the finished trip on the Community tab, so other tourers can learn from how the day went. You can make it private
              again at any time.
            </p>
            <div className="share-row">
              <div className="segmented segmented-sm" role="radiogroup" aria-label="Who can see this trip" aria-describedby={`${ids}-share`}>
                <button type="button" role="radio" aria-checked={!wantShared} disabled={saving || submitting} onClick={() => setWantShared(false)}>
                  Private
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={wantShared}
                  disabled={saving || submitting || (!wantShared && !canShare)}
                  onClick={() => setWantShared(true)}
                >
                  Shared
                </button>
              </div>
              <span id={`${ids}-share`} className={`saved${share && !shareChanged ? ' saved-ok' : ''}`} aria-live="polite">
                {shareChanged ? (
                  wantShared ? 'Save the trip to share it.' : 'Save the trip to make it private.'
                ) : share && !canShare ? (
                  'Shared, but hidden from Community until the trip is reflected on again.'
                ) : share ? (
                  <>
                    <Icon name="check" size={14} />
                    <span>
                      Shared on {formatDate(share.shared_at.slice(0, 10))}, under your username.{' '}
                      <a href="#/trips/community">See it on Community</a>
                    </span>
                  </>
                ) : canShare ? (
                  'Only you can see this trip.'
                ) : (
                  'Submit the reflection first, then you can share the trip.'
                )}
              </span>
            </div>
            <dl className="share-scope">
              <div>
                <dt>Shared</dt>
                <dd>
                  The trip’s name, state, and dates; the planned route and GPS track; the field record, with where each entry was
                  made; the plan’s avalanche problems and party size; and your lesson learned.
                </dd>
              </div>
              <div>
                <dt>Stays private</dt>
                <dd>Your group’s names and contacts, the rest of the plan, the summary, and your decision points.</dd>
              </div>
            </dl>
          </div>
        </Card>

        <div className="card action-bar">
          {error ? (
            <span className="saved saved-error">{error}</span>
          ) : stored?.submitted_at ? (
            <span className="saved saved-ok">
              <Icon name="check" size={14} />
              Submitted {new Date(stored.submitted_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
              {unsaved && ' · unsaved changes'}
            </span>
          ) : (
            <span className="saved">{unsaved ? 'Unsaved changes' : stored ? 'Saved to this trip' : 'Not saved yet'}</span>
          )}
          {/* Until it's submitted, the reflection can be saved as a draft. Once
              submitted, Submit saves changes to the submitted trip, the
              share switch included. */}
          <div className="btn-row">
            {stored?.submitted_at ? (
              <button type="button" className="btn btn-accent" onClick={save} disabled={saving || !unsaved}>
                {saving ? 'Submitting…' : 'Submit'}
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-quiet" onClick={save} disabled={saving || submitting || !unsaved}>
                  {saving && !submitting ? 'Saving…' : 'Save draft'}
                </button>
                <button type="button" className="btn btn-accent" onClick={submit} disabled={submitting || saving}>
                  {submitting ? 'Submitting…' : 'Submit'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </PhaseFrame>
  )
}
