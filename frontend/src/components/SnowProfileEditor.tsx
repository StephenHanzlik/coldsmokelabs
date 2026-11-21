import { ChangeEvent, KeyboardEvent, useId, useRef, useState } from 'react'
import {
  GRAIN_CLASSES,
  HARDNESS_STEPS,
  Hardness,
  MAX_DEPTH,
  MIN_THICKNESS,
  ProfileDraft,
  ProfileLayer,
  SnowProfileData,
  WETNESS,
  appendLayer,
  draftSnowDepth,
  hardnessName,
  grainClassOf,
  grainName,
  layerTop,
  moveBoundary,
  patchLayer,
  profileBottom,
  profileExtent,
  removeLayer,
  wetnessName,
} from '../api/snowProfile'
import { ASPECT_NAMES } from '../api/planForm'
import { SNOW_TEST_TYPES } from '../api/records'
import { NotAPitError, PitImport, SNOWPILOT_ACCEPT, readSnowPilot } from '../api/snowpilotImport'
import { CompassPicker } from './AspectPicker'
import { Field } from './Form'
import Icon from './Icon'
import LocationPicker, { EntryMap } from './LocationPicker'
import SnowProfilePlot, { PlotLayer } from './SnowProfilePlot'

// Heights above the ground are shown to one decimal place.
const round1 = (x: number) => Math.round(x * 10) / 10

