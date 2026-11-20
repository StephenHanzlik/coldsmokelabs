import { useCallback, useEffect, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { api, isNotFound } from '../api/client'
import { ASPECTS, PROBLEM_TYPES, TERRAIN_EXPOSURES, exposureShort, type AvalancheProblem } from '../api/planForm'
import { formatRoute } from '../api/route'
import { loadPlannerDraft, PLANNER_KEY, savePlannerDraft } from '../api/routePlanner'
import type { RouteGeoJSON, RouteRunout, RunoutModel } from '../api/types'
import RunoutFindings, { RUNOUT_ERRORS } from '../components/RunoutFindings'
import RunoutModelSettings, { DEFAULT_MODEL } from '../components/RunoutModelSettings'
import RunoutWorking from '../components/RunoutWorking'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../map/PickMap'
import TopoMap, { FIT } from '../map/TopoMap'
import { useRouteLayers } from '../map/useRouteLayers'
import { RUNOUT_RED, RUNOUT_STEEP, RUNOUT_TERRAIN, useRunoutLayers } from '../map/useRunoutLayers'

// The Flow-Py playground (#/flowpy-playground), for the accounts that tune
// the avalanche path model (RUNOUT_TUNERS). No trip: the route is the Route
// planner's own (kept in this browser), and the problems, the terrain
// exposure, and every model setting are set here and sent with the run
// (POST /api/runout/playground). The inputs and the last finished run are
// kept in this browser too, so a reload or a trip to the planner keeps them.

const STORE = 'coldsmokelabs.flowpy-playground.v1'
const POLL_MS = 5000

const SIZES = ['D1', 'D1.5', 'D2', 'D2.5', 'D3', 'D3.5', 'D4']

interface PlaygroundProblem {
  problem_type: string
  size: string
  aspects: string[]
}

interface Saved {
  problems: PlaygroundProblem[]
  exposure: string
  model: RunoutModel
  last: RouteRunout | null
  // The inputs the last run was started with (inputKey), to tell when they've changed.
  ran: string
}

const START: Saved = {
  problems: [{ problem_type: 'Persistent slab', size: 'D2', aspects: ['N', 'NE', 'E'] }],
  exposure: 'limited',
  model: DEFAULT_MODEL,
  last: null,
  ran: '',
}

function load(): Saved {
  try {
    const raw = window.localStorage.getItem(STORE)
    if (!raw) return START
    const s = JSON.parse(raw) as Partial<Saved>
    return {
      problems: Array.isArray(s.problems) ? s.problems : START.problems,
      exposure: typeof s.exposure === 'string' ? s.exposure : START.exposure,
      model: { ...DEFAULT_MODEL, ...(s.model ?? {}) },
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
    // Storage full or blocked: the playground still works until the page closes.
  }
}

// As the backend reads it (runout.longRunning): a persistent or deep
// persistent slab, or anything size 3 or larger.
const longRunning = (p: PlaygroundProblem) =>
  p.problem_type.toLowerCase().includes('persistent') || Math.max(0, ...(p.size.match(/\d+(\.\d+)?/g) ?? []).map(Number)) >= 3

// What each terrain exposure flags (backend runout.Findings). Every path is
// run and drawn whatever the exposure; it only judges them.
const RULES = [
  { value: 'avoid', problem: 'Flag', terrain: 'Flag', steep: 'Flag, on any aspect' },
  { value: 'limited', problem: 'Flag', terrain: 'Drawn, not flagged', steep: 'Flag on a problem’s aspects, or at 35° or more' },
  { value: 'committing', problem: 'Warn', terrain: 'Drawn, not flagged', steep: 'Warn on a problem’s aspects only' },
]

// What a problem adds to the run, in a line.
function problemEffect(p: PlaygroundProblem, m: RunoutModel): string {
  if (!p.aspects.length) return 'No aspects: adds no paths.'
  const why = p.problem_type.toLowerCase().includes('persistent') ? p.problem_type.toLowerCase() : `size ${p.size}`
  const alpha = longRunning(p) ? `${m.alpha_long_deg}°, long-running (${why})` : `${m.alpha_short_deg}°`
  return `Paths start on ${p.aspects.join(', ')} slopes and run to ${alpha}.`
}

// The Plan form's shape, with every aspect in one band: the model drops the
// bands, so one is as good as another.
const asPlanProblems = (problems: PlaygroundProblem[]): AvalancheProblem[] =>
  problems.map((p) => ({
    problem_type: p.problem_type,
    size: p.size,
    cells: p.aspects.map((a) => `${a}:ALP`),
    terrain_features: '',
    danger_trend_timing: '',
  }))

// The Red Lady Bowl plan (public/samples), put into the Route planner, for
// trying the playground without drawing a route first.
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

export default function FlowpyPlaygroundPage() {
  const [saved, setSaved] = useState<Saved>(load)
  const { problems, exposure, model } = saved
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
      const r = await api.getRunoutPlayground()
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

  const key = JSON.stringify([route, problems, exposure, model])
  const run = async () => {
    if (!route) return
    setStarting(true)
    setError(null)
    try {
      const r = await api.startRunoutPlayground({ route, problems: asPlanProblems(problems), exposure, model })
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
  useRunoutLayers(map, done, focus)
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
  const planProblems = asPlanProblems(problems)
  const setProblem = (i: number, p: Partial<PlaygroundProblem>) =>
    update({ problems: problems.map((q, j) => (j === i ? { ...q, ...p } : q)) })
  const toggleAspect = (i: number, a: string) => {
    const has = problems[i].aspects.includes(a)
    setProblem(i, { aspects: ASPECTS.filter((x) => (x === a ? !has : problems[i].aspects.includes(x))) })
  }

  return (
    <div className="page fp">
      <h1 className="page-title">Flowpy Playground</h1>
      <p className="fp-lede">
        Try the avalanche path model on any route, with no trip. Draw or load the route in the Route planner, set the problems
        and the model here, and run it. Each run takes a few minutes.
      </p>
      {off && (
        <p className="callout callout-error" role="alert">
          The server has no Flow-Py service, or this account can’t tune the model.
        </p>
      )}

      <section className="fp-card" aria-labelledby="fp-route">
        <header className="fp-card-head">
          <h2 id="fp-route">Route</h2>
          <a className="btn btn-sm" href={formatRoute({ view: 'route-planner' })}>
            {route ? 'Change it in the Route planner' : 'Draw or load one in the Route planner'}
          </a>
        </header>
        <TopoMap
          className="fp-map"
          label="Playground map"
          view={bounds ? { bounds } : { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM }}
          cooperative
          onReady={setMap}
          fit={FIT}
          veil={route ? null : { label: 'No route yet' }}
        />
        {!route && (
          <p className="fp-help fp-sample">
            The playground uses the Route planner’s route, kept in this browser.{' '}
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
          <div className="fp-results">
            {saved.ran !== key && (
              <p className="callout">The route, problems, exposure, or settings have changed since this run. Run again to see them.</p>
            )}
            <RunoutFindings runout={done} problems={planProblems} focus={focus} onShow={show} />
          </div>
        )}
      </section>

      <section className="fp-card" aria-labelledby="fp-problems">
        <header className="fp-card-head">
          <h2 id="fp-problems">Avalanche problems</h2>
        </header>
        <div className="fp-explain">
          <p>Each problem decides where paths can start and how far they run. The map draws two kinds of path:</p>
          <ul>
            <li>
              <i style={{ background: RUNOUT_RED }} />
              <span>
                <strong>A problem’s paths</strong> start only on slopes facing its aspects. A persistent or deep persistent
                slab, or any size 3 or larger, runs to the long-running alpha; the rest run to the other alpha. A lower
                alpha runs farther. Two problems with the same aspects and alpha share one run.{' '}
                <em>Run and drawn under every terrain exposure; flagged under all three (a warning under Committing).</em>
              </span>
            </li>
            <li>
              <i style={{ background: RUNOUT_TERRAIN }} />
              <span>
                <strong>Other steep terrain</strong> is always run as well, on every aspect at the other alpha, so a
                route with no problems still shows its paths.{' '}
                <em>Run and drawn under every terrain exposure; flagged only under No avalanche terrain.</em>
              </span>
            </li>
          </ul>
          <p>
            Elevation bands aren’t used yet, so a problem covers its aspects at every elevation. A problem with no aspects
            adds nothing. The terrain exposure below never changes what is run or drawn, only what is flagged.
          </p>
        </div>
        <ol className="fp-problems">
          {problems.map((p, i) => (
            <li key={i} className="fp-problem">
              <select aria-label="Problem type" value={p.problem_type} onChange={(e) => setProblem(i, { problem_type: e.target.value })}>
                {PROBLEM_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select aria-label="Size" value={p.size} onChange={(e) => setProblem(i, { size: e.target.value })}>
                {SIZES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <div className="fp-aspects" role="group" aria-label="Aspects">
                {ASPECTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={p.aspects.includes(a) ? 'is-on' : ''}
                    aria-pressed={p.aspects.includes(a)}
                    onClick={() => toggleAspect(i, a)}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <span className={`fp-alpha${longRunning(p) ? ' is-long' : ''}`}>{problemEffect(p, model)}</span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => update({ problems: problems.filter((_, j) => j !== i) })}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => update({ problems: [...problems, { problem_type: 'Wind slab', size: 'D1.5', aspects: [] }] })}
        >
          Add a problem
        </button>

        <h3 className="fp-sub">Terrain exposure</h3>
        <p className="fp-help">The same paths are run and drawn for each. It decides only what the findings flag.</p>
        <div className="chip-row" role="radiogroup" aria-label="Terrain exposure">
          {TERRAIN_EXPOSURES.map((m) => (
            <label key={m.value} className="chip-radio">
              <input type="radio" name="fp-exposure" checked={exposure === m.value} onChange={() => update({ exposure: m.value })} />
              <span>{m.short}</span>
            </label>
          ))}
        </div>
        <table className="fp-rules">
          <caption>What each terrain exposure flags</caption>
          <thead>
            <tr>
              <th scope="col">Terrain exposure</th>
              <th scope="col">
                <i style={{ background: RUNOUT_RED }} /> A problem’s paths
              </th>
              <th scope="col">
                <i style={{ background: RUNOUT_TERRAIN }} /> Other steep terrain
              </th>
              <th scope="col">
                <i className="fp-rules-line" style={{ background: RUNOUT_STEEP }} /> Route on a 30°+ slope
              </th>
            </tr>
          </thead>
          <tbody>
            {RULES.map((r) => (
              <tr key={r.value} className={exposure === r.value ? 'is-on' : ''}>
                <th scope="row">{exposureShort(r.value)}</th>
                <td>{r.problem}</td>
                <td>{r.terrain}</td>
                <td>{r.steep}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="fp-card" aria-labelledby="fp-model">
        <header className="fp-card-head">
          <h2 id="fp-model">Model settings</h2>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => update({ model: defaults })}>
            Reset to defaults
          </button>
        </header>
        <RunoutModelSettings model={model} defaults={defaults} onChange={(m) => update({ model: m })} />
      </section>

      <div className="fp-runbar">
        <div className="fp-runbar-status">
          {pending ? (
            <RunoutWorking className="fp-working" startedAt={runout?.started_at ?? null} />
          ) : error ? (
            <span className="fp-error" role="alert">{error}</span>
          ) : runout?.status === 'failed' ? (
            <span className="fp-error" role="alert">{RUNOUT_ERRORS[runout.error ?? 'failed'] ?? RUNOUT_ERRORS.failed}</span>
          ) : !route ? (
            <span>Add a route in the Route planner first.</span>
          ) : done ? (
            <RunoutWorking className="fp-working" startedAt={done.started_at} finishedAt={done.finished_at} />
          ) : (
            <span>Ready to run.</span>
          )}
        </div>
        <button type="button" className="btn btn-accent" onClick={() => void run()} disabled={!route || starting || pending || off}>
          {starting ? 'Starting…' : pending ? 'Running…' : 'Run the model'}
        </button>
      </div>
    </div>
  )
}
