import { useEffect, useState } from 'react'
import type { RunoutModel } from '../api/types'

// The avalanche path model's settings, on the Flow-Py playground. Each
// setting is a slider from smaller paths (blue) to larger ones (red), with a
// notch at the default, and a number box for an exact value. The settings
// are grouped by what they do, under a meter of how far the whole set leans
// from the default. Larger paths are always to the right, so for the alpha
// angles, the spread exponent, the flux limit, and the gentlest release
// slope the numbers run backwards; the slider's ends show them.

// The backend's DefaultModel (internal/runout/model.go), until a run
// answers its own default_model.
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
type Group = 'run' | 'spread' | 'start' | 'cross'

export interface ModelSpec {
  key: Key
  label: string
  unit: string
  // The slider's range. The number box takes the server's whole range
  // (Model.Check), which the slider pins at its ends.
  min: number
  max: number
  log?: boolean
  // Which way the value moves for a larger path.
  larger: 'up' | 'down'
  step: number
  group: Group
  help: string
}

export const MODEL_SPECS: ModelSpec[] = [
  { key: 'alpha_long_deg', label: 'Alpha, long-running problems', unit: '°', min: 14, max: 30, larger: 'down', step: 0.5, group: 'run', help: 'Persistent and deep persistent slabs, and size 3 and up. The angle from the top of a start zone to the end of its runout.' },
  { key: 'alpha_short_deg', label: 'Alpha, other problems and terrain', unit: '°', min: 14, max: 30, larger: 'down', step: 0.5, group: 'run', help: 'Every other problem, and the run over all steep terrain.' },
  { key: 'max_z_delta_m', label: 'Max energy height', unit: 'm', min: 5, max: 500, larger: 'up', step: 1, group: 'run', help: 'Caps a path’s speed.' },
  { key: 'exponent', label: 'Spread exponent', unit: '', min: 1, max: 200, log: true, larger: 'down', step: 1, group: 'spread', help: 'Lower spreads a path wide; higher keeps it to the fall line.' },
  { key: 'flux_threshold', label: 'Flux limit', unit: '', min: 0.00001, max: 0.05, log: true, larger: 'down', step: 0.0001, group: 'spread', help: 'A branch with less than this share of a path stops.' },
  { key: 'release_slope_min_deg', label: 'Release slopes from', unit: '°', min: 20, max: 45, larger: 'down', step: 1, group: 'start', help: 'The gentlest slope an avalanche can start on.' },
  { key: 'release_slope_max_deg', label: 'Release slopes to', unit: '°', min: 40, max: 90, larger: 'up', step: 1, group: 'start', help: 'The steepest slope that still holds snow to release.' },
  { key: 'margin_m', label: 'Margin around the route', unit: 'm', min: 250, max: 3000, larger: 'up', step: 50, group: 'start', help: 'How far out to look for start zones.' },
  { key: 'track_buffer_m', label: 'Track buffer', unit: 'm', min: 0, max: 50, larger: 'up', step: 1, group: 'cross', help: 'Either side of the route. A path that comes this close crosses it.' },
]

const GROUPS: { id: Group; title: string; hint: string }[] = [
  { id: 'run', title: 'How far a path runs', hint: 'Alpha and energy' },
  { id: 'spread', title: 'How wide it spreads', hint: 'Exponent and flux' },
  { id: 'start', title: 'Where it can start', hint: 'Release slopes and margin' },
  { id: 'cross', title: 'What counts as crossing', hint: 'Track buffer' },
]

// Starting points, each a whole set of settings.
const PRESETS: { name: string; model: (d: RunoutModel) => RunoutModel }[] = [
  {
    name: 'Thin early-season snowpack',
    model: (d) => ({ ...d, max_z_delta_m: 15, alpha_long_deg: 24, alpha_short_deg: 26, release_slope_min_deg: 32 }),
  },
  { name: 'Default', model: (d) => d },
  {
    name: 'Historic-size paths',
    model: (d) => ({ ...d, alpha_long_deg: 18, alpha_short_deg: 20, max_z_delta_m: 400, exponent: 4, track_buffer_m: 25 }),
  },
]

const span = (s: ModelSpec) => (s.log ? [Math.log10(s.min), Math.log10(s.max)] : [s.min, s.max])

/** Where a value sits on its slider: 0 the smallest path, 1 the largest. */
export function toPos(s: ModelSpec, v: number): number {
  const [lo, hi] = span(s)
  const x = s.log ? Math.log10(Math.max(v, 1e-12)) : v
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)))
  return s.larger === 'up' ? t : 1 - t
}

/** The value at a slider position, rounded to its step (two figures on a log scale). */
export function fromPos(s: ModelSpec, p: number): number {
  const t = s.larger === 'up' ? p : 1 - p
  const [lo, hi] = span(s)
  const x = lo + t * (hi - lo)
  if (s.log) return Number((10 ** x).toPrecision(2))
  return Number((Math.round(x / s.step) * s.step).toFixed(4))
}

