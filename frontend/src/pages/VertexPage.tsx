import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { useAvaFrame, useCom1DFA } from '../api/auth'
import { api, isNotFound } from '../api/client'
import { cleanDFA, DEFAULT_DFA, dfaInRange, type DFASettings } from '../api/dfa'
import { ASPECTS, PROBLEM_TYPES } from '../api/planForm'
import { formatRoute } from '../api/route'
import { loadPlannerDraft, PLANNER_KEY, savePlannerDraft } from '../api/routePlanner'
import { isLoose, isPersistent, isWet, maxSize, runFor } from '../api/runoutModel'
import type { RouteGeoJSON, RouteRunout, RunoutEngine, RunoutFilters, RunoutModel } from '../api/types'
import {
  ALL_FILTERS,
  layeredPaths,
  MAX_PROBLEMS,
  newProblem,
  problemName,
  vertexLayers,
  vertexRequest,
  type VertexProblem,
} from '../api/vertex'
import Com1DFASettings from '../components/Com1DFASettings'
import RunoutFindings, { RUNOUT_ERRORS } from '../components/RunoutFindings'
import RunoutModelSettings, { DEFAULT_MODEL } from '../components/RunoutModelSettings'
import RunoutWorking from '../components/RunoutWorking'
import DemoGuide from '../components/DemoGuide'
import { IS_DEMO, demoKey } from '../api/demo'
import { DEMO_VERTEX_PROBLEM, DEMO_VERTEX_ROUTE } from '../api/demoVertex'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { RUNOUT_STEEP, useRunoutLayers } from '../map/useRunoutLayers'

// Vertex (#/vertex), for the accounts that tune
// the avalanche path model (RUNOUT_TUNERS). No trip, and one set of inputs:
// the route is the Route planner's own (kept in this browser), and the
// avalanche problems, the model settings, and the filters are set here and
// sent whole with the run (POST /api/vertex/run). Each problem is authored
// on its own and makes its own run (unless the filters merge them), and
// each is a layer on the map in its own colour, shown or hidden by its own
// toggle (api/vertex.ts). Only what changes the run is offered; the route's
// own 30°+ stretches are a map toggle, off by default. The inputs and the last
// finished run are kept in this browser too, so a reload or a trip to the
// planner keeps them. A stored run carries the model's defaults as they
// were then, so bump the key whenever RunoutModel gains a setting: the page
// reads its slider defaults from that run, and a missing one crashes it.
//
// An Engine switch picks what runs it: Flow-Py (the service the trip check
// uses), AvaFrame's com4FlowPy (features.avaframe), or AvaFrame's com1DFA
// (features.com1dfa), where the server has them. All take the same
// problems, settings, and filters, and answer the same paths, crossings,
// and findings. com1DFA simulates the flow from a friction model, so it has
// a settings card of its own (com1DFA settings, sent as the run's dfa), and
// it reads the path model's alpha and energy settings only through rules 1
// and 2. Each engine shows only the settings it reads: com1DFA's card only
// for com1DFA, and the spread (exponent and flux) only for the other two.

// The demo keeps its own copy (demoKey), which Start over clears.
const STORE = demoKey('coldsmokelabs.vertex.v2')
const POLL_MS = 5000

const SIZES = ['D1', 'D1.5', 'D2', 'D2.5', 'D3', 'D3.5', 'D4']

const ENGINES: { id: RunoutEngine; label: string }[] = [
  { id: 'flowpy', label: 'Flow-Py' },
  { id: 'avaframe', label: 'AvaFrame' },
  { id: 'com1dfa', label: 'com1DFA' },
]

const ENGINE_HELP: Record<RunoutEngine, string> = {
  flowpy: 'The Flow-Py service the trip check uses: paths from the problems’ start zones, with where the route crosses them.',
  avaframe: 'AvaFrame’s com4FlowPy, on the same start zones, settings, and filters as Flow-Py, with the same crossings and findings.',
  com1dfa:
    'AvaFrame’s com1DFA simulates the flow itself: snow released on the same start zones slides down under a friction model, set under com1DFA settings. The alpha and energy settings count only through rules 1 and 2. A run takes longer than the others.',
}