// A depth field that follows the plot while it isn't being typed in, and
// applies what is typed as soon as it is a depth the layer can take. A depth
// it can't take is held, marked, and the range it can take is named.
function DepthInput({
  id,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  id: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onCommit: (depth: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const typed = text === null ? value : parseFloat(text)
  const invalid = text !== null && text.trim() !== '' && !(Number.isFinite(typed) && typed >= min && typed <= max)
  return (
    <>
      <div className="input-unit">
        <input
          id={id}
          className="input"
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={1}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-range` : undefined}
          value={text ?? String(value)}
          onChange={(e) => {
            setText(e.target.value)
            const n = parseFloat(e.target.value)
            if (Number.isFinite(n) && n >= min && n <= max) onCommit(n)
          }}
          onBlur={() => setText(null)}
        />
        <span>cm</span>
      </div>
      {invalid && (
        <p className="sp-range" id={`${id}-range`}>
          Enter {min} to {max} cm
        </p>
      )}
    </>
  )
}

const toPlot = (layers: ProfileLayer[]): PlotLayer[] =>
  layers.map((l, i) => ({
    id: l.id,
    top: layerTop(layers, i),
    bottom: l.bottom,
    hardness: l.hardness,
    grain_form: l.grain_form || undefined,
    grain_size: l.grain_size_mm.trim() || undefined,
    concern: l.concern,
  }))

// The Snow profile form: where the pit was dug, then the layers, drawn on the
// plot or typed beside it.
// Import from SnowPilot: a pit exported as CAAML or SnowPilot XML fills the
// form, to check before it goes in the record. Undo puts back what was there.
function SnowPilotImport({
  draft,
  when,
  onImport,
  onUndo,
}: {
  draft: ProfileDraft
  when?: string
  onImport: (pit: PitImport) => void
  onUndo: (draft: ProfileDraft, when: string | undefined) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [done, setDone] = useState<{ pit: PitImport; before: ProfileDraft; when?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    try {
      const pit = readSnowPilot(await file.text())
      setDone({ pit, before: draft, when })
      onImport(pit)
    } catch (err) {
      setDone(null)
      setError(err instanceof NotAPitError ? err.message : `Couldn’t read ${file.name}.`)
    }
  }

  const { pit } = done ?? {}
  const counts = pit && [
    `${pit.draft.layers.length} ${pit.draft.layers.length === 1 ? 'layer' : 'layers'}`,
    pit.draft.tests.length ? `${pit.draft.tests.length} ${pit.draft.tests.length === 1 ? 'snow test' : 'snow tests'}` : '',
  ].filter(Boolean)
  return (
    <div className="sp-import">
      <div className="sp-import-row">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => input.current?.click()}>
          Import from SnowPilot
        </button>
        <span className="sp-import-help">A CAAML or SnowPilot XML file, from the pit’s download menu on snowpilot.org.</span>
        <input ref={input} type="file" accept={SNOWPILOT_ACCEPT} onChange={onFile} hidden aria-label="Import a pit from SnowPilot (CAAML or SnowPilot XML)" />
      </div>
      {error && <p className="sp-warn">{error}</p>}
      {pit && counts && (
        <div className="sp-import-done" role="status">
          <p>
            Imported {pit.name ? `“${pit.name}”` : 'the pit'} from {pit.format}: {counts.join(' and ')}. Check it, then add it to the record.{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                onUndo(done!.before, done!.when)
                setDone(null)
              }}
            >
              Undo
            </button>
          </p>
          {pit.changes.map((c) => (
            <p key={c} className="sp-import-change">
              {c}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

// The snow tests that came with an imported pit, until the profile is added.
function ImportedTests({ tests, onRemove }: { tests: ProfileDraft['tests']; onRemove: (i: number) => void }) {
  if (tests.length === 0) return null
  return (
    <div className="field sp-tests">
      <span className="field-label">
        Snow tests from this pit<span className="field-help"> — each goes in the record as its own snow test, at the pit’s place and time</span>
      </span>
      <ul className="sp-test-list">
        {tests.map((t, i) => (
          <li key={i}>
            <span className="sp-test-kind">{SNOW_TEST_TYPES.find((x) => x.value === t.test_type)?.label}</span>
            <span className="mono">{t.result}</span>
            {t.notes && <span className="sp-test-notes">{t.notes}</span>}
            <button type="button" className="link-btn" onClick={() => onRemove(i)} aria-label={`Remove ${t.result}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function SnowProfileEditor({
  draft,
  onChange,
  map,
  when,
  onImportTime,
}: {
  draft: ProfileDraft
  onChange: (next: ProfileDraft) => void
  // The trip map to pick the pit's point on.
  map: EntryMap
  // The entry's time, which an imported pit sets to when it was dug.
  when?: string
  onImportTime?: (when: string) => void
}) {
  const ids = useId()
  const { layers } = draft
  const [selectedId, setSelectedId] = useState<string | null>(layers[0]?.id ?? null)
  const snowDepth = draftSnowDepth(draft)
  const index = layers.findIndex((l) => l.id === selectedId)
  const layer = index >= 0 ? layers[index] : null
  const bottom = profileBottom(layers)
  const tooDeep = snowDepth !== null && bottom > snowDepth
  // Once the layers meet the ground there is nothing left to add below them.
  const atGround = snowDepth !== null && bottom >= snowDepth
  // The plot shows height above the ground: the snow depth if entered, else the deepest layer's bottom.
  const ground = snowDepth ?? bottom
  const concernAt = layers.findIndex((l) => l.concern)
  const concern =
    concernAt < 0 ? null : `${round1(ground - layers[concernAt].bottom)}–${round1(ground - layerTop(layers, concernAt))} cm above the ground`
  // Clear layers can be taken back until the next layer is added.
  const [cleared, setCleared] = useState<ProfileLayer[] | null>(null)

  const set = (patch: Partial<ProfileDraft>) => onChange({ ...draft, ...patch })
  const setLayers = (next: ProfileLayer[]) => {
    if (next !== layers) set({ layers: next })
  }
  const patch = (p: Partial<ProfileLayer>) => layer && setLayers(patchLayer(layers, layer.id, p))

  function add(at?: { bottom: number; hardness: Hardness }) {
    const next = appendLayer(layers, snowDepth, at)
    setLayers(next)
    setSelectedId(next[next.length - 1].id)
    setCleared(null)
  }

  function remove() {
    if (!layer) return
    const next = removeLayer(layers, layer.id)
    setLayers(next)
    setSelectedId((next[index] ?? next[index - 1])?.id ?? null)
  }

  // Enter in a field would submit the whole form; a half-entered profile
  // shouldn't land in the record that way.
  function holdEnter(e: KeyboardEvent) {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
  }

  const grainClass = layer?.grain_form ? grainClassOf(layer.grain_form) : undefined

  return (
    <div onKeyDown={holdEnter}>
      <SnowPilotImport
        draft={draft}
        when={when}
        onImport={(pit) => {
          onChange(pit.draft)
          setSelectedId(pit.draft.layers[0]?.id ?? null)
          setCleared(null)
          if (pit.recordedAt) onImportTime?.(pit.recordedAt)
        }}
        onUndo={(before, at) => {
          onChange(before)
          setSelectedId(before.layers[0]?.id ?? null)
          if (at !== undefined) onImportTime?.(at)
        }}
      />
      <div className="test-where">
        <div className="field">
          <span className="field-label">Aspect{draft.aspect && <span className="field-help"> — {ASPECT_NAMES[draft.aspect]}</span>}</span>
          <CompassPicker selected={draft.aspect ? [draft.aspect] : []} onToggle={(a) => set({ aspect: draft.aspect === a ? '' : a })} label="Aspect" />
        </div>
        <div className="test-nums sp-nums">
          <Field label="Slope angle" htmlFor={`${ids}-slope`}>
            <div className="input-unit">
              <input id={`${ids}-slope`} className="input" type="number" min={0} max={90} inputMode="numeric" value={draft.slope} onChange={(e) => set({ slope: e.target.value })} />
              <span>°</span>
            </div>
          </Field>
          <Field label="Elevation" htmlFor={`${ids}-elev`}>
            <div className="input-unit">
              <input id={`${ids}-elev`} className="input" type="number" min={0} inputMode="numeric" value={draft.elevFt} onChange={(e) => set({ elevFt: e.target.value })} />
              <span>ft</span>
            </div>
          </Field>
          <Field label="Snow depth" help={snowDepth === null ? '— measure this first' : undefined} htmlFor={`${ids}-hs`}>
            <div className="input-unit">
              <input
                id={`${ids}-hs`}
                className="input"
                type="number"
                min={0}
                max={MAX_DEPTH}
                inputMode="decimal"
                aria-invalid={tooDeep || undefined}
                value={draft.snowDepth}
                onChange={(e) => set({ snowDepth: e.target.value })}
              />
              <span>cm</span>
            </div>
          </Field>
        </div>
      </div>

      <div className="sp-wrap">
        <div className="sp-editor">
          <div className="sp-editor-plot">
            <SnowProfilePlot
              layers={toPlot(layers)}
              snowDepth={snowDepth}
              edit={{
                selectedId,
                onSelect: setSelectedId,
                onHardness: (id, hardness) => {
                  if (layers.find((l) => l.id === id)?.hardness !== hardness) setLayers(patchLayer(layers, id, { hardness }))
                },
                onBoundary: (id, depth, limit) => setLayers(moveBoundary(layers, layers.findIndex((l) => l.id === id), depth, limit)),
                onDraw: (depth, hardness) => add({ bottom: depth, hardness }),
              }}
            />
            <div className="sp-actions">
              <button type="button" className="btn btn-dashed btn-sm" onClick={() => add()} disabled={snowDepth === null || atGround || bottom >= MAX_DEPTH}>
                <Icon name="plus" size={14} />
                Add layer
              </button>
              <button
                type="button"
                className="link-btn band-clear"
                disabled={layers.length === 0}
                onClick={() => {
                  setCleared(layers)
                  setLayers([])
                  setSelectedId(null)
                }}
              >
                Clear layers
              </button>
            </div>
            <p className="sp-summary" role="status">
              {cleared && layers.length === 0 ? (
                <span>
                  {cleared.length === 1 ? 'Layer' : `${cleared.length} layers`} cleared.{' '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setLayers(cleared)
                      setSelectedId(cleared[0].id)
                      setCleared(null)
                    }}
                  >
                    Undo
                  </button>
                </span>
              ) : (
                <span>
                  {profileExtent(layers)}
                  {atGround && !tooDeep && ' That is the full snow depth.'}
                </span>
              )}
              {concern && (
                <span className="sp-key-item">
                  <i className="sp-key" aria-hidden="true" />
                  Layer of concern: {concern}.
                </span>
              )}
            </p>
            {snowDepth === null && layers.length > 0 && (
              <p className="sp-warn">
                Enter the snow depth so the heights have a ground to measure from, or{' '}
                <button type="button" className="link-btn" onClick={() => set({ snowDepth: String(bottom) })}>
                  use {bottom} cm, where the last layer ends
                </button>
                .
              </p>
            )}
            {tooDeep && (
              <p className="sp-warn">
                The layers reach {bottom} cm, below the ground at {snowDepth} cm. Shorten a layer, or{' '}
                <button type="button" className="link-btn" onClick={() => set({ snowDepth: String(bottom) })}>
                  set the snow depth to {bottom} cm
                </button>
                .
              </p>
            )}
          </div>

          {layer ? (
            <div className="sp-panel">
              <div className="sp-panel-head">
                <h3>
                  Layer {index + 1} of {layers.length}
                </h3>
                <button type="button" className="link-btn" onClick={remove}>
                  Remove
                </button>
              </div>
              <div className="sp-fields">
                <Field label="Top" help={index === 0 ? '— snow surface' : undefined} htmlFor={`${ids}-top`}>
                  <DepthInput
                    key={`top-${layer.id}`}
                    id={`${ids}-top`}
                    value={round1(ground - layerTop(layers, index))}
                    min={round1(ground - (layer.bottom - MIN_THICKNESS))}
                    max={round1(ground - (index === 0 ? 0 : layerTop(layers, index - 1) + MIN_THICKNESS))}
                    disabled={index === 0}
                    onCommit={(h) => setLayers(moveBoundary(layers, index - 1, ground - h))}
                  />
                </Field>
                <Field label="Bottom" htmlFor={`${ids}-bottom`}>
                  <DepthInput
                    key={`bottom-${layer.id}`}
                    id={`${ids}-bottom`}
                    value={round1(ground - layer.bottom)}
                    min={round1(ground - (layers[index + 1] ? layers[index + 1].bottom - MIN_THICKNESS : MAX_DEPTH))}
                    max={round1(ground - (layerTop(layers, index) + MIN_THICKNESS))}
                    onCommit={(h) => {
                      const next = moveBoundary(layers, index, ground - h)
                      // With no snow depth entered, the ground is wherever the last layer
                      // ends. Typing a height there pins the ground at that depth first.
                      if (snowDepth === null && index === layers.length - 1) set({ snowDepth: String(ground), layers: next })
                      else setLayers(next)
                    }}
                  />
                </Field>
                <Field label="Hand hardness" htmlFor={`${ids}-hard`} className="sp-wide">
                  <select id={`${ids}-hard`} className="input" value={layer.hardness} onChange={(e) => patch({ hardness: e.target.value as Hardness })}>
                    {HARDNESS_STEPS.map((s) => (
                      <optgroup key={s.code} label={s.name}>
                        <option value={`${s.code}-`}>
                          {s.code}− · {hardnessName(`${s.code}-` as Hardness)}
                        </option>
                        <option value={s.code}>
                          {s.code} · {s.name}
                        </option>
                        <option value={`${s.code}+`}>
                          {s.code}+ · {hardnessName(`${s.code}+` as Hardness)}
                        </option>
                      </optgroup>
                    ))}
                  </select>
                </Field>
                <Field label="Grain form" htmlFor={`${ids}-form`} className="sp-wide">
                  <select id={`${ids}-form`} className="input" value={layer.grain_form} onChange={(e) => patch({ grain_form: e.target.value })}>
                    <option value="">Not recorded</option>
                    {GRAIN_CLASSES.map((c) => (
                      <optgroup key={c.code} label={c.name}>
                        <option value={c.code}>
                          {c.code} · {c.name}
                        </option>
                        {c.forms.map((f) => (
                          <option key={f.code} value={f.code}>
                            {f.code} · {f.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {grainClass && <p className="sp-looks">{grainClass.looks}</p>}
                </Field>
                <Field label="Grain size" htmlFor={`${ids}-size`}>
                  <div className="input-unit">
                    <input
                      id={`${ids}-size`}
                      className="input"
                      type="number"
                      min={0}
                      step={0.1}
                      inputMode="decimal"
                      value={layer.grain_size_mm}
                      onChange={(e) => patch({ grain_size_mm: e.target.value })}
                    />
                    <span>mm</span>
                  </div>
                </Field>
                <Field label="Wetness" htmlFor={`${ids}-wet`}>
                  <select id={`${ids}-wet`} className="input" value={layer.wetness} onChange={(e) => patch({ wetness: e.target.value })}>
                    <option value="">Not recorded</option>
                    {WETNESS.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Comment" htmlFor={`${ids}-comment`} className="sp-full">
                  <input id={`${ids}-comment`} className="input" value={layer.comment} placeholder="e.g. Crust from the November rain" onChange={(e) => patch({ comment: e.target.value })} />
                </Field>
              </div>
              <label className="check">
                <input type="checkbox" checked={layer.concern} onChange={(e) => patch({ concern: e.target.checked })} />
                <span>
                  Layer of concern
                  <span className="check-help">The layer in this pit you were most worried about.</span>
                </span>
              </label>
            </div>
          ) : (
            <div className="sp-panel sp-panel-empty">
              <div className="sp-panel-head">
                <h3>Layers</h3>
              </div>
              <p>Start with the snow depth: heights are measured up from the ground.</p>
              <p>
                Then draw the pit from the snow surface down. Click in the plot where a layer ends and how hard it is, or use Add layer. Then drag an edge
                to adjust it, or type the numbers here.
              </p>
              <p>Hardness reads from soft at the right (F, fist) to hard at the left (I, ice).</p>
            </div>
          )}
        </div>
      </div>

      <Field label="Notes" help="— what the pit showed; the first line becomes the headline" htmlFor={`${ids}-notes`}>
        <textarea
          id={`${ids}-notes`}
          className="input"
          rows={3}
          placeholder={'Facets above a crust at 40 cm\nStorm snow and wind slab sitting on top of them.'}
          value={draft.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
      <ImportedTests tests={draft.tests} onRemove={(i) => set({ tests: draft.tests.filter((_, j) => j !== i) })} />
      <LocationPicker value={draft.place} onChange={(place) => set({ place })} map={map} />
    </div>
  )
}

// A saved profile in the field record: the plot, read-only, beside its layers.
export function SnowProfileFigure({ profile, plotHeight }: { profile: SnowProfileData; plotHeight?: number }) {
  const plot: PlotLayer[] = profile.layers.map((l, i) => ({
    id: String(i),
    top: l.top,
    bottom: l.bottom,
    hardness: l.hardness,
    grain_form: l.grain_form,
    grain_size: l.grain_size_mm !== undefined ? String(l.grain_size_mm) : undefined,
    concern: l.concern,
  }))
  const ground = profile.snow_depth_cm ?? profile.layers[profile.layers.length - 1]?.bottom ?? 0
  return (
    <div className="sp-wrap">
      <div className="sp-figure">
        <SnowProfilePlot layers={plot} snowDepth={profile.snow_depth_cm} plotHeight={plotHeight} />
        <ol className="sp-rows">
          {profile.layers.map((l, i) => {
            const detail = [l.grain_size_mm !== undefined ? `${l.grain_size_mm} mm` : '', l.wetness ? wetnessName(l.wetness) : ''].filter(Boolean)
            return (
              <li key={i}>
                <span className="mono sp-row-depth">
                  {round1(ground - l.bottom)}–{round1(ground - l.top)}
                  <span className="sr-only"> centimetres</span>
                </span>
                <span className="mono sp-row-hard">{l.hardness}</span>
                <span className="sp-row-text">
                  <span className="sp-row-form">
                    {l.grain_form ? grainName(l.grain_form) : 'Grain form not recorded'}
                    {detail.length > 0 && <span className="sp-row-detail"> · {detail.join(' · ')}</span>}
                  </span>
                  {l.concern && <span className="badge sp-row-badge">Layer of concern</span>}
                  {l.comment && <span className="sp-row-comment">{l.comment}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
