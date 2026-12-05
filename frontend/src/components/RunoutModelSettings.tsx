import { useEffect, useState } from 'react'
import { alphaKey, energyKey, isLoose, isWet, sizeClass, type SizeClass } from '../api/runoutModel'
import type { RunoutEngine, RunoutModel } from '../api/types'

// The avalanche path model's settings, on Vertex. Each
// setting is a slider from smaller paths (blue) to larger ones (red), with a
// notch at the default, and a number box for an exact value. The settings
// are grouped by what they do, under a meter of how far the shown set leans
// from the default. Larger paths are always to the right, so for the alpha
// angle, the spread exponent, the flux limit, and the gentlest release slope
// the numbers run backwards; the slider's ends show them.
//
// Only the settings that change a run are shown: each size class has its
// own alpha angle and energy cap, and only the problems' classes appear; a
// loose problem shows its own release floor, and a wet one its own exponent,
// in place of the usual ones (both, when the problems mix them). com1DFA
// simulates the flow, so it reads no spread settings (the exponents and the
// flux limit, which only Flow-Py's routing reads), and they're hidden for it.

export { DEFAULT_MODEL } from '../api/runoutModel'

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
  // A size class's own setting, shown only for a problem of that class.
  size?: SizeClass
  // Shown only when the problem's type does (true) or doesn't (false) read it.
  loose?: boolean
  wet?: boolean
}

type Problem = { problem_type: string; size: string }

const CLASSES: SizeClass[] = [1, 2, 3, 4, 5]

export const MODEL_SPECS: ModelSpec[] = [
  ...CLASSES.flatMap((c): ModelSpec[] => [
    { key: alphaKey(c), size: c, label: `Alpha, D${c}`, unit: '°', min: 14, max: 34, larger: 'down', step: 0.5, group: 'run', help: 'The angle from the top of a start zone to the end of its runout. Lower runs farther.' },
    { key: energyKey(c), size: c, label: `Max energy height, D${c}`, unit: 'm', min: 5, max: 500, log: true, larger: 'up', step: 1, group: 'run', help: 'Caps a path’s speed: 10 m is about 14 m/s, 270 m about 73 m/s.' },
  ]),
  { key: 'exponent', wet: false, label: 'Spread exponent', unit: '', min: 1, max: 200, log: true, larger: 'down', step: 1, group: 'spread', help: 'Lower spreads a path wide; higher keeps it to the fall line.' },
  { key: 'wet_exponent', wet: true, label: 'Spread exponent, wet', unit: '', min: 1, max: 200, log: true, larger: 'down', step: 1, group: 'spread', help: 'For wet loose and wet slabs, which keep to gullies and the fall line.' },
  { key: 'flux_threshold', label: 'Flux limit', unit: '', min: 0.00001, max: 0.05, log: true, larger: 'down', step: 0.0001, group: 'spread', help: 'A branch with less than this share of a path stops.' },
  { key: 'release_slope_min_deg', loose: false, label: 'Release slopes from', unit: '°', min: 20, max: 45, larger: 'down', step: 1, group: 'start', help: 'The gentlest slope an avalanche can start on.' },
  { key: 'loose_release_slope_min_deg', loose: true, label: 'Release slopes from, loose', unit: '°', min: 20, max: 45, larger: 'down', step: 1, group: 'start', help: 'For dry and wet loose, which seldom start below about 35°.' },
  { key: 'release_slope_max_deg', label: 'Release slopes to', unit: '°', min: 40, max: 90, larger: 'up', step: 1, group: 'start', help: 'The steepest slope that still holds snow to release.' },
  { key: 'margin_m', label: 'Margin around the route', unit: 'm', min: 250, max: 3000, larger: 'up', step: 50, group: 'start', help: 'How far out to look for start zones.' },
  { key: 'track_buffer_m', label: 'Track buffer', unit: 'm', min: 0, max: 50, larger: 'up', step: 1, group: 'cross', help: 'Either side of the route. A path that comes this close crosses it.' },
]


const GROUPS: { id: Group; title: string; hint: string }[] = [
  { id: 'run', title: 'How far a path runs', hint: 'Alpha and energy, for the problems’ sizes' },
  { id: 'spread', title: 'How wide it spreads', hint: 'Exponent and flux' },
  { id: 'start', title: 'Where it can start', hint: 'Release slopes and margin' },
  { id: 'cross', title: 'What counts as crossing', hint: 'Track buffer' },
]

// Starting points, each a whole set of settings, every size class included.
const eachClass = (d: RunoutModel, f: (alpha: number, energy: number) => [number, number]): Partial<RunoutModel> =>
  Object.fromEntries(
    CLASSES.flatMap((c) => {
      const [alpha, energy] = f(d[alphaKey(c)], d[energyKey(c)])
      return [
        [alphaKey(c), alpha],
        [energyKey(c), energy],
      ]
    }),
  )

const PRESETS: { name: string; model: (d: RunoutModel) => RunoutModel }[] = [
  {
    name: 'Thin early-season snowpack',
    model: (d) => ({ ...d, ...eachClass(d, (a, e) => [Math.min(40, a + 2), Math.max(1, Math.round(e / 2))]), release_slope_min_deg: 32 }),
  },
  { name: 'Default', model: (d) => d },
  {
    name: 'Historic-size paths',
    model: (d) => ({ ...d, ...eachClass(d, (a, e) => [Math.max(10, a - 2), Math.min(500, Math.round(e * 1.5))]), exponent: 4, track_buffer_m: 25 }),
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

/** The settings a run of this problem reads. */
export function specsFor(p: Problem) {
  const size = sizeClass(p)
  const loose = isLoose(p.problem_type)
  const wet = isWet(p.problem_type)
  return MODEL_SPECS.filter(
    (s) => (!s.size || s.size === size) && (s.loose === undefined || s.loose === loose) && (s.wet === undefined || s.wet === wet),
  )
}

/** The settings any of these problems' runs read on this engine, in
 * MODEL_SPECS order. */
export function specsForAll(ps: Problem[], engine: RunoutEngine = 'flowpy') {
  const read = new Set(ps.flatMap(specsFor))
  return MODEL_SPECS.filter((s) => read.has(s) && !(engine === 'com1dfa' && s.group === 'spread'))
}

export default function RunoutModelSettings({
  model,
  defaults,
  problems,
  engine,
  onChange,
}: {
  model: RunoutModel
  defaults: RunoutModel
  // Only the settings their runs read, on this engine, are shown.
  problems: Problem[]
  engine: RunoutEngine
  onChange: (model: RunoutModel) => void
}) {
  const specs = specsForAll(problems, engine)
  const leans = specs.map((s) => lean(s, model[s.key], defaults[s.key]))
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
        {GROUPS.filter((g) => specs.some((s) => s.group === g.id)).map((g) => (
          <section key={g.id} className="rm-group" aria-label={g.title}>
            <header>
              <h4>{g.title}</h4>
              <span className="rm-help">{g.hint}</span>
            </header>
            {specs.filter((s) => s.group === g.id).map((s) => (
              <div key={s.key} className="rm-field">
                <div className="rm-field-top">
                  <label className="rm-label" htmlFor={`rm-${s.key}`}>
                    {s.label}
                  </label>
                  <LeanTag l={leans[specs.indexOf(s)]} />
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
