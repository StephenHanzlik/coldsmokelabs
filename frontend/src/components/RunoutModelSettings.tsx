import { useState } from 'react'
import type { RouteRunout, RunoutModel } from '../api/types'

// The avalanche path model's settings, under the check, for the accounts
// that try the model out (RUNOUT_TUNERS on the backend). Every setting the
// model takes can be changed and run at once; the server checks the ranges.
// The draft is kept in this browser so it survives a reload; the check
// itself keeps what it was run with (`runout.model`).

const STORE = 'coldsmokelabs.runout-model.v1'

// The backend's DefaultModel (internal/runout/model.go), for before the
// first check; once a check has loaded, its default_model is used instead.
export const DEFAULT_MODEL: RunoutModel = {
  alpha_long_deg: 20,
  alpha_short_deg: 23,
  margin_m: 1500,
  exponent: 8,
  flux_threshold: 0.0003,
  max_z_delta_m: 270,
  release_slope_min_deg: 30,
  release_slope_max_deg: 60,
  track_buffer_m: 10,
}

type Key = keyof RunoutModel

const FIELDS: { key: Key; label: string; unit: string; step: number; help: string }[] = [
  {
    key: 'alpha_long_deg',
    label: 'Alpha, long-running problems',
    unit: '°',
    step: 0.5,
    help: 'Persistent and deep persistent slabs, and size 3 and up. A lower angle runs farther.',
  },
  { key: 'alpha_short_deg', label: 'Alpha, other problems and terrain', unit: '°', step: 0.5, help: 'Every other problem, and the run over all steep terrain.' },
  { key: 'max_z_delta_m', label: 'Max energy height', unit: 'm', step: 1, help: 'Caps a path’s speed.' },
  { key: 'exponent', label: 'Spread exponent', unit: '', step: 1, help: 'Higher keeps a path to the steepest way down; 8 spreads widely.' },
  { key: 'flux_threshold', label: 'Flux limit', unit: '', step: 0.0001, help: 'A branch with less than this share of a path stops.' },
  { key: 'release_slope_min_deg', label: 'Release slopes from', unit: '°', step: 1, help: 'The gentlest slope an avalanche can start on.' },
  { key: 'release_slope_max_deg', label: 'Release slopes to', unit: '°', step: 1, help: 'The steepest slope that still holds snow to release.' },
  { key: 'track_buffer_m', label: 'Track buffer', unit: 'm', step: 1, help: 'Either side of the route. A path that comes this close crosses it.' },
  { key: 'margin_m', label: 'Margin around the route', unit: 'm', step: 100, help: 'How far out to look for start zones.' },
]

const speed = (zDelta: number) => Math.sqrt(2 * 9.81 * zDelta)

function loadDraft(): Partial<RunoutModel> | null {
  try {
    const raw = window.localStorage.getItem(STORE)
    return raw ? (JSON.parse(raw) as Partial<RunoutModel>) : null
  } catch {
    return null
  }
}

function saveDraft(m: RunoutModel | null) {
  try {
    if (m) window.localStorage.setItem(STORE, JSON.stringify(m))
    else window.localStorage.removeItem(STORE)
  } catch {
    // A browser that keeps nothing just starts from the defaults.
  }
}

export default function RunoutModelSettings({
  runout,
  busy,
  onRun,
}: {
  runout: RouteRunout | null
  busy: boolean
  onRun: (model: RunoutModel) => void
}) {
  const defaults = runout?.default_model ?? DEFAULT_MODEL
  const [draft, setDraft] = useState<RunoutModel>(() => ({ ...defaults, ...(runout?.model ?? {}), ...(loadDraft() ?? {}) }))
  const [text, setText] = useState<Record<Key, string>>(() => toText(draft))

  const set = (key: Key, value: string) => {
    setText((t) => ({ ...t, [key]: value }))
    const n = Number(value)
    if (value.trim() !== '' && Number.isFinite(n)) {
      const next = { ...draft, [key]: n }
      setDraft(next)
      saveDraft(next)
    }
  }
  const reset = () => {
    setDraft(defaults)
    setText(toText(defaults))
    saveDraft(null)
  }

  const used = runout?.model
  const changed = used ? FIELDS.filter((f) => used[f.key] !== defaults[f.key]) : []
  const edited = FIELDS.some((f) => draft[f.key] !== defaults[f.key])

  return (
    <details className="runout-model">
      <summary>
        Model settings
        <span className="runout-model-used">
          {!used
            ? ''
            : changed.length
              ? `This check: ${changed.map((f) => `${f.label.toLowerCase()} ${fmt(used[f.key])}${f.unit}`).join(', ')}`
              : 'This check: the default settings'}
        </span>
      </summary>
      <p className="help">
        For trying the model out. Change any setting and run the check with it; the defaults are what everyone else gets.
      </p>
      <div className="runout-model-grid">
        {FIELDS.map((f) => {
          const off = draft[f.key] !== defaults[f.key]
          return (
            <label key={f.key} className={`runout-model-field${off ? ' is-changed' : ''}`} htmlFor={`runout-model-${f.key}`}>
              <span className="runout-model-label">{f.label}</span>
              <span className="runout-model-input">
                <input
                  id={`runout-model-${f.key}`}
                  type="number"
                  inputMode="decimal"
                  step={f.step}
                  value={text[f.key]}
                  onChange={(e) => set(f.key, e.target.value)}
                />
                {f.unit && <span className="runout-model-unit">{f.unit}</span>}
              </span>
              <span className="runout-model-help">
                {f.help}
                {f.key === 'max_z_delta_m' && ` About ${Math.round(speed(draft.max_z_delta_m))} m/s.`}
                {off && ` Default ${fmt(defaults[f.key])}${f.unit}.`}
              </span>
            </label>
          )
        })}
      </div>
      <div className="runout-model-actions">
        <button type="button" className="btn btn-sm" onClick={() => onRun(draft)} disabled={busy}>
          Run with these settings
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={reset} disabled={!edited}>
          Reset to defaults
        </button>
      </div>
    </details>
  )
}

function fmt(n: number) {
  return String(Number(n.toPrecision(6)))
}

function toText(m: RunoutModel): Record<Key, string> {
  return Object.fromEntries(FIELDS.map((f) => [f.key, fmt(m[f.key])])) as Record<Key, string>
}