/** How far a value leans from the default: -1 much smaller paths, 0 the default, +1 much larger. */
export function lean(s: ModelSpec, v: number, d: number): number {
  const pd = toPos(s, d)
  const p = toPos(s, v)
  if (v === d || Math.abs(p - pd) < 0.005) return 0
  return p > pd ? (p - pd) / (1 - pd || 1) : (p - pd) / (pd || 1)
}

export function leanWord(l: number): string {
  if (l === 0) return 'Default'
  const dir = l > 0 ? 'larger' : 'smaller'
  const a = Math.abs(l)
  return a < 0.34 ? `A bit ${dir}` : a < 0.67 ? dir[0].toUpperCase() + dir.slice(1) : `Much ${dir}`
}

const fmt = (n: number) => String(Number(n.toPrecision(4)))

function LeanTag({ l }: { l: number }) {
  const cls = l === 0 ? 'is-default' : l > 0 ? 'is-larger' : 'is-smaller'
  return (
    <span className={`rm-tag ${cls}`} style={{ ['--a' as string]: Math.abs(l) }}>
      {leanWord(l)}
    </span>
  )
}

// The number box keeps what's typed until it's a number, so "0.000" can be
// typed on the way to "0.0005".
function NumberBox({ s, v, onChange }: { s: ModelSpec; v: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(fmt(v))
  useEffect(() => {
    setText((t) => (Number(t) === v ? t : fmt(v)))
  }, [v])
  return (
    <span className="rm-num">
      <input
        id={`rm-${s.key}`}
        type="number"
        inputMode="decimal"
        step={s.step}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n)
        }}
      />
      {s.unit && <span className="rm-unit">{s.unit}</span>}
    </span>
  )
}

function ReachSlider({ s, v, d, onChange }: { s: ModelSpec; v: number; d: number; onChange: (v: number) => void }) {
  const ends = s.larger === 'up' ? [s.min, s.max] : [s.max, s.min]
  return (
    <div className="rm-slider" style={{ ['--d' as string]: toPos(s, d) }}>
      <div className="rm-slider-track">
        <span className="rm-slider-default" />
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(toPos(s, v) * 1000)}
          aria-label={`${s.label}, from smaller to larger paths`}
          aria-valuetext={`${fmt(v)}${s.unit}`}
          onChange={(e) => onChange(fromPos(s, Number(e.target.value) / 1000))}
        />
      </div>
      <div className="rm-slider-ends">
        <span>
          {fmt(ends[0])}
          {s.unit}
        </span>
        <span className="rm-slider-mark">
          Default {fmt(d)}
          {s.unit}
        </span>
        <span>
          {fmt(ends[1])}
          {s.unit}
        </span>
      </div>
    </div>
  )
}

export default function RunoutModelSettings({
  model,
  defaults,
  onChange,
}: {
  model: RunoutModel
  defaults: RunoutModel
  onChange: (model: RunoutModel) => void
}) {
  const leans = MODEL_SPECS.map((s) => lean(s, model[s.key], defaults[s.key]))
  const overall = leans.reduce((a, b) => a + b, 0) / leans.length
  const atDefault = leans.every((l) => l === 0)
  const set = (k: Key, v: number) => onChange({ ...model, [k]: v })

  return (
    <div className="rm">
      <div className="rm-meter" style={{ ['--o' as string]: overall }}>
        <div className="rm-meter-label">
          <span>Overall</span>
          <strong>
            {atDefault
              ? 'The default settings'
              : Math.abs(overall) < 0.02
                ? 'Some smaller, some larger: about the default overall'
                : `${leanWord(overall)} paths than the default`}
          </strong>
        </div>
        <div className="rm-meter-bar" aria-hidden="true">
          <span className="rm-meter-mid" />
          <span className="rm-meter-pin" />
        </div>
        <div className="rm-meter-ends" aria-hidden="true">
          <span>Smaller paths</span>
          <span>Default</span>
          <span>Larger paths</span>
        </div>
      </div>
      <div className="rm-presets">
        <span className="rm-help">Start from</span>
        {PRESETS.map((p) => (
          <button key={p.name} type="button" className="btn btn-quiet btn-sm" onClick={() => onChange(p.model(defaults))}>
            {p.name}
          </button>
        ))}
      </div>
      <div className="rm-groups">
        {GROUPS.map((g) => (
          <section key={g.id} className="rm-group" aria-label={g.title}>
            <header>
              <h4>{g.title}</h4>
              <span className="rm-help">{g.hint}</span>
            </header>
            {MODEL_SPECS.filter((s) => s.group === g.id).map((s) => (
              <div key={s.key} className="rm-field">
                <div className="rm-field-top">
                  <label className="rm-label" htmlFor={`rm-${s.key}`}>
                    {s.label}
                  </label>
                  <LeanTag l={leans[MODEL_SPECS.indexOf(s)]} />
                  <NumberBox s={s} v={model[s.key]} onChange={(v) => set(s.key, v)} />
                </div>
                <ReachSlider s={s} v={model[s.key]} d={defaults[s.key]} onChange={(v) => set(s.key, v)} />
                <span className="rm-help">{s.help}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