const ENGINE_LABEL: Record<RunoutEngine, string> = { flowpy: 'Flow-Py', avaframe: 'AvaFrame', com1dfa: 'com1DFA' }

// The filters, grouped as the run applies them.
const FILTER_GROUPS: { title: string; filters: { key: keyof RunoutFilters; label: string; help: string }[] }[] = [
  {
    title: 'Where paths start',
    filters: [
      {
        key: 'aspects',
        label: 'Only the problems’ aspects',
        help: 'Paths start only on slopes facing each problem’s aspects. Off, they start on every aspect.',
      },
      {
        key: 'reach_release',
        label: 'Rule 1 · Start zones that can reach the route',
        help: 'Before the run, drop the start cells whose avalanche can’t reach the route over the ground between.',
      },
    ],
  },
  {
    title: 'How the problems run',
    filters: [
      {
        key: 'multi_run',
        label: 'One run per problem',
        help: 'Off, the problems run once together: every aspect any of them names, and the settings of the largest paths.',
      },
    ],
  },
  {
    title: 'What the answer keeps',
    filters: [
      {
        key: 'reach_onward',
        label: 'Rule 2 · Flow that goes on to the route',
        help: 'Drop the flow that can’t go on to the route: down the far side of a crest, past the route, or short of it.',
      },
      {
        key: 'reach_track',
        label: 'Rule 3 · Paths that touch the route',
        help: 'Drop the paths that never reach the route. Off, they show too, with no crossings.',
      },
    ],
  },
]

interface Saved {
  problems: VertexProblem[]
  model: RunoutModel
  filters: RunoutFilters
  engine: RunoutEngine
  // com1DFA's own settings, sent only with its engine.
  dfa: DFASettings
  // Draw and list where the route itself is on a 30°+ slope.
  showSteep: boolean
  // The map layers turned off: problem ids, or 'merged'.
  hidden: string[]
  last: RouteRunout | null
  // The problems the last run was started with, which its paths name by index.
  ranProblems: VertexProblem[]
  // The inputs the last run was started with (inputKey), to tell when they've changed.
  ran: string
}

function start(): Saved {
  return {
    problems: [newProblem([], { problem_type: 'Persistent slab', size: 'D2', aspects: ['N', 'NE', 'E'] })],
    model: DEFAULT_MODEL,
    filters: ALL_FILTERS,
    engine: 'flowpy',
    dfa: DEFAULT_DFA,
    showSteep: false,
    hidden: [],
    last: null,
    ranProblems: [],
    ran: '',
  }
}

function load(): Saved {
  const fresh = start()
  // The demo opens on its sample's problem every time, with nothing kept.
  if (IS_DEMO) return { ...fresh, problems: [newProblem([], DEMO_VERTEX_PROBLEM)] }
  try {
    const raw = window.localStorage.getItem(STORE)
    if (!raw) return fresh
    const s = JSON.parse(raw) as Partial<Saved>
    const problems = Array.isArray(s.problems) ? s.problems.filter((p) => p && Array.isArray(p.aspects)) : []
    return {
      problems: problems.length ? problems : fresh.problems,
      model: { ...DEFAULT_MODEL, ...(s.model ?? {}) },
      filters: { ...ALL_FILTERS, ...(s.filters ?? {}) },
      engine: s.engine === 'avaframe' || s.engine === 'com1dfa' ? s.engine : 'flowpy',
      dfa: cleanDFA(s.dfa),
      showSteep: s.showSteep === true,
      hidden: Array.isArray(s.hidden) ? s.hidden : [],
      last: s.last?.status === 'done' ? s.last : null,
      ranProblems: Array.isArray(s.ranProblems) ? s.ranProblems : [],
      ran: typeof s.ran === 'string' ? s.ran : '',
    }
  } catch {
    return fresh
  }
}

function save(s: Saved) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(s))
  } catch {
    // Storage full or blocked: Vertex still works until the page closes.
  }
}

