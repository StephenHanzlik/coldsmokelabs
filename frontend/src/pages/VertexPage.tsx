import { useCallback, useEffect, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { useAvaFrame } from '../api/auth'
import { api, isNotFound } from '../api/client'
import { ASPECTS, PROBLEM_TYPES } from '../api/planForm'
import { formatRoute } from '../api/route'
import { loadPlannerDraft, PLANNER_KEY, savePlannerDraft } from '../api/routePlanner'
import { isLoose, isPersistent, isWet, maxSize, runFor } from '../api/runoutModel'
import type { RouteGeoJSON, RouteRunout, RunoutEngine, RunoutModel } from '../api/types'
import RunoutFindings, { RUNOUT_ERRORS } from '../components/RunoutFindings'
import RunoutModelSettings, { DEFAULT_MODEL } from '../components/RunoutModelSettings'
import RunoutWorking from '../components/RunoutWorking'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { RUNOUT_STEEP, useRunoutLayers } from '../map/useRunoutLayers'

// Vertex (#/vertex), for the accounts that tune
// the avalanche path model (RUNOUT_TUNERS). No trip, and one set of inputs:
// the route is the Route planner's own (kept in this browser), and one
// avalanche problem and the model settings are set here and sent with the
// run (POST /api/vertex/run). The problem makes one run, so the map
// shows one kind of path. Only what changes the run is offered; the route's
// own 30°+ stretches are a map toggle, off by default. The inputs and the
// last finished run are kept in this browser too, so a reload or a trip to
// the planner keeps them. A stored run carries the model's defaults as they
// were then, so bump the key whenever RunoutModel gains a setting: the page
// reads its slider defaults from that run, and a missing one crashes it.
//
// An Engine switch picks what runs it: Flow-Py (the service the trip check
// uses) or AvaFrame's com4FlowPy, where the server has it
// (features.avaframe). AvaFrame takes the same settings but answers paths
// only: no crossings, so no findings, and it ignores the aspects.

const STORE = 'coldsmokelabs.vertex.v1'
// The same shape, from when Vertex was the Flowpy Playground: read once if
// there's nothing under STORE yet, so a tester keeps their inputs.
const OLD_STORE = 'coldsmokelabs.flowpy-playground.v3'
const POLL_MS = 5000

const SIZES = ['D1', 'D1.5', 'D2', 'D2.5', 'D3', 'D3.5', 'D4']

const ENGINES: { id: RunoutEngine; label: string }[] = [
  { id: 'flowpy', label: 'Flow-Py' },
  { id: 'avaframe', label: 'AvaFrame' },
]

interface VertexProblem {
  problem_type: string
  size: string
  aspects: string[]
}

interface Saved {
  problem: VertexProblem
  model: RunoutModel
  engine: RunoutEngine
  // Draw and list where the route itself is on a 30°+ slope.
  showSteep: boolean
  last: RouteRunout | null
  // The inputs the last run was started with (inputKey), to tell when they've changed.
  ran: string
}

const START: Saved = {
  problem: { problem_type: 'Persistent slab', size: 'D2', aspects: ['N', 'NE', 'E'] },
  model: DEFAULT_MODEL,
  engine: 'flowpy',
  showSteep: false,
  last: null,
  ran: '',
}

function load(): Saved {
  try {
    const raw = window.localStorage.getItem(STORE) ?? window.localStorage.getItem(OLD_STORE)
    if (!raw) return START
    const s = JSON.parse(raw) as Partial<Saved>
    return {
      problem: s.problem && Array.isArray(s.problem.aspects) ? s.problem : START.problem,
      model: { ...DEFAULT_MODEL, ...(s.model ?? {}) },
      engine: s.engine === 'avaframe' ? 'avaframe' : 'flowpy',
      showSteep: s.showSteep === true,
      last: s.last?.status === 'done' ? s.last : null,
      ran: typeof s.ran === 'string' ? s.ran : '',
    }
  } catch {
    return START
  }
}

function save(s: Saved) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(s))
  } catch {
    // Storage full or blocked: Vertex still works until the page closes.
  }
}

// What the problem does to the run, in a line: its size class and why, and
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

// The Plan form's shape, with every aspect in one band: the model drops the
// bands, so one is as good as another.
const asPlanProblem = (p: VertexProblem) => ({ problem_type: p.problem_type, size: p.size, cells: p.aspects.map((a) => `${a}:ALP`) })

// The Red Lady Bowl plan (public/samples), put into the Route planner, for
// trying Vertex without drawing a route first.
async function loadSampleRoute() {
  const res = await fetch('/samples/red-lady-bowl-planned.json')
  if (!res.ok) throw new Error('The sample route didn’t load.')
  const geojson = (await res.json()) as RouteGeoJSON
  savePlannerDraft({ ...loadPlannerDraft(), geojson, file_name: 'Red Lady Bowl.json' })
}

