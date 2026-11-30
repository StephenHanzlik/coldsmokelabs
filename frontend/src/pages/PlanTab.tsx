import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import {
  AvalancheProblem,
  DANGER_LEVELS,
  ELEVATION_BANDS,
  cellKey,
  dangerLabel,
  GEAR_ITEMS,
  GROUP_TOPICS,
  PLAN_SECTIONS,
  PROBLEM_TYPES,
  PlanSectionId,
  PlanningForm,
  SourceLink,
  TERRAIN_EXPOSURES,
  describedProblems,
  emptyMember,
  emptyProblem,
  exposureShort,
  namedMembers,
  planProgress,
  sectionProgress,
} from '../api/planForm'
import { PlanDraft, flushPlanDraft, loadPlanDraft, savePlanDraft } from '../api/planStore'
import { usePlanCheck } from '../api/auth'
import { api } from '../api/client'
import type { ForecastZones, PlanCheckResult, PlanEvent, PlanSnapshot } from '../api/types'
import { CenterLink } from '../components/TripPlace'
import CenterRatings from '../components/CenterRatings'
import { avalancheCenter } from '../api/avalancheCenters'
import { placeName, stateName } from '../api/states'
import { formatDate, formatTripDay } from '../api/format'
import { Count, Field, Guide, SavedAt, SectionCard } from '../components/Form'
import Icon from '../components/Icon'
import BuddyMark from '../components/BuddyMark'
import { routePointsOutside } from '../map/zoneContains'
import { zoneLabel } from '../components/ZonePicker'
import WeatherIcon from '../components/WeatherIcon'
import { OverviewCard, OvList, OvNote, Progress } from '../components/Overview'
import { PhaseFoot } from '../components/PhaseFoot'
import Rose, { problemColor } from '../components/Rose'
import RouteMapField from '../components/RouteMapField'
import AreaList from '../components/AreaList'
import CheckInList from '../components/CheckInList'
import { TURNAROUND_CODE, TurnaroundPin } from '../map/useTurnaroundPin'
import { useTripRoutes } from '../api/useTripRoutes'
import { formatRoute, navigate, type PlannerTool } from '../api/route'
import { PhaseFrame, PhaseProps } from './TripWorkspace'

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((x) => x !== value) : [...list, value]

function firstOpenSection(form: PlanningForm): PlanSectionId {
  const next = PLAN_SECTIONS.find((s) => {
    const p = sectionProgress(form, s.id)
    return p.done < p.total
  })
  return next?.id ?? 'confidence'
}

function sectionSummary(form: PlanningForm, id: PlanSectionId): string {
  switch (id) {
    case 'group':
      return namedMembers(form)
        .map((m) => m.name.trim())
        .join(', ')
    case 'hazard': {
      const names = describedProblems(form).map((p) => p.problem_type.trim())
      return [dangerLabel(form.forecast_danger), names.join(', ')].filter(Boolean).join(' · ')
    }
    case 'terrain': {
      const parts = [exposureShort(form.terrain_exposure)]
      const n = form.avoid_map_areas.length
      if (n) parts.push(`${n} ${n === 1 ? 'slope' : 'slopes'} to avoid`)
      if (form.turnaround_time) parts.push(`turn around ${form.turnaround_time}`)
      return parts.filter(Boolean).join(' · ')
    }
    case 'emergency':
      return form.itinerary_shared_with.trim() ? `Plan left with ${form.itinerary_shared_with.trim()}` : ''
    case 'confidence':
      return form.confidence_statement.trim().slice(0, 80)
  }
}

/** A quiet invite to draw a map item: opens the Route planner on its tool. */
function MapLink({ icon, href, children }: { icon: 'plus' | 'pin' | 'mark'; href: string; children: ReactNode }) {
  return (
    <a className="map-link" href={href}>
      <Icon name={icon} size={13} />
      {children}
      <Icon name="external" size={11} />
    </a>
  )
}

