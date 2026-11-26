import { useEffect, useState } from 'react'
import { DFA_GROUPS, dfaSpecsFor, FRICTION_MODELS, type DFAKey, type DFASettings, type DFASpec } from '../api/dfa'

// com1DFA's own settings, on Vertex, for its com1DFA engine (api/dfa.ts):
// the friction model, then a slider and a number box for each setting the
// model reads, grouped by what it does. The layout is the path model
// settings' (RunoutModelSettings), but the sliders are plain: com1DFA's
// settings don't all lean one way, so there's no smaller-to-larger scale.

const fmt = (n: number) => String(Number(n.toPrecision(4)))

// A log slider for the settings whose range spans orders of magnitude.
const toPos = (s: DFASpec, v: number) =>
  s.log ? Math.log(v / s.min) / Math.log(s.max / s.min) : (v - s.min) / (s.max - s.min)
const fromPos = (s: DFASpec, p: number) => {
  const v = s.log ? s.min * (s.max / s.min) ** p : s.min + p * (s.max - s.min)
  return Number((Math.round(v / s.step) * s.step).toFixed(6))
}

function Field({ s, v, d, onChange }: { s: DFASpec; v: number; d: number; onChange: (v: number) => void }) {
  // The box keeps what's typed until it's a number in range.
  const [text, setText] = useState(fmt(v))
  useEffect(() => {
    setText((t) => (Number(t) === v ? t : fmt(v)))
  }, [v])
  const id = `dfa-${s.key}`
  const out = !(Number(text) >= s.min && Number(text) <= s.max)
  return (
    <div className="rm-field">
      <div className="rm-field-top">
        <label className="rm-label" htmlFor={id}>
          {s.label}
        </label>
        <span className={`rm-tag ${v === d ? 'is-default' : 'dfa-changed'}`}>{v === d ? 'Default' : `Default ${fmt(d)}`}</span>
        <span className="rm-num">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={s.min}
            max={s.max}
            step={s.step}
            value={text}
            aria-invalid={out}
            onChange={(e) => {
              setText(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() !== '' && n >= s.min && n <= s.max) onChange(n)
            }}
          />
          {s.unit && <span className="rm-unit">{s.unit}</span>}
        </span>
      </div>
      <input
        className="dfa-range"
        type="range"
        min={0}
        max={1000}
        value={Math.round(toPos(s, v) * 1000)}
        aria-label={s.label}
        aria-valuetext={`${fmt(v)} ${s.unit}`.trim()}
        onChange={(e) => onChange(fromPos(s, Number(e.target.value) / 1000))}
      />
      <span className="rm-help">
        {s.help} From {fmt(s.min)} to {fmt(s.max)}
        {s.unit ? ` ${s.unit}` : ''}.
      </span>
    </div>
  )
}

export default function Com1DFASettings({
  dfa,
  defaults,
  onChange,
}: {
  dfa: DFASettings
  defaults: DFASettings
  onChange: (dfa: DFASettings) => void
}) {
  const specs = dfaSpecsFor(dfa.friction_model)
  const set = (k: DFAKey, v: number) => onChange({ ...dfa, [k]: v })
  const model = FRICTION_MODELS.find((f) => f.id === dfa.friction_model) ?? FRICTION_MODELS[0]
  return (
    <div className="rm dfa">
      <div className="dfa-friction">
        <span className="rm-label" id="dfa-friction">
          Friction model
        </span>
        <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="dfa-friction">
          {FRICTION_MODELS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={dfa.friction_model === f.id}
              onClick={() => onChange({ ...dfa, friction_model: f.id })}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="rm-help">{model.help}</span>
      </div>
      <div className="rm-groups">
        {DFA_GROUPS.map((g) => {
          const shown = specs.filter((s) => s.group === g.id)
          return (
            <section key={g.id} className="rm-group" aria-label={g.title}>
              <header>
                <h4>{g.title}</h4>
              </header>
              {shown.length ? (
                shown.map((s) => <Field key={s.key} s={s} v={dfa[s.key]} d={defaults[s.key]} onChange={(v) => set(s.key, v)} />)
              ) : (
                <span className="rm-help">samosAT, auto sets its own friction.</span>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
