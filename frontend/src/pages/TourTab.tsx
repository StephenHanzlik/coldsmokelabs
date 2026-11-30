import { FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import type { Observation, ObservationType, SnowProfileTest, SnowTestType } from '../api/types'
import {
  FIELD_NOTE_KINDS,
  FieldEntry,
  OBSERVATION_TYPES,
  SNOW_TEST_TYPES,
  buildFieldRecord,
  contextOf,
  defaultEntryTime,
  feetToMetres,
  formatTime,
  isSnowProfile,
  isoToLocalInput,
  localInputToIso,
  metresToFeetInput,
} from '../api/records'
import {
  draftSnowDepth,
  emptyProfileDraft,
  isBelowGround,
  layersFromSaved,
  loadProfileDraft,
  ProfileDraft,
  profileOf,
  saveProfileDraft,
  toSavedProfile,
} from '../api/snowProfile'
import { placeName } from '../api/states'
import { formatTripDay } from '../api/format'
import { ASPECT_NAMES } from '../api/planForm'
import LocationPicker, { PlaceValue, EntryMap } from '../components/LocationPicker'
import { CompassPicker } from '../components/AspectPicker'
import { Card, Field } from '../components/Form'
import Icon from '../components/Icon'
import { OverviewCard, OvList, OvNote, Progress } from '../components/Overview'
import { PhaseFoot } from '../components/PhaseFoot'
import SnowProfileEditor from '../components/SnowProfileEditor'
import FieldEntryRow from '../components/FieldEntryRow'
import type { TripMapLayers } from '../components/TripMap'
import { useTripRoutes } from '../api/useTripRoutes'
import { pinsOf } from '../map/useRecordPins'
import { PhaseFrame, PhaseProps } from './TripWorkspace'
import {
  AVALANCHE_AGES,
  AVALANCHE_INVOLVEMENT,
  AVALANCHE_SIZES,
  AVALANCHE_TRIGGERS,
  AVALANCHE_TYPES,
  OutlineStats,
  avalancheOf,
  cleanAvalanche,
  outlineStats,
  outlineSummary,
  roundRings,
} from '../api/avalanche'
import { Sampler, browserTiles } from '../map/terrainElevation'
import type { Rings } from '../map/useDrawOutline'

type EntryForm = 'observation' | 'test' | 'profile' | 'note'

const ENTRY_FORMS: { id: EntryForm; label: string }[] = [
  { id: 'observation', label: 'Observation' },
  { id: 'test', label: 'Snow test' },
  { id: 'profile', label: 'Snow profile' },
  { id: 'note', label: 'Field note' },
]

const emptyPlace = (): PlaceValue => ({ lat: null, lon: null })

// An avalanche observation's details as the form holds them: numbers as
// typed, empty strings for nothing picked.
interface AvalancheForm {
  type: string
  trigger: string
  size: string
  age: string
  aspect: string
  slope: string
  crown: string
  involvement: string
  outline: Rings | null
}

const emptyAvalanche = (): AvalancheForm => ({
  type: '', trigger: '', size: '', age: '', aspect: '', slope: '', crown: '', involvement: '', outline: null,
})

const avalancheTouched = (a: AvalancheForm) => Object.values(a).some((v) => v !== '' && v !== null)

type NoteKind = (typeof FIELD_NOTE_KINDS)[number]['value']

// The entry being edited in the form. Its kind fixes the form: an
// observation can't become a snow test.
interface Editing {
  id: string
  kind: EntryForm
}

// Everything the form holds, kept aside while an entry is edited so the new
// entry someone was writing comes back afterwards.
interface FormState {
  mode: EntryForm
  when: string
  obsType: ObservationType
  obsText: string
  obsPlace: PlaceValue
  avalanche: AvalancheForm
  testType: SnowTestType
  testResult: string
  testAspect: string
  testSlope: string
  testElevFt: string
  testNotes: string
  testPlace: PlaceValue
  noteKind: NoteKind
  noteText: string
  profile: ProfileDraft
}

// The JSON column's own extras, kept through an edit (fields this form
// doesn't show).
const jsonObject = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

const numberInput = (n: number | null) => (n == null ? '' : String(n))

export default function TourTab({ trip, sheet, header, onStatusChange, onGoTo }: PhaseProps) {
  const ids = useId()
  const [observations, setObservations] = useState<Observation[]>([])
  const [tests, setTests] = useState<SnowProfileTest[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The trip's routes, under the field record on the entry form's map. Either can
  // be missing: the map shows whatever there is, and the prompt above the
  // form asks for what's not in yet.
  const routes = useTripRoutes(trip.id)
  const { planned, recorded } = routes

  const [mode, setMode] = useState<EntryForm>('observation')
  const [when, setWhen] = useState(() => defaultEntryTime(trip.start_date))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // What the last save did: "Observation added to the record", "OBS-02 updated".
  const [notice, setNotice] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const stash = useRef<FormState | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  // The entry whose Delete was clicked, asking to confirm.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const [obsType, setObsType] = useState<ObservationType>('avalanche')
  const [obsText, setObsText] = useState('')
  const [obsPlace, setObsPlace] = useState<PlaceValue>(emptyPlace)
  const [avalanche, setAvalanche] = useState<AvalancheForm>(emptyAvalanche)
  const setAvy = (patch: Partial<AvalancheForm>) => setAvalanche((a) => ({ ...a, ...patch }))
  // Read from the outline's edge on the terrain tiles: the start zone, the
  // toe, and how far apart they are. Null while reading, or when a tile fails.
  const [outlineRead, setOutlineRead] = useState<OutlineStats | null>(null)
  useEffect(() => {
    setOutlineRead(null)
    const rings = avalanche.outline
    if (!rings) return
    let alive = true
    const sampler = new Sampler(browserTiles)
    outlineStats(rings, (lon, lat) => sampler.elevation(lon, lat).catch(() => null)).then((st) => alive && setOutlineRead(st))
    return () => {
      alive = false
    }
  }, [avalanche.outline])

  const [testType, setTestType] = useState<SnowTestType>('extended_column_test')
  const [testResult, setTestResult] = useState('')
  const [testAspect, setTestAspect] = useState('')
  const [testSlope, setTestSlope] = useState('')
  const [testElevFt, setTestElevFt] = useState('')
  const [testNotes, setTestNotes] = useState('')
  const [testPlace, setTestPlace] = useState<PlaceValue>(emptyPlace)

  const [noteKind, setNoteKind] = useState<NoteKind>('plan_change')
  const [noteText, setNoteText] = useState('')

  // The profile in progress is kept in this browser, so leaving the tab
  // doesn't lose a half-drawn pit. A profile being edited isn't: it's already
  // in the record, and the new one waits in the stash.
  const [profile, setProfile] = useState<ProfileDraft>(() => loadProfileDraft(trip.id))
  useEffect(() => {
    if (!editing) saveProfileDraft(trip.id, profile)
  }, [trip.id, profile, editing])

  // Finishing the write-up moves the trip on to Reflect, which opens the
  // Reflect tab. It's the only way there, so it's offered even with nothing
  // recorded.
  const [advancing, setAdvancing] = useState(false)
  const [advanceError, setAdvanceError] = useState<string | null>(null)
  async function goToReflect() {
    setAdvanceError(null)
    if (trip.status === 'plan' || trip.status === 'tour') {
      setAdvancing(true)
      try {
        await onStatusChange('reflect')
      } catch (e) {
        setAdvanceError(`Couldn’t move the trip to Reflect: ${e instanceof Error ? e.message : String(e)}`)
        return
      } finally {
        setAdvancing(false)
      }
    }
    onGoTo('reflect')
  }

  function reload() {
    setLoadError(null)
    return Promise.all([api.listObservations(trip.id), api.listSnowTests(trip.id)])
      .then(([o, t]) => {
        setObservations(o ?? [])
        setTests(t ?? [])
      })
      .catch((e) => setLoadError(String(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    reload()
  }, [trip.id])

  const record = useMemo(() => buildFieldRecord(observations, tests), [observations, tests])
  const pins = useMemo(() => pinsOf(record), [record])
  // The entry being edited comes off the form's map: its point is the one
  // being picked.
  // Its code from the record as it is now: deleting an earlier entry
  // renumbers the ones after it.
  const editCode = editing ? (record.find((e) => e.id === editing.id)?.code ?? '') : ''
  const formPins = useMemo(() => (editing ? pins.filter((p) => p.id !== editing.id) : pins), [pins, editing])
  const layers: TripMapLayers = useMemo(
    () => ({ planned: planned?.geojson ?? null, recorded: recorded?.geojson ?? null, pins: formPins }),
    [planned, recorded, formPins],
  )
  // The entry form's map: the trip map, with the prompt for routes not in yet.
  const entryMap: EntryMap = { layers, routes }

  const filled: Record<EntryForm, boolean> = {
    observation: obsText.trim().length > 0 || (obsType === 'avalanche' && avalancheTouched(avalanche)),
    test: testResult.trim().length > 0 || testNotes.trim().length > 0,
    profile: profile.layers.length > 0 && !isBelowGround(profile),
    note: noteText.trim().length > 0,
  }
  const canSubmit = !saving && filled[mode]

  const snapshot = (): FormState => ({
    mode, when, obsType, obsText, obsPlace, avalanche, testType, testResult, testAspect, testSlope, testElevFt, testNotes, testPlace, noteKind, noteText, profile,
  })

  function restore(s: FormState) {
    setMode(s.mode)
    setWhen(s.when)
    setObsType(s.obsType)
    setObsText(s.obsText)
    setObsPlace(s.obsPlace)
    setAvalanche(s.avalanche)
    setTestType(s.testType)
    setTestResult(s.testResult)
    setTestAspect(s.testAspect)
    setTestSlope(s.testSlope)
    setTestElevFt(s.testElevFt)
    setTestNotes(s.testNotes)
    setTestPlace(s.testPlace)
    setNoteKind(s.noteKind)
    setNoteText(s.noteText)
    setProfile(s.profile)
  }

  // Loads an entry into the form above the record. Whatever was being
  // written there is set aside and comes back when the edit is saved or
  // cancelled.
  function startEdit(e: FieldEntry) {
    const o = observations.find((x) => x.id === e.id)
    const t = tests.find((x) => x.id === e.id)
    if (!o && !t) return
    if (!editing) stash.current = snapshot()
    setConfirmDelete(null)
    setNotice(null)
    setSaveError(null)
    setWhen(isoToLocalInput(e.at))
    if (o && e.kind === 'note') {
      const kind = FIELD_NOTE_KINDS.find((k) => k.value === contextOf(o.data).kind)
      setNoteKind(kind?.value ?? 'plan_change')
      setNoteText(o.notes ?? '')
    } else if (o) {
      setObsType(o.observation_type)
      setObsText(o.notes ?? '')
      setObsPlace({ lat: o.latitude, lon: o.longitude })
      const a = avalancheOf(o.data) ?? {}
      setAvalanche({
        type: a.type ?? '',
        trigger: a.trigger ?? '',
        size: a.size ?? '',
        age: a.age ?? '',
        aspect: a.aspect ?? '',
        slope: numberInput(a.slope_angle_deg ?? null),
        crown: numberInput(a.crown_depth_cm ?? null),
        involvement: a.involvement ?? '',
        outline: a.outline?.length ? a.outline : null,
      })
    } else if (t && e.kind === 'profile') {
      const saved = profileOf(t.results)
      setProfile({
        aspect: t.aspect ?? '',
        slope: numberInput(t.slope_angle_deg),
        elevFt: metresToFeetInput(t.elevation_m),
        snowDepth: numberInput(saved?.snow_depth_cm ?? null),
        layers: saved ? layersFromSaved(saved.layers) : [],
        notes: t.notes ?? '',
        place: { lat: t.latitude, lon: t.longitude },
        tests: [],
      })
    } else if (t) {
      setTestType(t.test_type)
      setTestResult(contextOf(t.results).result ?? '')
      setTestAspect(t.aspect ?? '')
      setTestSlope(numberInput(t.slope_angle_deg))
      setTestElevFt(metresToFeetInput(t.elevation_m))
      setTestNotes(t.notes ?? '')
      setTestPlace({ lat: t.latitude, lon: t.longitude })
    }
    setMode(e.kind)
    setEditing({ id: e.id, kind: e.kind })
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function endEdit() {
    if (stash.current) restore(stash.current)
    stash.current = null
    setEditing(null)
  }

  function cancelEdit() {
    endEdit()
    setSaveError(null)
    setNotice(null)
  }

  async function deleteEntry(e: FieldEntry) {
    if (e.kind === 'observation' || e.kind === 'note') await api.deleteObservation(trip.id, e.id)
    else await api.deleteSnowTest(trip.id, e.id)
    setConfirmDelete(null)
    await reload()
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSaving(true)
    setSaveError(null)
    const at = localInputToIso(when)
    // An edit keeps whatever else the entry's JSON column holds.
    const was = editing ? (observations.find((x) => x.id === editing.id)?.data ?? tests.find((x) => x.id === editing.id)?.results) : null
    const extras = jsonObject(was)
    let addedTests = 0
    const save = (kind: 'observation' | 'test', body: Record<string, unknown>) =>
      kind === 'observation'
        ? editing
          ? api.updateObservation(trip.id, editing.id, body)
          : api.createObservation(trip.id, body)
        : editing
          ? api.updateSnowTest(trip.id, editing.id, body)
          : api.createSnowTest(trip.id, body)
    try {
      if (mode === 'observation') {
        // An avalanche keeps its details; another type drops any it had.
        const { avalanche: _was, ...rest } = extras
        const details =
          obsType === 'avalanche'
            ? cleanAvalanche({
                type: avalanche.type,
                trigger: avalanche.trigger,
                size: avalanche.size,
                age: avalanche.age,
                aspect: avalanche.aspect,
                slope_angle_deg: avalanche.slope ? Number(avalanche.slope) : undefined,
                crown_depth_cm: avalanche.crown ? Number(avalanche.crown) : undefined,
                involvement: avalanche.involvement,
                outline: avalanche.outline ? roundRings(avalanche.outline) : undefined,
                top_m: outlineRead?.top_m,
                toe_m: outlineRead?.toe_m,
                length_m: outlineRead?.length_m,
              })
            : undefined
        // An outline with no point puts the pin at its start zone (or its
        // first corner, the crown, when the tiles can't say).
        const ring = details?.outline?.[0]
        const pin: [number, number] | null = obsPlace.lat != null && obsPlace.lon != null
          ? [obsPlace.lon, obsPlace.lat]
          : ring
            ? (outlineRead?.top_at ?? ring[0])
            : null
        await save('observation', {
          observation_type: obsType,
          observed_at: at,
          notes: obsText.trim(),
          latitude: pin?.[1],
          longitude: pin?.[0],
          data: details ? { ...rest, avalanche: details } : editing ? rest : undefined,
        })
        setObsText('')
        setObsPlace(emptyPlace())
        setAvalanche(emptyAvalanche())
      } else if (mode === 'test') {
        await save('test', {
          test_type: testType,
          recorded_at: at,
          aspect: testAspect || undefined,
          slope_angle_deg: testSlope ? Number(testSlope) : undefined,
          elevation_m: testElevFt ? feetToMetres(testElevFt) : undefined,
          notes: testNotes.trim() || undefined,
          latitude: testPlace.lat ?? undefined,
          longitude: testPlace.lon ?? undefined,
          results: { ...extras, result: testResult.trim() || undefined },
        })
        setTestResult('')
        setTestAspect('')
        setTestSlope('')
        setTestElevFt('')
        setTestNotes('')
        setTestPlace(emptyPlace())
      } else if (mode === 'profile') {
        const where = {
          recorded_at: at,
          aspect: profile.aspect || undefined,
          slope_angle_deg: profile.slope ? Number(profile.slope) : undefined,
          elevation_m: profile.elevFt ? feetToMetres(profile.elevFt) : undefined,
          latitude: profile.place.lat ?? undefined,
          longitude: profile.place.lon ?? undefined,
        }
        await save('test', {
          ...where,
          test_type: 'pit_profile',
          notes: profile.notes.trim() || undefined,
          results: { ...extras, profile: toSavedProfile(profile.layers, draftSnowDepth(profile)) },
        })
        // Tests imported with the pit go in as their own snow tests, at the
        // pit's place and time.
        for (const t of profile.tests)
          await api.createSnowTest(trip.id, { ...where, test_type: t.test_type, notes: t.notes || undefined, results: { result: t.result } })
        addedTests = profile.tests.length
        setProfile(emptyProfileDraft())
      } else {
        await save('observation', {
          observation_type: 'general',
          observed_at: at,
          notes: noteText.trim(),
          data: { ...extras, kind: noteKind },
        })
        setNoteText('')
      }
      await reload()
      if (editing) {
        // Not its code, which a new time can change.
        setNotice(`${ENTRY_FORMS.find((f) => f.id === mode)!.label} updated`)
        endEdit()
      } else {
        const also = addedTests ? ` with ${addedTests === 1 ? 'its snow test' : `its ${addedTests} snow tests`}` : ''
        setNotice(`${ENTRY_FORMS.find((f) => f.id === mode)!.label}${also} added to the record`)
      }
    } catch (err) {
      setSaveError(editing ? `Couldn’t save ${editCode}: ${String(err)}` : `Couldn’t add this entry: ${String(err)}`)
    } finally {
      setSaving(false)
    }
  }

  const byType = (t: ObservationType) => observations.filter((o) => o.observation_type === t && !(o.data as { kind?: string } | null)?.kind).length
  const notesOf = (kind: string) => observations.filter((o) => (o.data as { kind?: string } | null)?.kind === kind).length
  const testInfo = SNOW_TEST_TYPES.find((t) => t.value === testType)
  const profileCount = tests.filter(isSnowProfile).length
  // Tour's steps, as Plan's sections and Reflect's cards are theirs: entries
  // written up, each placed on the map, the GPS track in, and moving on.
  const movedOn = trip.status === 'reflect' || trip.status === 'submitted'
  const steps = [record.length > 0, record.length > 0 && pins.length === record.length, !!recorded, movedOn]

  const aside = (
    <OverviewCard
      label="Tour overview"
      title={trip.title}
      meta={<><span className="mono">Sheet {sheet}</span> · {placeName(trip.state, trip.state_other) ?? 'No state'} · {trip.start_date ? formatTripDay(trip.start_date, trip.start_time) : 'No date'}</>}
    >
      <Progress
        steps={steps.map((s, i) => (s ? 'done' : i === steps.findIndex((x) => !x) ? 'current' : 'ahead'))}
        label="Tour"
        value={movedOn ? 'Moved to Reflect' : record.length ? `${record.length} ${record.length === 1 ? 'entry' : 'entries'}` : 'Not started'}
      />
      <OvList
        rows={[
          {
            label: 'Field record',
            value: record.length ? `${record.length} ${record.length === 1 ? 'entry' : 'entries'}` : 'Nothing yet',
            empty: record.length === 0,
          },
          {
            label: 'On the map',
            value: record.length ? `${pins.length} of ${record.length}` : '—',
            empty: pins.length === 0,
          },
          {
            label: 'Time span',
            value: record.length > 1 ? `${formatTime(record[0].at)}–${formatTime(record[record.length - 1].at)}` : '—',
            empty: record.length < 2,
          },
        ]}
      />
      <h3 className="ov-subhead">Worth recording</h3>
      <OvList
        rows={[
          { label: 'Avalanches observed', value: byType('avalanche'), empty: byType('avalanche') === 0 },
          { label: 'Red flags', value: byType('red_flag'), empty: byType('red_flag') === 0 },
          { label: 'Snow tests', value: tests.length - profileCount, empty: tests.length - profileCount === 0 },
          { label: 'Snow profiles', value: profileCount, empty: profileCount === 0 },
          { label: 'Field weather', value: byType('weather'), empty: byType('weather') === 0 },
          { label: 'Plan changes', value: notesOf('plan_change'), empty: notesOf('plan_change') === 0 },
          { label: 'Tactics to reduce risk', value: notesOf('tactic'), empty: notesOf('tactic') === 0 },
        ]}
      />
      <OvNote>Counts from the field record. Write up what your field book captured.</OvNote>
    </OverviewCard>
  )

  return (
    <PhaseFrame header={header} aside={aside}>
      <div className="stack">
        <div ref={formRef} className="entry-form-anchor">
        <Card
          title={editing ? `Edit ${editCode}` : 'Add to the field record'}
          aside={editing ? <span className="count">Editing</span> : undefined}
          className={editing ? 'card-form is-editing' : 'card-form'}
        >
          <form onSubmit={handleSubmit} className="card-body" onKeyDown={(e) => editing && e.key === 'Escape' && !saving && cancelEdit()}>
            <div className="form-top">
              <div className="segmented segmented-sm" role="tablist" aria-label="Entry type">
                {ENTRY_FORMS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === f.id}
                    // An entry being edited keeps its kind.
                    disabled={!!editing && f.id !== mode}
                    onClick={() => {
                      setMode(f.id)
                      setNotice(null)
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <Field label="When" htmlFor={`${ids}-when`} className="field-when">
                <input id={`${ids}-when`} className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              </Field>
            </div>

            {mode === 'observation' && (
              <>
                <fieldset className="field">
                  <legend className="field-label">Type</legend>
                  <div className="chip-row">
                    {OBSERVATION_TYPES.map((t) => (
                      <label key={t.value} className="chip-radio">
                        <input type="radio" name={`${ids}-otype`} checked={obsType === t.value} onChange={() => setObsType(t.value)} />
                        <span>{t.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="What you saw" help="— the first line becomes the headline" htmlFor={`${ids}-otext`}>
                  <textarea
                    id={`${ids}-otext`}
                    className="input"
                    rows={3}
                    placeholder={'Shooting cracks on a wind-loaded rollover\nAbout 2 m long, under skis, no collapse.'}
                    value={obsText}
                    onChange={(e) => setObsText(e.target.value)}
                  />
                </Field>
                {obsType === 'avalanche' && (
                  <AvalancheFields ids={ids} value={avalanche} onChange={setAvy} />
                )}
                <LocationPicker
                  value={obsPlace}
                  onChange={setObsPlace}
                  map={entryMap}
                  outline={
                    obsType === 'avalanche'
                      ? {
                          value: avalanche.outline,
                          onChange: (outline) => setAvy({ outline }),
                          summary: avalanche.outline ? (outlineRead ? outlineSummary(outlineRead) : 'Reading the terrain…') : undefined,
                        }
                      : undefined
                  }
                />
              </>
            )}

            {mode === 'test' && (
              <>
                <div className="grid-2">
                  <Field label="Test" htmlFor={`${ids}-ttype`}>
                    <select id={`${ids}-ttype`} className="input" value={testType} onChange={(e) => setTestType(e.target.value as SnowTestType)}>
                      {SNOW_TEST_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Result" help={testInfo?.help ? `— ${testInfo.help}` : undefined} htmlFor={`${ids}-tres`}>
                    <input id={`${ids}-tres`} className="input" value={testResult} onChange={(e) => setTestResult(e.target.value)} />
                  </Field>
                </div>
                <div className="test-where">
                  <div className="field">
                    <span className="field-label">Aspect{testAspect && <span className="field-help"> — {ASPECT_NAMES[testAspect]}</span>}</span>
                    <CompassPicker selected={testAspect ? [testAspect] : []} onToggle={(a) => setTestAspect(testAspect === a ? '' : a)} label="Aspect" />
                  </div>
                  <div className="test-nums">
                    <Field label="Slope angle" htmlFor={`${ids}-tslope`}>
                      <div className="input-unit">
                        <input id={`${ids}-tslope`} className="input" type="number" min={0} max={90} inputMode="numeric" value={testSlope} onChange={(e) => setTestSlope(e.target.value)} />
                        <span>°</span>
                      </div>
                    </Field>
                    <Field label="Elevation" htmlFor={`${ids}-telev`}>
                      <div className="input-unit">
                        <input id={`${ids}-telev`} className="input" type="number" min={0} inputMode="numeric" value={testElevFt} onChange={(e) => setTestElevFt(e.target.value)} />
                        <span>ft</span>
                      </div>
                    </Field>
                  </div>
                </div>
                <Field label="Notes" help="— layer, depth, fracture character" htmlFor={`${ids}-tnotes`}>
                  <textarea id={`${ids}-tnotes`} className="input" rows={2} value={testNotes} onChange={(e) => setTestNotes(e.target.value)} />
                </Field>
                <LocationPicker value={testPlace} onChange={setTestPlace} map={entryMap} />
              </>
            )}

            {mode === 'profile' && (
              <SnowProfileEditor key={editing?.id ?? trip.id} draft={profile} onChange={setProfile} map={entryMap} onImportTime={setWhen} when={when} />
            )}

            {mode === 'note' && (
              <>
                <fieldset className="field">
                  <legend className="field-label">Kind</legend>
                  <div className="chip-row">
                    {FIELD_NOTE_KINDS.map((k) => (
                      <label key={k.value} className="chip-radio">
                        <input type="radio" name={`${ids}-nkind`} checked={noteKind === k.value} onChange={() => setNoteKind(k.value)} />
                        <span>{k.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="Note" help="— the first line becomes the headline" htmlFor={`${ids}-ntext`}>
                  <textarea
                    id={`${ids}-ntext`}
                    className="input"
                    rows={3}
                    placeholder={'Turned around at the first bench\nGroup consensus after the test result.'}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                  />
                </Field>
              </>
            )}

            <div className="form-foot">
              {saveError ? (
                <span className="saved saved-error">{saveError}</span>
              ) : notice ? (
                <span className="saved saved-ok">
                  <Icon name="check" size={14} />
                  {notice}
                </span>
              ) : (
                <span className="saved">
                  {mode === 'profile' && profile.layers.length === 0
                    ? `Add a layer to ${editing ? 'save' : 'add'} this profile`
                    : mode === 'profile' && isBelowGround(profile)
                      ? `The layers run below the ground. Fix that to ${editing ? 'save' : 'add'} the profile.`
                      : editing
                        ? 'Saving replaces the entry in the record'
                        : mode === 'profile'
                          ? 'Draft kept in this browser until you add it'
                          : 'Saved to this trip’s record'}
                </span>
              )}
              <div className="btn-row">
                {editing && (
                  <button type="button" className="btn btn-quiet" onClick={cancelEdit} disabled={saving}>
                    Cancel
                  </button>
                )}
                <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
                  {editing ? (saving ? 'Saving…' : 'Save changes') : saving ? 'Adding…' : 'Add to record'}
                </button>
              </div>
            </div>
          </form>
        </Card>
        </div>

        <Card
          title="Field record"
          aside={<span className="count">{loading ? 'Loading' : `${record.length} ${record.length === 1 ? 'entry' : 'entries'}`}</span>}
        >
          {loadError && <p className="callout callout-error card-pad">Couldn’t load the field record. {loadError}</p>}
          {loading && (
            <div className="skeleton-list card-pad" aria-label="Loading field record">
              <span />
              <span />
            </div>
          )}
          {!loading && !loadError && record.length === 0 && (
            <div className="empty card-pad">
              <p className="empty-title">Nothing recorded yet</p>
              <p>Start with what your field book captured: avalanches you saw, signs of instability, snow tests and profiles, field weather, and any change of plan.</p>
            </div>
          )}
          {record.length > 0 && (
            <ol className="entries">
              {record.map((e) => (
                <FieldEntryRow
                  key={e.id}
                  e={e}
                  className={editing?.id === e.id ? 'is-editing' : undefined}
                  actions={
                    editing?.id === e.id ? (
                      <span className="entry-editing">Editing above</span>
                    ) : (
                      <>
                        <button type="button" className="link-btn link-btn-sm" aria-label={`Edit ${e.code}`} onClick={() => startEdit(e)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="link-btn link-btn-sm is-danger"
                          aria-label={`Delete ${e.code}`}
                          aria-expanded={confirmDelete === e.id}
                          onClick={() => setConfirmDelete(e.id)}
                        >
                          Delete
                        </button>
                      </>
                    )
                  }
                >
                  {confirmDelete === e.id && (
                    <DeleteEntryConfirm entry={e} onDelete={() => deleteEntry(e)} onCancel={() => setConfirmDelete(null)} />
                  )}
                </FieldEntryRow>
              ))}
            </ol>
          )}
        </Card>

        {!loading && !loadError && (
          <PhaseFoot
            done={movedOn}
            title={movedOn ? 'Moved to Reflect' : 'Next: Reflect'}
            error={advanceError}
            actions={
              <button type="button" className={`btn ${movedOn ? 'btn-primary' : 'btn-accent'}`} onClick={goToReflect} disabled={advancing}>
                {advancing ? 'Moving to Reflect…' : 'Go to Reflect'}
                <Icon name="arrow-right" size={14} />
              </button>
            }
          >
            {movedOn
              ? 'You can keep adding to the field record. Reflect links its decisions to these entries.'
              : `${record.length > 0 ? 'Finished writing up the day?' : 'Nothing to record? You can still move on.'} Reflect is next: a summary of the day, your decision points, and the lessons learned.`}
          </PhaseFoot>
        )}
      </div>
    </PhaseFrame>
  )
}

// Asked in the row rather than a browser dialog, like deleting a trip. Keep
// takes focus, so a stray Enter keeps the entry, and Escape backs out. The
// codes after it move up (OBS-03 becomes OBS-02), since they count the record.
function DeleteEntryConfirm({ entry, onDelete, onCancel }: { entry: FieldEntry; onDelete: () => Promise<void>; onCancel: () => void }) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const keepRef = useRef<HTMLButtonElement>(null)

  useEffect(() => keepRef.current?.focus(), [])

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      await onDelete()
    } catch (err) {
      setError(`Couldn’t delete ${entry.code}: ${String(err)}`)
      setDeleting(false)
    }
  }

  return (
    <div
      className="trip-delete entry-delete"
      role="alertdialog"
      aria-label={`Delete ${entry.code}`}
      onKeyDown={(e) => e.key === 'Escape' && !deleting && onCancel()}
    >
      <p>
        <strong>Delete {entry.code}?</strong> It comes off the record and the trip map, and out of any decision in Reflect
        that points to it. This can’t be undone.
      </p>
      {error && <p className="trip-delete-error">{error}</p>}
      <div className="btn-row">
        <button ref={keepRef} type="button" className="btn btn-quiet btn-sm" onClick={onCancel} disabled={deleting}>
          Keep entry
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete entry'}
        </button>
      </div>
    </div>
  )
}

// One optional pick from a list: the blank option leaves it unrecorded.
function SelectField({
  id,
  label,
  options,
  value,
  onChange,
}: {
  id: string
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not recorded</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

const AVALANCHE_ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const AVALANCHE_CAUGHT = AVALANCHE_INVOLVEMENT.filter((o) => o.value !== 'none')

// What's worth writing down about an avalanche, beyond what was seen. Most
// slides seen on a tour get a type, a size, and a trigger, often from across
// the valley, so those lead; when it ran, its aspect, slope, and crown fold
// under More details, open when the entry has any of them. Whether anyone was
// caught is one box, ticked to say how far. All optional; the outline is
// drawn on the map below.
function AvalancheFields({ ids, value, onChange }: { ids: string; value: AvalancheForm; onChange: (patch: Partial<AvalancheForm>) => void }) {
  const asOptions = (xs: readonly string[]) => xs.map((x) => ({ value: x, label: x }))
  const caught = value.involvement !== '' && value.involvement !== 'none'
  const hasMore = !!(value.age || value.aspect || value.slope || value.crown)
  return (
    <fieldset className="avalanche-details">
      <legend className="field-label">The avalanche <span className="field-help">— all optional</span></legend>
      <div className="avalanche-lead">
        <SelectField id={`${ids}-atype`} label="Type" options={asOptions(AVALANCHE_TYPES)} value={value.type} onChange={(type) => onChange({ type })} />
        <SelectField id={`${ids}-asize`} label="Size" options={asOptions(AVALANCHE_SIZES)} value={value.size} onChange={(size) => onChange({ size })} />
        <SelectField id={`${ids}-atrig`} label="Trigger" options={AVALANCHE_TRIGGERS} value={value.trigger} onChange={(trigger) => onChange({ trigger })} />
      </div>
      <div className="avalanche-caught">
        <label className="check">
          <input
            type="checkbox"
            checked={caught}
            onChange={(e) => onChange({ involvement: e.target.checked ? 'caught' : '' })}
          />
          <span>Someone was caught</span>
        </label>
        {caught && (
          <SelectField
            id={`${ids}-apeople`}
            label="How far"
            options={AVALANCHE_CAUGHT}
            value={value.involvement}
            onChange={(involvement) => onChange({ involvement: involvement || 'caught' })}
          />
        )}
      </div>
      <details className="avalanche-more" open={hasMore || undefined}>
        <summary>
          More details <span className="field-help">— when it ran, aspect, slope, and crown</span>
        </summary>
        <div className="avalanche-more-grid">
          <SelectField id={`${ids}-aage`} label="When it ran" options={AVALANCHE_AGES} value={value.age} onChange={(age) => onChange({ age })} />
          <SelectField
            id={`${ids}-aaspect`}
            label="Aspect"
            options={AVALANCHE_ASPECTS.map((a) => ({ value: a, label: `${a} · ${ASPECT_NAMES[a]}` }))}
            value={value.aspect}
            onChange={(aspect) => onChange({ aspect })}
          />
          <Field label="Slope angle" htmlFor={`${ids}-aslope`}>
            <div className="input-unit">
              <input id={`${ids}-aslope`} className="input" type="number" min={0} max={90} inputMode="numeric" value={value.slope} onChange={(e) => onChange({ slope: e.target.value })} />
              <span>°</span>
            </div>
          </Field>
          <Field label="Crown depth" htmlFor={`${ids}-acrown`}>
            <div className="input-unit">
              <input id={`${ids}-acrown`} className="input" type="number" min={0} inputMode="numeric" value={value.crown} onChange={(e) => onChange({ crown: e.target.value })} />
              <span>cm</span>
            </div>
          </Field>
        </div>
      </details>
    </fieldset>
  )
}