// What a problem does to its run, in a line: its size class and why, and
// that class's alpha angle and energy cap.
function problemEffect(p: VertexProblem, m: RunoutModel): string {
  if (!p.aspects.length) return 'Pick at least one aspect to run.'
  const { sizeClass, alphaDeg, maxZDeltaM, releaseSlopeMinDeg, exponent } = runFor(m, p)
  const named = Math.ceil(maxSize(p.size)) || 2
  const why = isPersistent(p.problem_type) ? ` (${p.size}, one size larger for a ${p.problem_type.toLowerCase()})` : ''
  const as = sizeClass === named && !why ? `D${sizeClass}` : `D${sizeClass}${why}`
  const type = [
    isLoose(p.problem_type) && `release from ${releaseSlopeMinDeg}° (loose)`,
    isWet(p.problem_type) && `exponent ${exponent} (wet)`,
  ].filter(Boolean)
  return `Runs as ${as}: alpha ${alphaDeg}°, energy cap ${maxZDeltaM} m${type.length ? `, ${type.join(', ')}` : ''}, from ${p.aspects.join(', ')} slopes.`
}

// The Red Lady Bowl plan (public/samples), put into the Route planner, for
// trying Vertex without drawing a route first.
async function loadSampleRoute() {
  const res = await fetch('/samples/red-lady-bowl-planned.json')
  if (!res.ok) throw new Error('The sample route didn’t load.')
  const geojson = (await res.json()) as RouteGeoJSON
  savePlannerDraft({ ...loadPlannerDraft(), geojson, file_name: 'Red Lady Bowl.json' })
}