function useRoute(): [RouteGeoJSON | null, () => void] {
  const [route, setRoute] = useState(() => loadPlannerDraft().geojson)
  useEffect(() => {
    const reread = () => setRoute(loadPlannerDraft().geojson)
    const onStorage = (e: StorageEvent) => e.key === PLANNER_KEY && reread()
    window.addEventListener('focus', reread)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('focus', reread)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return [route, () => setRoute(loadPlannerDraft().geojson)]
}

export default function VertexPage() {
  const [saved, setSaved] = useState<Saved>(load)
  const { problem, model, showSteep } = saved
  const hasAvaFrame = useAvaFrame()
  const engine: RunoutEngine = hasAvaFrame ? saved.engine : 'flowpy'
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

  const key = JSON.stringify([route, problem, model, engine])
  const ready = !!route && problem.aspects.length > 0
  const run = async () => {
    if (!route || !ready) return
    setStarting(true)
    setError(null)
    try {
      const r = await api.startVertexRun({ route, problem: asPlanProblem(problem), model, engine })
      update({ ran: key })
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
  useRunoutLayers(map, done, focus, showSteep)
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
  const setProblem = (p: Partial<VertexProblem>) => update({ problem: { ...problem, ...p } })
  const toggleAspect = (a: string) => {
    const has = problem.aspects.includes(a)
    setProblem({ aspects: ASPECTS.filter((x) => (x === a ? !has : problem.aspects.includes(x))) })
  }

  return (
    <div className="page vx">
      <h1 className="page-title">Vertex</h1>
      <p className="vx-lede">
        Try the avalanche path model on any route, with no trip. Draw or load the route in the Route planner, set one
        avalanche problem and the model here, and run it. Each run takes a few minutes.
      </p>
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
                disabled={e.id === 'avaframe' && !hasAvaFrame}
                onClick={() => update({ engine: e.id })}
              >
                {e.label}
              </button>
            ))}
          </div>
        </header>
        <p className="vx-help">
          {!hasAvaFrame
            ? 'This server has no AvaFrame service, so runs use Flow-Py.'
            : engine === 'avaframe'
              ? 'AvaFrame’s com4FlowPy, with the same settings. It starts paths on every steep slope within 1.5 km of the route, of any aspect, and shows all of their flow, even where it misses the route. No crossings or findings yet.'
              : 'The Flow-Py service the trip check uses: paths from the problem’s aspects, with where the route crosses them.'}
        </p>
      </section>

      <section className="vx-card" aria-labelledby="vx-route">
        <header className="vx-card-head">
          <h2 id="vx-route">Route</h2>
          <a className="btn btn-sm" href={formatRoute({ view: 'route-planner' })}>
            {route ? 'Change it in the Route planner' : 'Draw or load one in the Route planner'}
          </a>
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
        <label className="vx-check">
          <input type="checkbox" checked={showSteep} onChange={(e) => update({ showSteep: e.target.checked })} />
          <i style={{ background: RUNOUT_STEEP }} />
          Show where the route is on a 30°+ slope
        </label>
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
              <p className="callout">The route, the problem, or the settings have changed since this run. Run again to see them.</p>
            )}
            <RunoutFindings runout={done} problem={problem.problem_type} showSteep={showSteep} focus={focus} onShow={show} />
          </div>
        )}
      </section>

      <section className="vx-card" aria-labelledby="vx-problem">
        <header className="vx-card-head">
          <h2 id="vx-problem">Avalanche problem</h2>
        </header>
        <div className="vx-explain">
          <p>The problem decides where paths can start and how far they run:</p>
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
                angle and energy cap under Model settings; only this problem’s are shown.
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
        </div>
        <div className="vx-problem">
          <select aria-label="Problem type" value={problem.problem_type} onChange={(e) => setProblem({ problem_type: e.target.value })}>
            {PROBLEM_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select aria-label="Size" value={problem.size} onChange={(e) => setProblem({ size: e.target.value })}>
            {SIZES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <div className="vx-aspects" role="group" aria-label="Aspects">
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
          <span className="vx-alpha">{problemEffect(problem, model)}</span>
        </div>
      </section>

      <section className="vx-card" aria-labelledby="vx-model">
        <header className="vx-card-head">
          <h2 id="vx-model">Model settings</h2>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => update({ model: defaults })}>
            Reset to defaults
          </button>
        </header>
        <RunoutModelSettings model={model} defaults={defaults} problem={problem} onChange={(m) => update({ model: m })} />
      </section>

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
          ) : !ready ? (
            <span>Pick at least one aspect for the problem.</span>
          ) : done ? (
            <RunoutWorking className="vx-working" startedAt={done.started_at} finishedAt={done.finished_at} />
          ) : (
            <span>Ready to run.</span>
          )}
        </div>
        <button type="button" className="btn btn-accent" onClick={() => void run()} disabled={!ready || starting || pending || off}>
          {starting ? 'Starting…' : pending ? 'Running…' : 'Run the model'}
        </button>
      </div>
    </div>
  )
}