export default function PlanTab({ trip, sheet, header, onStatusChange, onGoTo, onUpdate }: PhaseProps) {
  const [draft, setDraft] = useState<PlanDraft>(() => loadPlanDraft(trip.id))
  const routes = useTripRoutes(trip.id)
  const [open, setOpen] = useState<PlanSectionId | null>(() => firstOpenSection(loadPlanDraft(trip.id).form))
  const [saveFailed, setSaveFailed] = useState(false)
  const [signing, setSigning] = useState(false)
  const [signError, setSignError] = useState<string | null>(null)
  const form = draft.form
  const ids = useId()
  // The trip map is drawn on in the Route planner, opened on this trip in
  // the same tab (so this form can't autosave old map items over it); here
  // it only shows what's on it.
  const plannerUrl = formatRoute({ view: 'route-planner', tripId: trip.id })
  const plannerToolUrl = (tool: PlannerTool) => formatRoute({ view: 'route-planner', tripId: trip.id, tool })

  // Autosave shortly after each change. Only a real change counts: the map
  // reports its areas back as it loads, and saving then would stamp an
  // untouched draft as newer than the server's copy (api/planStore.ts).
  const lastSaved = useRef(JSON.stringify(draft.form))
  useEffect(() => {
    const json = JSON.stringify(form)
    if (json === lastSaved.current) return
    const t = setTimeout(() => {
      lastSaved.current = json
      const savedAt = new Date().toISOString()
      const ok = savePlanDraft(trip.id, { ...draft, form, savedAt })
      setSaveFailed(!ok)
      if (ok) setDraft((d) => ({ ...d, savedAt }))
    }, 450)
    return () => clearTimeout(t)
  }, [form])

  function update<K extends keyof PlanningForm>(key: K, value: PlanningForm[K]) {
    setDraft((d) => ({ ...d, form: { ...d.form, [key]: value } }))
  }

  // Group: a list of names. Enter in a name adds the next one.
  const memberList = useRef<HTMLUListElement>(null)
  const setMemberName = (i: number, name: string) =>
    update('group', form.group.map((m, idx) => (idx === i ? { ...m, name } : m)))
  const removeMember = (i: number) => update('group', form.group.filter((_, idx) => idx !== i))
  function addMember() {
    update('group', [...form.group, emptyMember()])
    requestAnimationFrame(() => {
      const inputs = memberList.current?.querySelectorAll('input')
      inputs?.[inputs.length - 1]?.focus()
    })
  }

  // Problems
  const setProblem = (i: number, patch: Partial<AvalancheProblem>) =>
    update('avalanche_problems', form.avalanche_problems.map((p, idx) => (idx === i ? { ...p, ...patch } : p)))
  // Rose picking: single cells or a whole aspect wedge.
  const setCells = (i: number, cells: string[]) => setProblem(i, { cells })
  const toggleCells = (i: number, keys: string[]) => {
    const current = form.avalanche_problems[i].cells
    const allOn = keys.every((k) => current.includes(k))
    setCells(i, allOn ? current.filter((c) => !keys.includes(c)) : [...current, ...keys.filter((k) => !current.includes(k))])
  }
  const aspectCells = (aspect: string) => ELEVATION_BANDS.map((b) => cellKey(aspect, b.key))
  const removeProblem = (i: number) =>
    update('avalanche_problems', form.avalanche_problems.filter((_, idx) => idx !== i))

  const memberNames = namedMembers(form).map((m) => m.name.trim())

  // The map items' lists show once the map has something on it: the
  // planned route, normally, which the Route field above asks for first.
  const mapReady =
    !!routes.planned || form.avoid_map_areas.length > 0 || form.turnaround_at !== null || form.check_ins.length > 0
  // Time first, as the overview has it: the pin's label can cut its end off.
  const turnaroundTitle = [form.turnaround_time, form.turnaround_point.trim()].filter(Boolean).join(' · ')
  const turnaroundPin: TurnaroundPin | null = form.turnaround_at ? { at: form.turnaround_at, title: turnaroundTitle } : null

  function go(id: PlanSectionId) {
    setOpen(id)
    requestAnimationFrame(() =>
      document.getElementById(`${ids}-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }

  // Saves the zone on the trip, which the ratings card then reads.
  async function chooseZone(zone: string) {
    try {
      await onUpdate({
        title: trip.title,
        state: trip.state,
        state_other: trip.state_other,
        avalanche_center: trip.avalanche_center,
        avalanche_zone: zone,
        start_date: trip.start_date,
        start_time: trip.start_time,
      })
    } catch (e) {
      setSignError(`The zone could not be saved: ${String(e)}`)
    }
  }

  // The server has unlocked the plan; this browser follows, and saves that.
  function reopened() {
    const next = { ...draft, signedOffAt: null, savedAt: new Date().toISOString() }
    if (!savePlanDraft(trip.id, next)) setSaveFailed(true)
    setDraft(next)
  }

  // The forecast the group reads, saved with the sign-off. Fetched here, once:
  // a locked plan never fetches it again.
  async function takeSnapshot(): Promise<PlanSnapshot> {
    const takenAt = new Date().toISOString()
    const zones = center ? await api.getCenterZones(center.id) : null
    const planned = routes.planned?.geojson ?? null
    const day = trip.start_date ?? takenAt.slice(0, 10)
    const forecast = planned ? await api.getPlannerRouteForecast(planned, day) : null
    return {
      taken_at: takenAt,
      danger_level: draft.form.forecast_danger,
      center: center && zones ? { id: center.id, zones } : null,
      route: planned && forecast ? { day, forecast } : null,
    }
  }

  async function signOff() {
    setSigning(true)
    setSignError(null)
    let snapshot: PlanSnapshot
    try {
      snapshot = await takeSnapshot()
    } catch (e) {
      setSignError(`The plan is not signed off, because its forecast could not be saved with it: ${String(e)}. Check your connection, then sign off again.`)
      setSigning(false)
      return
    }
    const signedOffAt = new Date().toISOString()
    const next = { ...draft, signedOffAt, savedAt: signedOffAt, snapshot }
    if (!savePlanDraft(trip.id, next)) setSaveFailed(true)
    setDraft(next)
    try {
      if (trip.status === 'plan') await onStatusChange('tour')
    } catch (e) {
      setSignError(`The plan is signed off, but the trip could not be moved to Tour: ${String(e)}`)
    } finally {
      setSigning(false)
    }
  }

  const total = planProgress(form)
  const order = PLAN_SECTIONS.map((s) => s.id)

  const footer = (id: PlanSectionId) => {
    const i = order.indexOf(id)
    const prev = order[i - 1]
    const next = PLAN_SECTIONS[i + 1]
    return (
      <>
        {saveFailed ? (
          <span className="saved saved-error">Couldn’t save in this browser. Keep this tab open.</span>
        ) : (
          <SavedAt at={draft.savedAt} where="this browser" />
        )}
        <div className="btn-row">
          {/* Sign-off (05) is the last section, and its button sits right under it:
              a Back button there only competes with it. */}
          {prev && next && (
            <button type="button" className="btn btn-quiet" onClick={() => go(prev)}>
              Back
            </button>
          )}
          {next && (
            <button type="button" className="btn btn-primary" onClick={() => go(next.id)}>
              Continue to {next.no}
              <Icon name="arrow-right" size={14} />
            </button>
          )}
        </div>
      </>
    )
  }

  const problems = form.avalanche_problems
    .map((p, i) => ({ p, color: problemColor(i) }))
    .filter(({ p }) => p.problem_type.trim() && p.cells.length > 0)

  const center = avalancheCenter(trip.avalanche_center)
  // The center's zones, to check the planned route against the saved zone.
  const [zones, setZones] = useState<ForecastZones | null>(null)
  const [warnedKey, setWarnedKey] = useState<string | null>(null)
  useEffect(() => {
    if (!center) return
    let live = true
    api
      .getCenterZones(center.id)
      .then((z) => live && setZones(z))
      .catch(() => live && setZones(null))
    return () => {
      live = false
    }
  }, [center?.id])
  // A pop-up once for each saved zone and planned route: when the route leaves the zone.
  const zoneFeature = zones?.features.find((f) => String(f.id) === trip.avalanche_zone) ?? null
  const planned = routes.planned?.geojson ?? null
  const outside = zoneFeature && planned ? routePointsOutside(planned, zoneFeature) : 0
  const warnKey = `${trip.avalanche_zone}|${routes.planned?.id ?? ''}|${routes.planned?.updated_at ?? ''}`
  const routeWarning =
    outside > 0 && zoneFeature && zones && warnedKey !== warnKey ? { key: warnKey, zoneName: zoneLabel(zones, String(zoneFeature.id)) } : null
  // Signing off locks the plan until it is reopened (the server refuses edits too).
  const locked = !!draft.signedOffAt
  // Conditions' prompt sends you to the trip's own center, or to avalanche.org
  // when the trip has none.
  const centerSource: SourceLink[] = center ? [{ label: center.abbr, href: center.url, region: stateName(trip.state) ?? center.name }] : []

  const aside = (
    <>
    <OverviewCard
      label="Plan overview"
      title={trip.title}
      meta={<><span className="mono">Sheet {sheet}</span> · {placeName(trip.state, trip.state_other) ?? 'No state'} · {trip.start_date ? formatTripDay(trip.start_date, trip.start_time) : 'No date'}</>}
    >
      <Progress
        steps={PLAN_SECTIONS.map((s) => {
          const p = sectionProgress(form, s.id)
          if (p.total > 0 && p.done === p.total) return 'done'
          return s.id === open ? 'current' : 'ahead'
        })}
        label="Plan"
        value={`${total.done} of ${total.total}`}
      />
      <OvList
        rows={[
          {
            label: 'Party',
            value: memberNames.length ? `${memberNames.length} ${memberNames.length === 1 ? 'member' : 'members'}` : 'Not set',
            empty: memberNames.length === 0,
          },
          {
            label: 'Forecast danger',
            value: dangerLabel(form.forecast_danger) || 'Not set',
            empty: form.forecast_danger === null,
          },
        ]}
      />
      <div className="ov-roses">
        {center && (
          <p className="ov-rose-source">
            <span>Avalanche center</span>
            <CenterLink id={center.id} />
          </p>
        )}
        {problems.length === 0 ? (
          <p className="ov-empty">Avalanche problems from Conditions appear here by aspect and elevation.</p>
        ) : (
          <div className="ov-rose-grid">
            {problems.map(({ p, color }, i) => (
              <figure key={i} className="ov-rose">
                <Rose cells={p.cells} color={color} />
                <figcaption>
                  <i style={{ background: color }} aria-hidden="true" />
                  {p.problem_type}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
      <OvList
        rows={[
          { label: 'Terrain', value: exposureShort(form.terrain_exposure) || 'Not set', empty: !form.terrain_exposure },
          // The trip's own start time (New trip, or Edit details), beside the
          // turnaround it's measured against.
          { label: 'Start time', value: trip.start_time || 'Not set', empty: !trip.start_time },
          {
            label: 'Turnaround',
            value: [form.turnaround_time, form.turnaround_point].filter(Boolean).join(' · ') || 'Not set',
            empty: !form.turnaround_time && !form.turnaround_point,
          },
          { label: 'Plan left with', value: form.itinerary_shared_with || 'Not set', empty: !form.itinerary_shared_with },
          {
            label: 'Signed off',
            value: draft.signedOffAt ? formatDate(draft.signedOffAt.slice(0, 10)) : 'Not yet',
            empty: !draft.signedOffAt,
          },
        ]}
      />
      <OvNote>From your plan entries, not the forecast itself.</OvNote>
    </OverviewCard>
    </>
  )

  const section = (id: PlanSectionId) => PLAN_SECTIONS.find((s) => s.id === id)!
  const cardProps = (id: PlanSectionId) => {
    const s = section(id)
    const p = sectionProgress(form, id)
    return {
      no: s.no,
      title: s.title,
      rule: s.rule,
      links: id === 'hazard' && centerSource.length ? centerSource : s.links,
      // Under the prompt (and the ratings, when the trip has a center), a
      // reminder that the app's shortcuts don't do the thinking. It stays
      // when the ratings card is folded.
      ruleAside:
        id === 'hazard' ? (
          <>
            {center && (
              <CenterRatings
                center={center}
                tripDate={trip.start_date}
                frozen={draft.snapshot ? (draft.snapshot.center?.zones ?? null) : undefined}
                asOf={draft.snapshot?.taken_at}
                zoneId={trip.avalanche_zone}
                onChooseZone={draft.snapshot ? undefined : chooseZone}
              />
            )}
            <p className="judgment-note">
              Read the full forecast, think it through, and talk it over with your partners before you settle on a
              plan. Nothing in this app replaces avalanche training, knowledge of the terrain and problems, or your
              own judgment.
            </p>
          </>
        ) : undefined,
      locked,
      status: <Count done={p.done} total={p.total} />,
      summary: sectionSummary(form, id),
      open: open === id,
      onOpen: () => setOpen(open === id ? null : id),
      footer: footer(id),
    }
  }

  return (
    <PhaseFrame header={header} aside={aside}>
      {routeWarning && <ZoneWarning zoneName={routeWarning.zoneName} onClose={() => setWarnedKey(routeWarning.key)} />}
      <div className="stack">
        {/* 01 The party */}
        <div id={`${ids}-group`} className="anchor">
          <SectionCard {...cardProps('group')}>
            <div className="field">
              <span className="field-label" id={`${ids}-who`}>
                Names
              </span>
              <ul className="member-list" ref={memberList} aria-labelledby={`${ids}-who`}>
                {form.group.map((m, i) => (
                  <li key={i} className="member-row">
                    <input
                      className="input"
                      aria-label={`Person ${i + 1}`}
                      placeholder={i === 0 ? 'Name' : undefined}
                      value={m.name}
                      onChange={(e) => setMemberName(i, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          if (m.name.trim()) addMember()
                        }
                      }}
                    />
                    {form.group.length > 1 && (
                      <button type="button" className="icon-btn" aria-label={`Remove ${m.name || `person ${i + 1}`}`} onClick={() => removeMember(i)}>
                        <Icon name="x" size={15} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-dashed" onClick={addMember}>
                <Icon name="plus" size={14} />
                Add person
              </button>
            </div>

            <Field label="Talk it through" help="— optional" htmlFor={`${ids}-talk`}>
              <Guide title="What to talk about">
                <ul>
                  {GROUP_TOPICS.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </Guide>
              <textarea
                id={`${ids}-talk`}
                className="input"
                rows={2}
                value={form.group_notes}
                onChange={(e) => update('group_notes', e.target.value)}
              />
            </Field>
          </SectionCard>
        </div>

        {/* 02 Conditions */}
        <div id={`${ids}-hazard`} className="anchor">
          <SectionCard {...cardProps('hazard')}>
            <fieldset className="field">
              <legend className="field-label">Forecast danger for the day</legend>
              <Guide>
                <p>
                  Where the forecast rates each elevation band, pick the highest rating in the terrain you plan to
                  travel through. Click the chosen rating again to clear it.
                </p>
              </Guide>
              <div className="danger-scale">
                {DANGER_LEVELS.map((d) => (
                  <label key={d.level} className="danger-level" style={{ '--level': d.color } as CSSProperties}>
                    <input
                      type="radio"
                      name={`${ids}-danger`}
                      value={d.level}
                      checked={form.forecast_danger === d.level}
                      onChange={() => update('forecast_danger', d.level)}
                      onClick={() => form.forecast_danger === d.level && update('forecast_danger', null)}
                    />
                    <span>{d.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field-label-row">
              <h3 className="field-label">Avalanche problems</h3>
              <Guide title="What the fields mean">
                <ul>
                  <li>
                    <strong>The rose:</strong> each wedge is an aspect, the direction a slope faces. The rings are
                    elevation bands: the center is above treeline, the middle near treeline, and the outside below
                    treeline. Click every cell the advisory names; a letter selects its whole wedge.
                  </li>
                  <li>
                    <strong>Size:</strong> destructive size, from D1 (relatively harmless to people) to D5 (largest known).
                  </li>

                </ul>
              </Guide>
            </div>
            <datalist id={`${ids}-types`}>
              {PROBLEM_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <div className="problems">
              {form.avalanche_problems.map((p, i) => (
                <div key={i} className="problem">
                  <i className="problem-key" style={{ background: problemColor(i) }} aria-hidden="true" />
                  <div className="problem-fields">
                    <Field label="Type" htmlFor={`${ids}-pt-${i}`}>
                      <input
                        id={`${ids}-pt-${i}`}
                        className="input"
                        list={`${ids}-types`}
                        placeholder="e.g. Wind slab"
                        value={p.problem_type}
                        onChange={(e) => setProblem(i, { problem_type: e.target.value })}
                      />
                    </Field>
                    <Field label="Size" htmlFor={`${ids}-ps-${i}`}>
                      <input id={`${ids}-ps-${i}`} className="input" placeholder="D2" value={p.size} onChange={(e) => setProblem(i, { size: e.target.value })} />
                    </Field>
                    <Field label="Terrain features" htmlFor={`${ids}-pf-${i}`} className="span-2">
                      <input
                        id={`${ids}-pf-${i}`}
                        className="input"
                        placeholder="e.g. Lee of ridgelines, gullies"
                        value={p.terrain_features}
                        onChange={(e) => setProblem(i, { terrain_features: e.target.value })}
                      />
                    </Field>
                    <Field label="Through the day" htmlFor={`${ids}-pd-${i}`} className="span-2">
                      <input
                        id={`${ids}-pd-${i}`}
                        className="input"
                        placeholder="e.g. Rising with afternoon wind"
                        value={p.danger_trend_timing}
                        onChange={(e) => setProblem(i, { danger_trend_timing: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="problem-where">
                    <span className="field-label">
                      Where <span className="field-help">— click the rose</span>
                    </span>
                    <Rose
                      className="rose-picker"
                      cells={p.cells}
                      color={problemColor(i)}
                      label={`Problem ${i + 1}: aspects and elevation bands`}
                      onToggle={(cell) => setCells(i, toggle(p.cells, cell))}
                      onToggleAspect={(a) => toggleCells(i, aspectCells(a))}
                    />
                    <button type="button" className="link-btn rose-clear" disabled={p.cells.length === 0} onClick={() => setCells(i, [])}>
                      Clear
                    </button>
                  </div>
                  {form.avalanche_problems.length > 1 && (
                    <button type="button" className="icon-btn problem-remove" aria-label={`Remove problem ${i + 1}`} onClick={() => removeProblem(i)}>
                      <Icon name="x" size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-dashed"
              onClick={() => update('avalanche_problems', [...form.avalanche_problems, emptyProblem()])}
            >
              <Icon name="plus" size={14} />
              Add problem
            </button>

            <Field label="Forecast summary" help="— the headline, recent avalanches, and the travel advice" htmlFor={`${ids}-km`} className="field-gap">
              <textarea id={`${ids}-km`} className="input" rows={3} value={form.advisory_key_message} onChange={(e) => update('advisory_key_message', e.target.value)} />
            </Field>

            {/* The center covers the problems and key message above; the
                weather is ours, and Plan records it rather than shows it: the
                weather along the planned route, for the trip day, on the Route
                planner (in this tab, where the trip's map is edited), and
                current forecasts and SNOTEL stations on the Conditions map,
                opened on the trip's center's zones in a new tab. */}
            <div className="field-gap">
              <div className="source-box">
                <span className="invite-tile" aria-hidden="true">
                  <WeatherIcon sky="snow" size={20} />
                </span>
                {routes.planned ? (
                  <p className="source-box-text">
                    See the weather along your route for the trip day in the{' '}
                    <a className="source-link" href={plannerUrl}>
                      route planner
                    </a>
                    , and current forecasts and SNOTEL stations on the conditions map.
                  </p>
                ) : (
                  <p className="source-box-text">Current weather forecasts and SNOTEL stations, on the conditions map.</p>
                )}
                <a
                  className="btn btn-sm btn-primary"
                  href={formatRoute({ view: 'conditions', center: trip.avalanche_center ?? undefined })}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Explore the conditions map
                  <Icon name="external" size={12} />
                  <span className="sr-only"> (opens in a new window)</span>
                </a>
              </div>
              <Field label="Weather that matters today" help="— new snow, wind, warming" htmlFor={`${ids}-wx`}>
                <textarea id={`${ids}-wx`} className="input" rows={3} value={form.weather_factors} onChange={(e) => update('weather_factors', e.target.value)} />
              </Field>
            </div>
          </SectionCard>
        </div>

        {/* 03 Route and terrain */}
        <div id={`${ids}-terrain`} className="anchor">
          <SectionCard {...cardProps('terrain')}>
            <fieldset className="field">
              <legend className="field-label">Will you be entering avalanche terrain today?</legend>
              <Guide>
                <p>Pick the most the group will take on, then hold the route to it.</p>
                <ul>
                  <li>Doubt is a reason to pick less: a higher rating, a new place, a snowpack you haven’t watched, or anyone uneasy.</li>
                  <li>Picking more takes a snowpack you trust, the skill to move through that terrain, and an easy way back out.</li>
                </ul>
              </Guide>
              <div className="options">
                {TERRAIN_EXPOSURES.map((m) => (
                  <label key={m.value} className="option">
                    <input
                      type="radio"
                      name={`${ids}-exposure`}
                      value={m.value}
                      checked={form.terrain_exposure === m.value}
                      onChange={() => update('terrain_exposure', m.value)}
                    />
                    <span>
                      <strong>{m.short}</strong>
                      <span className="option-desc">{m.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <Field label="Route" help="— where you’ll regroup, and how you’ll handle each slope" htmlFor={`${ids}-route`}>
              <Guide title="Working out the route">
                <p>Weigh a few lines against today’s conditions and your group dynamics before settling on one.</p>
                <ul>
                  <li>Look for slopes steep enough to slide that the route crosses or runs beneath.</li>
                  <li>Prefer the line that misses them, or gets past them quickly.</li>
                  <li>Time the day around warming, wind, and daylight.</li>
                </ul>
              </Guide>
              <textarea id={`${ids}-route`} className="input" rows={3} value={form.route} onChange={(e) => update('route', e.target.value)} />
              <RouteMapField
                routes={routes}
                expects={['planned']}
                areas={form.avoid_map_areas}
                turnaround={turnaroundPin}
                checkIns={form.check_ins}
                onDraw={() => navigate({ view: 'route-planner', tripId: trip.id })}
                promptWithMap={false}
              />
              {/* Framed like Conditions' source line: a place to go, not a field. */}
              {mapReady && (
                <p className="source-invite plan-map-invite">
                  <span className="source-invite-glyph" aria-hidden="true">
                    <Icon name="route" size={18} />
                  </span>
                  <span>
                    Draw the route, slopes to avoid, turnaround, and check-ins with the{' '}
                    <a className="source-link" href={plannerUrl}>
                      route planner
                      <Icon name="external" size={11} />
                    </a>
                    .
                  </span>
                </p>
              )}
            </Field>
            <Field label="Slopes to avoid" htmlFor={`${ids}-avoid`}>
              <textarea id={`${ids}-avoid`} className="input" rows={2} value={form.avoid_areas} onChange={(e) => update('avoid_areas', e.target.value)} />
              {form.avoid_map_areas.length > 0 && (
                <div className="plan-map-list">
                  <AreaList areas={form.avoid_map_areas} onChange={(areas) => update('avoid_map_areas', areas)} label="Slopes to avoid, on the trip map" />
                </div>
              )}
              {/* There can be any number, so the invite stays under the list. */}
              {mapReady && (
                <MapLink icon="plus" href={plannerToolUrl('areas')}>
                  {form.avoid_map_areas.length > 0 ? 'Outline another on the trip map' : 'Outline them on the trip map'}
                </MapLink>
              )}
            </Field>
            {(form.check_ins.length > 0 || mapReady) && (
              <Field label="Check-ins" help="— planned stops to regroup and reassess">
                {form.check_ins.length > 0 && (
                  <div className="plan-map-list">
                    <CheckInList points={form.check_ins} onChange={(points) => update('check_ins', points)} label="Check-ins, on the trip map" />
                  </div>
                )}
                {mapReady && (
                  <MapLink icon="mark" href={plannerToolUrl('check-in')}>
                    {form.check_ins.length > 0 ? 'Mark another check-in on the trip map' : 'Mark check-ins on the trip map'}
                  </MapLink>
                )}
              </Field>
            )}
            <div className="grid-2">
              <Field label="Turnaround point" htmlFor={`${ids}-tp`}>
                <input id={`${ids}-tp`} className="input" value={form.turnaround_point} onChange={(e) => update('turnaround_point', e.target.value)} />
              </Field>
              <Field label="Turnaround time" htmlFor={`${ids}-tt`}>
                <input id={`${ids}-tt`} className="input" type="time" value={form.turnaround_time} onChange={(e) => update('turnaround_time', e.target.value)} />
              </Field>
            </div>
            {form.turnaround_at ? (
              <div className="turnaround-row">
                <i className="pin-key pin-key-turnaround" aria-hidden="true" />
                <b className="area-code">{TURNAROUND_CODE}</b>
                <span>{turnaroundTitle || 'On the trip map'}</span>
                <button type="button" className="link-btn" onClick={() => update('turnaround_at', null)}>
                  Remove
                </button>
              </div>
            ) : (
              mapReady && (
                <MapLink icon="pin" href={plannerToolUrl('turnaround')}>
                  Place your turnaround on the trip map
                </MapLink>
              )
            )}
            <Field label="Backup plan" help="— in case the day isn’t what you expected" htmlFor={`${ids}-alt`}>
              <textarea id={`${ids}-alt`} className="input" rows={2} value={form.alternative_route} onChange={(e) => update('alternative_route', e.target.value)} />
            </Field>

          </SectionCard>
        </div>

        {/* 04 If something goes wrong */}
        <div id={`${ids}-emergency`} className="anchor">
          <SectionCard {...cardProps('emergency')}>
            <Field label="Who has your plan at home?" htmlFor={`${ids}-itin`}>
              <input
                id={`${ids}-itin`}
                className="input"
                value={form.itinerary_shared_with}
                onChange={(e) => update('itinerary_shared_with', e.target.value)}
              />
            </Field>
            <Field label="Group gear" help="— optional: who carries what" htmlFor={`${ids}-gear`}>
              <Guide title="Gear to share out">
                <ul>
                  {GEAR_ITEMS.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </Guide>
              <textarea
                id={`${ids}-gear`}
                className="input"
                rows={2}
                value={form.gear_notes}
                onChange={(e) => update('gear_notes', e.target.value)}
              />
            </Field>
          </SectionCard>
        </div>

        {/* 05 Sign-off */}
        <div id={`${ids}-confidence`} className="anchor">
          <SectionCard {...cardProps('confidence')}>
            <Field label="Why is this plan right for this group today?" htmlFor={`${ids}-conf`}>
              <textarea
                id={`${ids}-conf`}
                className="input"
                rows={3}
                value={form.confidence_statement}
                onChange={(e) => update('confidence_statement', e.target.value)}
              />
            </Field>
          </SectionCard>
        </div>

        {/* Under every section, not inside Sign-off, so it's there whichever is open. */}
        {draft.signedOffAt ? (
          <PhaseFoot
            done
            title={`Signed off ${formatDate(draft.signedOffAt.slice(0, 10))}`}
            error={signError}
            control={
              <>
                <PlanLog key={draft.signedOffAt} tripId={trip.id} />
                <ReopenPlan tripId={trip.id} onReopened={reopened} />
              </>
            }
            actions={
              <button type="button" className="btn btn-primary" onClick={() => onGoTo('tour')}>
                Go to Tour
                <Icon name="arrow-right" size={14} />
              </button>
            }
          >
            Copy the essentials into your field book before you leave. The plan is locked. Reopen it to change it.
          </PhaseFoot>
        ) : (
          <PhaseFoot
            title="Next: Tour"
            error={signError}
            control={<PlanLog key="open" tripId={trip.id} />}
            status={
              total.done === 0
                ? `None of the ${total.total} items is filled in yet.`
                : total.done < total.total
                  ? `${total.total - total.done} of ${total.total} items are still open.`
                  : 'Every item is filled in.'
            }
            actions={
              <>
                <BuddyCheckButton tripId={trip.id} />
                <button type="button" className="btn btn-accent" onClick={signOff} disabled={signing}>
                  {signing ? 'Signing off…' : 'Sign off plan'}
                </button>
              </>
            }
          >
            Signing off moves the trip to Tour, where you write up the day from your field book. Signing off locks the plan.
            You can reopen it to change it.
          </PhaseFoot>
        )}
      </div>
    </PhaseFrame>
  )
}

// The plan's log of sign-offs and reopenings, oldest first. Shown only once there is one.
function PlanLog({ tripId }: { tripId: string }) {
  const [events, setEvents] = useState<PlanEvent[]>([])
  useEffect(() => {
    let live = true
    api
      .getPlanEvents(tripId)
      .then((e) => live && setEvents(e))
      .catch(() => live && setEvents([]))
    return () => {
      live = false
    }
  }, [tripId])
  if (events.length === 0) return null
  return (
    <ol className="plan-log">
      {events.map((e, i) => (
        <li key={i}>
          <span>{e.kind === 'signed_off' ? 'Signed off' : 'Reopened'}</span>
          {e.created_at && <span> · {formatDate(e.created_at.slice(0, 10))}</span>}
          {e.note && <span> · {e.note}</span>}
        </li>
      ))}
    </ol>
  )
}

// Unlocks a signed-off plan. The note says why, and goes in the log.
function ReopenPlan({ tripId, onReopened }: { tripId: string; onReopened: () => void }) {
  const ids = useId()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!open) {
    return (
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>
        Reopen plan
      </button>
    )
  }
  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await api.reopenPlan(tripId, note.trim())
      onReopened()
    } catch (e) {
      setError(`The plan could not be reopened: ${String(e)}`)
      setBusy(false)
    }
  }
  return (
    <form
      className="plan-reopen"
      onSubmit={(e) => {
        e.preventDefault()
        void confirm()
      }}
    >
      <Field label="Why reopen the plan?" htmlFor={`${ids}-note`}>
        <textarea id={`${ids}-note`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && (
        <p className="callout callout-error" role="alert">
          {error}
        </p>
      )}
      <div className="plan-reopen-actions">
        <button type="submit" className="btn btn-quiet" disabled={busy}>
          {busy ? 'Reopening…' : 'Reopen plan'}
        </button>
        <button type="button" className="link-btn" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}

// Buddy Check's first step, for now as raw JSON in a pop-up: it pushes the
// draft (the check reads the stored copy), runs the Plan check, and shows
// the answer as it came back. The pop-up opens at once on the working
// mark, held at least MIN_WORKING_MS so the effect reads even when the
// answer is back sooner. Only where PLAN_CHECK_ENABLED is on.
const MIN_WORKING_MS = 1800

const BUDDY_PHRASES = ['Your buddy is reading the plan', 'Checking the danger against today’s rating', 'Looking over the route and the sign-off']

type BuddyState = { working: true } | { working: false; result: PlanCheckResult | null; error: string | null }

function BuddyCheckButton({ tripId }: { tripId: string }) {
  const on = usePlanCheck()
  const [shown, setShown] = useState<BuddyState | null>(null)
  if (!on) return null
  const run = async () => {
    setShown({ working: true })
    const wait = new Promise((r) => setTimeout(r, MIN_WORKING_MS))
    let next: BuddyState
    try {
      await flushPlanDraft(tripId)
      next = { working: false, result: await api.postPlanCheck(tripId), error: null }
    } catch (e) {
      next = { working: false, result: null, error: e instanceof Error ? e.message : 'The check didn’t finish.' }
    }
    await wait
    setShown((s) => (s ? next : s))
  }
  return (
    <>
      <button type="button" className="btn btn-buddy" onClick={run} disabled={shown?.working}>
        <BuddyMark size={36} working={shown?.working} />
        Buddy Check
      </button>
      {shown && <BuddyCheckResult state={shown} onClose={() => setShown(null)} />}
    </>
  )
}

function BuddyCheckResult({ state, onClose }: { state: BuddyState; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [phrase, setPhrase] = useState(0)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  useEffect(() => {
    if (!state.working) return
    const id = window.setInterval(() => setPhrase((p) => (p + 1) % BUDDY_PHRASES.length), 1800)
    return () => window.clearInterval(id)
  }, [state.working])
  return (
    <dialog
      ref={ref}
      className="zone-warning buddy-check-result"
      aria-labelledby="buddy-check-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <h2 id="buddy-check-title">Buddy Check</h2>
      {state.working ? (
        <div className="buddy-working" role="status">
          <BuddyMark size={64} working />
          <span className="sr-only">Checking the plan.</span>
          <p className="runout-phrase" aria-hidden="true">
            <span key={phrase} className="runout-phrase-text">
              {[...BUDDY_PHRASES[phrase]].map((ch, i) =>
                ch === ' ' ? (
                  ' '
                ) : (
                  <span key={i} className="runout-letter" style={{ '--i': i } as CSSProperties}>
                    {ch}
                  </span>
                ),
              )}
              <span className="runout-ellipsis">…</span>
            </span>
          </p>
        </div>
      ) : state.error ? (
        <p role="alert">{state.error}</p>
      ) : (
        <pre className="buddy-check-json">{JSON.stringify(state.result, null, 2)}</pre>
      )}
      <div className="btn-row">
        <button type="button" className="btn btn-primary" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}

// The pop-up when the planned route leaves the saved zone: a native modal
// dialog, so focus stays in it and Escape closes it. A click on the
// backdrop closes it too.
function ZoneWarning({ zoneName, onClose }: { zoneName: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="zone-warning"
      aria-labelledby="zone-warning-title"
      aria-describedby="zone-warning-text"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <h2 id="zone-warning-title">The route leaves the zone</h2>
      <p id="zone-warning-text">
        Part of the planned route is outside the {zoneName} you chose. The ratings and the weather on this plan are for that zone
        only. Check the route, or change the zone.
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-primary" onClick={() => ref.current?.close()}>
          Got it
        </button>
      </div>
    </dialog>
  )
}