// The Route planner's route; in the demo, always the Red Lady Bowl plan.
function useRoute(): [RouteGeoJSON | null, () => void] {
  const [route, setRoute] = useState(() => (IS_DEMO ? DEMO_VERTEX_ROUTE : loadPlannerDraft().geojson))
  useEffect(() => {
    if (IS_DEMO) return
    const reread = () => setRoute(loadPlannerDraft().geojson)
    const onStorage = (e: StorageEvent) => e.key === PLANNER_KEY && reread()
    window.addEventListener('focus', reread)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('focus', reread)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return [route, () => setRoute(IS_DEMO ? DEMO_VERTEX_ROUTE : loadPlannerDraft().geojson)]
}

function ProblemEditor({
  problem,
  index,
  model,
  onChange,
  onRemove,
}: {
  problem: VertexProblem
  index: number
  model: RunoutModel
  onChange: (p: Partial<VertexProblem>) => void
  onRemove: (() => void) | null
}) {
  const toggleAspect = (a: string) => {
    const has = problem.aspects.includes(a)
    onChange({ aspects: ASPECTS.filter((x) => (x === a ? !has : problem.aspects.includes(x))) })
  }
  const label = `Problem ${index + 1}`
  return (
    <li className="vx-problem" style={{ ['--vx-color' as string]: problem.color }} aria-label={label}>
      <span className="vx-problem-tag">
        <i aria-hidden="true" />
        {index + 1}
      </span>
      <select aria-label={`${label} type`} value={problem.problem_type} onChange={(e) => onChange({ problem_type: e.target.value })}>
        {PROBLEM_TYPES.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      <select aria-label={`${label} size`} value={problem.size} onChange={(e) => onChange({ size: e.target.value })}>
        {SIZES.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <div className="vx-aspects" role="group" aria-label={`${label} aspects`}>
        {ASPECTS.map((a) => (
          <button
            key={a}
            type="button"
            className={problem.aspects.includes(a) ? 'is-on' : ''}
            aria-pressed={problem.aspects.includes(a)}
            onClick={() => toggleAspect(a)}
          >
            {a}
          </button>
        ))}
      </div>
      {onRemove && (
        <button type="button" className="btn btn-quiet btn-sm vx-problem-remove" onClick={onRemove} aria-label={`Remove ${label.toLowerCase()}`}>
          Remove
        </button>
      )}
      <span className={`vx-alpha${problem.aspects.length ? '' : ' is-long'}`}>{problemEffect(problem, model)}</span>
    </li>
  )
}

export default function VertexPage() {
  const [saved, setSaved] = useState<Saved>(load)
  const { problems, model, filters, showSteep, hidden } = saved
  const hasAvaFrame = useAvaFrame()
  const hasCom1DFA = useCom1DFA()
  const offered: Record<RunoutEngine, boolean> = { flowpy: true, avaframe: hasAvaFrame, com1dfa: hasCom1DFA }
  const engine: RunoutEngine = offered[saved.engine] ? saved.engine : 'flowpy'
  const { dfa } = saved
  const update = useCallback((patch: Partial<Saved>) => {
    setSaved((s) => {
      const next = { ...s, ...patch }
      save(next)
      return next
    })
  }, [])

  const [route, rereadRoute] = useRoute()
  const [runout, setRunout] = useState<RouteRunout | null>(saved.last)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [off, setOff] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // The server's run, if it has one; otherwise the last finished one kept here.
  const read = useCallback(async () => {
    try {
      const r = await api.getVertexRun()
      if (!alive.current || !r) return
      setRunout(r)
      if (r.status === 'done') update({ last: r })
    } catch (e) {
      if (alive.current && isNotFound(e)) setOff(true)
    }
  }, [update])
  useEffect(() => {
    void read()
  }, [read])
  const pending = runout?.status === 'pending'
  useEffect(() => {
    if (!pending) return
    const t = window.setInterval(() => void read(), POLL_MS)
    return () => window.clearInterval(t)
  }, [pending, read])

  const body = useMemo(
    () => (route ? vertexRequest(route, problems, model, filters, engine, dfa) : null),
    [route, problems, model, filters, engine, dfa],
  )
  const key = JSON.stringify(body)
  const ready =
    !!body && problems.length > 0 && problems.every((p) => p.aspects.length > 0) && (engine !== 'com1dfa' || dfaInRange(dfa))
  const run = async () => {
    if (!body || !ready) return
    setStarting(true)
    setError(null)
    try {
      const r = await api.startVertexRun(body)
      update({ ran: key, ranProblems: problems })
      if (alive.current) setRunout(r)
    } catch (e) {
      if (alive.current) setError(String((e as Error).message ?? e))
    } finally {
      if (alive.current) setStarting(false)
    }
  }

  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const { bounds } = useRouteLayers(map, route)
  const done = runout?.status === 'done' ? runout : null
  const ran = saved.ranProblems
  const layers = useMemo(() => vertexLayers(done, ran), [done, ran])
  const drawn = useMemo(() => layeredPaths(done, ran, hidden), [done, ran, hidden])
  useRunoutLayers(map, done, focus, showSteep, drawn)
  // Fit the route when it changes (the map opened on whatever it had then).
  const boundsKey = JSON.stringify(bounds)
  useEffect(() => {
    if (map && bounds) map.fitBounds(bounds, { ...FIT, duration: 0 })
  }, [map, boundsKey])
  const show = (key: string, b: LngLatBoundsLike | null) => {
    setFocus(key)
    if (map && b) map.fitBounds(b, { ...FIT, maxZoom: 15.5 })
  }

  const defaults = runout?.default_model ?? DEFAULT_MODEL
  const setProblem = (id: string, patch: Partial<VertexProblem>) =>
    update({ problems: problems.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
  const addProblem = () => update({ problems: [...problems, newProblem(problems)] })
  const removeProblem = (id: string) => update({ problems: problems.filter((p) => p.id !== id) })
  const toggleLayer = (k: string) => update({ hidden: hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k] })
  const missing = ENGINES.filter((e) => !offered[e.id]).map((e) => ENGINE_LABEL[e.id])
  const dfaDefaults = runout?.default_dfa ?? DEFAULT_DFA
  const filtersOff = (Object.keys(ALL_FILTERS) as (keyof RunoutFilters)[]).filter((k) => !filters[k]).length

  return (
    <div className="page vx">
      <h1 className="page-title">Runout modeling</h1>
      <DemoGuide id="vertex" />
      {/* The demo's guide card says it all there. */}
      {!IS_DEMO && (
        <p className="vx-lede">
          Try the avalanche path model on any route, with no trip. Draw or load the route in the Route planner, add the
          avalanche problems, set the model and its filters here, and run it. Each problem is a layer on the map. Each run
          takes a few minutes.
        </p>
      )}
      {off && (
        <p className="callout callout-error" role="alert">
          The server has no Flow-Py service, or this account can’t tune the model.
        </p>
      )}

      <section className="vx-card" aria-labelledby="vx-engine">
        <header className="vx-card-head">
          <h2 id="vx-engine">Engine</h2>
          <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="vx-engine">
            {ENGINES.map((e) => (
              <button
                key={e.id}
                type="button"
                role="radio"
                aria-checked={engine === e.id}
                disabled={!offered[e.id]}
                onClick={() => update({ engine: e.id })}
              >
                {e.label}
              </button>
            ))}
          </div>
        </header>
        <p className="vx-help">
          {ENGINE_HELP[engine]}
          {missing.length > 0 && ` This server has no ${missing.join(' or ')} service.`}
        </p>
      </section>

      <section className="vx-card" aria-labelledby="vx-route">
        <header className="vx-card-head">
          <h2 id="vx-route">Route</h2>
          {/* The demo's route is fixed. Elsewhere the planner offers a way back here. */}
          {!IS_DEMO && (
            <a className="btn btn-sm" href={formatRoute({ view: 'route-planner', from: 'vertex' })}>
              {route ? 'Change it in the Route planner' : 'Draw or load one in the Route planner'}
            </a>
          )}
        </header>
        <TopoMap
          className="vx-map"
          label="Vertex map"
          view={bounds ? { bounds } : { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM }}
          cooperative
          onReady={setMap}
          fit={FIT}
          veil={route ? null : { label: 'No route yet' }}
        />
        <div className="vx-layers" role="group" aria-label="Map layers">
          {done &&
            layers.map((l) => (
              <label key={l.key} className={`vx-layer${hidden.includes(l.key) ? '' : ' is-on'}`}>
                <input type="checkbox" checked={!hidden.includes(l.key)} onChange={() => toggleLayer(l.key)} />
                <i style={{ background: l.color }} aria-hidden="true" />
                <span>{l.label}</span>
                <span className="vx-layer-count">
                  {l.paths} {l.paths === 1 ? 'path' : 'paths'}
                </span>
              </label>
            ))}
          <label className={`vx-layer vx-layer-steep${showSteep ? ' is-on' : ''}`}>
            <input type="checkbox" checked={showSteep} onChange={(e) => update({ showSteep: e.target.checked })} />
            <i style={{ background: RUNOUT_STEEP }} aria-hidden="true" />
            <span>Route on a 30°+ slope</span>
          </label>
        </div>
        {!route && (
          <p className="vx-help vx-sample">
            Vertex uses the Route planner’s route, kept in this browser.{' '}
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => void loadSampleRoute().then(rereadRoute, (e: Error) => setError(e.message))}
            >
              Use the Red Lady Bowl sample
            </button>
          </p>
        )}
        {done && (
          <div className="vx-results">
            {saved.ran !== key && (
              <p className="callout">
                The route, the problems, the settings, or the filters have changed since this run. Run again to see them.
              </p>
            )}
            <RunoutFindings
              runout={done}
              problems={ran.map((p) => ({ type: p.problem_type, color: p.color }))}
              showSteep={showSteep}
              focus={focus}
              onShow={show}
            />
          </div>
        )}
      </section>

      <section className="vx-card" aria-labelledby="vx-problem">
        <header className="vx-card-head">
          <h2 id="vx-problem">Avalanche problems</h2>
          <span className="vx-help">
            {problems.length} of {MAX_PROBLEMS}
          </span>
        </header>
        <details className="vx-explain">
          <summary>How a problem shapes its paths</summary>
          <ul>
            <li>
              <span>
                <strong>Aspects</strong>: paths start only on slopes facing them. Elevation bands aren’t used yet, so the
                aspects count at every elevation.
              </span>
            </li>
            <li>
              <span>
                <strong>Size</strong>: picks a size class, D1 to D5, rounding half sizes up. Each class has its own alpha
                angle and energy cap under Model settings; only the problems’ classes are shown.
              </span>
            </li>
            <li>
              <span>
                <strong>Type</strong>: a persistent or deep persistent slab runs one size larger. A loose problem starts
                only on steeper slopes. A wet problem keeps closer to the fall line. Storm slabs, wind slabs, cornices, and
                glide don’t change the run.
              </span>
            </li>
          </ul>
        </details>
        <ol className="vx-problems">
          {problems.map((p, i) => (
            <ProblemEditor
              key={p.id}
              problem={p}
              index={i}
              model={model}
              onChange={(patch) => setProblem(p.id, patch)}
              onRemove={problems.length > 1 ? () => removeProblem(p.id) : null}
            />
          ))}
        </ol>
        <button type="button" className="btn btn-sm vx-add" onClick={addProblem} disabled={problems.length >= MAX_PROBLEMS}>
          + Add a problem
        </button>
      </section>

      <section className="vx-card" aria-labelledby="vx-filters">
        <header className="vx-card-head">
          <h2 id="vx-filters">Filters</h2>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            onClick={() => update({ filters: ALL_FILTERS })}
            disabled={filtersOff === 0}
          >
            {filtersOff ? `Turn all on (${filtersOff} off)` : 'All on'}
          </button>
        </header>
        <p className="vx-help vx-filters-lede">
          The rules that keep the answer to what matters. Turn one off to see what it removes. Every engine applies them.
        </p>
        <div className="vx-filters">
          {FILTER_GROUPS.map((g) => (
            <fieldset key={g.title} className="vx-filter-group">
              <legend>{g.title}</legend>
              {g.filters.map((f) => (
                <label key={f.key} className="vx-filter">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={filters[f.key]}
                    onChange={(e) => update({ filters: { ...filters, [f.key]: e.target.checked } })}
                  />
                  <span className="vx-filter-text">
                    <strong>{f.label}</strong>
                    <span className="vx-help">{f.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </section>

      <section className="vx-card" aria-labelledby="vx-model">
        <header className="vx-card-head">
          <h2 id="vx-model">Model settings</h2>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => update({ model: defaults })}>
            Reset to defaults
          </button>
        </header>
        {engine === 'com1dfa' && (
          <p className="vx-help">
            com1DFA reads these only through rules 1 and 2: which start zones can reach the route, and which flow goes on
            to it. Its own flow is set under com1DFA settings.
          </p>
        )}
        <RunoutModelSettings
          model={model}
          defaults={defaults}
          problems={problems}
          engine={engine}
          onChange={(m) => update({ model: m })}
        />
      </section>

      {engine === 'com1dfa' && (
        <section className="vx-card" aria-labelledby="vx-dfa">
          <header className="vx-card-head">
            <h2 id="vx-dfa">com1DFA settings</h2>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => update({ dfa: dfaDefaults })}>
              Reset to defaults
            </button>
          </header>
          <p className="vx-help">
            The dense flow model’s own settings: how much snow releases on each start cell, the friction it slides
            under, and when the simulation ends. There’s no entrainment or forest yet.
          </p>
          <Com1DFASettings dfa={dfa} defaults={dfaDefaults} onChange={(d) => update({ dfa: d })} />
        </section>
      )}

      <div className="vx-runbar">
        <div className="vx-runbar-status">
          {pending ? (
            <RunoutWorking className="vx-working" startedAt={runout?.started_at ?? null} />
          ) : error ? (
            <span className="vx-error" role="alert">{error}</span>
          ) : runout?.status === 'failed' ? (
            <span className="vx-error" role="alert">{RUNOUT_ERRORS[runout.error ?? 'failed'] ?? RUNOUT_ERRORS.failed}</span>
          ) : !route ? (
            <span>Add a route in the Route planner first.</span>
          ) : engine === 'com1dfa' && !dfaInRange(dfa) ? (
            <span>Bring each com1DFA setting into its range.</span>
          ) : !ready ? (
            <span>
              Pick at least one aspect for{' '}
              {problemName(problems.find((p) => !p.aspects.length) ?? problems[0], problems.findIndex((p) => !p.aspects.length))}.
            </span>
          ) : done ? (
            <RunoutWorking className="vx-working" startedAt={done.started_at} finishedAt={done.finished_at} />
          ) : (
            <span>Ready to run.</span>
          )}
        </div>
        <div className="vx-runbar-actions">
          <button type="button" className="btn btn-accent" onClick={() => void run()} disabled={!ready || starting || pending || off}>
            {starting ? 'Starting…' : pending ? 'Running…' : IS_DEMO ? 'Run model demo' : 'Run the model'}
          </button>
        </div>
      </div>
    </div>
  )
}
