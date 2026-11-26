import { useEffect, useMemo, useRef, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { useUser } from '../api/auth'
import { ASPECTS, PROBLEM_TYPES } from '../api/planForm'
import { navigate } from '../api/route'
import { readSnowPilot, SNOWPILOT_ACCEPT } from '../api/snowpilotImport'
import {
  D_SIZES,
  DFA_RANGES,
  ENGINE_LABEL,
  ENGINES,
  FLOW_RANGES,
  SAVED_PITS,
  START_SLOPE,
  SWEEP_SIZE,
  TRIGGERS,
  WEAK_LAYERS,
  ZONES,
  axisFor,
  defaultParams,
  fmt,
  newEvent,
  nextRunCode,
  observedOf,
  paramsKey,
  paramsLabel,
  pct,
  scoreRun,
  scoredRuns,
  signedM,
  knownMask,
  startMask,
  sweepInputs,
  sweepState,
  SWEEP_COUNTS,
  SWEEP_HOURS,
  type StartMask,
  type AvEvent,
  type Engine,
  type ObserverStore,
  type Params,
  type Ring,
  type ScoredRun,
  allEvents,
} from '../api/observer'
import { formatTripDay } from '../api/format'
import TopoMap, { FIT } from '../map/TopoMap'
import { pointElevation } from '../map/terrainElevation'
import { OBS_COLOR, REL_COLOR, SIM_COLOR, useObserverLayers, usePolygonTool, type PolyKind, type PolyTool } from '../map/useObserverLayers'
import type { StoreUpdate } from './ObserverPage'

// The Workbench: one avalanche event at a time. The map holds its two
// outlines (REL, the release, and OBS, the observed runout) and the run
// being looked at, with the fit between OBS and the run drawn under them
// and read out in the HUD. The drawer beside it walks through the event
// (what happened and the snowpack), the model (an engine and its settings,
// run at once), and the runs tried on it, best first. Every run is saved to
// the event; a click on one shows it and loads its settings to start from.

const LAST = 'coldsmokelabs.observer.last'
const RUN_MS: Record<Engine, number> = { com4flowpy: 1100, com1dfa: 2600 }
const REAL_TIME: Record<Engine, string> = { com4flowpy: 'about 2 minutes', com1dfa: 'about 10 minutes' }
const SWEEP_MS = 6000

type DrawerTab = 'event' | 'model' | 'runs'

const readLast = () => {
  try {
    return window.localStorage.getItem(LAST)
  } catch {
    return null
  }
}

function boundsOf(ev: AvEvent): LngLatBoundsLike | null {
  const pts = [...(ev.obs ?? []), ...(ev.rel ?? []), ...((ev.line ?? []).map((p) => [p[0], p[1]]) as Ring)]
  if (!pts.length) return null
  const lons = pts.map((p) => p[0])
  const lats = pts.map((p) => p[1])
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ]
}

function SweepDialog({ ev, at, stale, onRun, onClose }: { ev: AvEvent; at: string | null; stale: boolean; onRun: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  const when = at ? formatTripDay(at.slice(0, 10)) : null
  return (
    <dialog
      ref={ref}
      className="zone-warning ob-sweep-dialog"
      aria-labelledby="ob-sweep-title"
      aria-describedby="ob-sweep-text"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <h2 id="ob-sweep-title">Run the sweep on {ev.code}?</h2>
      <div id="ob-sweep-text" className="ob-sweep-text">
        <p>
          The sweep runs every set in the shared grid on this event, each from REL as drawn: {SWEEP_COUNTS.com4flowpy} com4FlowPy
          sets (alpha 16° to 32°, exponent 4 to 12) and {SWEEP_COUNTS.com1dfa} com1DFA sets (mu 0.10 to 0.45, xsi 500 to 4,000),{' '}
          {SWEEP_SIZE} runs in all.
        </p>
        <p>
          Every event runs the same sets, so the sweep is what lets this event count toward its size class in the Dataset. Your
          tests aren’t touched. The new sweep replaces the last one.
        </p>
        <p>
          It’s expensive: about {SWEEP_HOURS} hours of compute on one core with the real engines. It runs in the background.
        </p>
        <p className="ob-sweep-need">
          {!at
            ? 'This event hasn’t been swept yet.'
            : stale
              ? `The outlines or the snowpack have changed since the last sweep, on ${when}.`
              : `Nothing the sweep reads has changed since the last one, on ${when}, so the results would be the same.`}
        </p>
      </div>
      <div className="btn-row">
        <button type="button" className="btn btn-quiet" onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            onRun()
            ref.current?.close()
          }}
        >
          Run the sweep
        </button>
      </div>
    </dialog>
  )
}

const sameParams = (a: Params, b: Params) => a.engine === b.engine && paramsKey(a) === paramsKey(b)

/** A path that doesn't fall at least 30 m from the release to the runout's far end: the outlines are the wrong way round. */
const runsUphill = (ev: AvEvent) => !!ev.line && ev.line[0][2] - Math.min(...ev.line.map((p) => p[2])) < 30

// ---------------------------------------------------------------------------

function NumberField({
  id,
  label,
  unit,
  min,
  max,
  step,
  value,
  def,
  disabled,
  onChange,
}: {
  id: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
  def: number | null
  disabled?: boolean
  onChange: (v: number) => void
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((t) => (Number(t) === value ? t : String(value))), [value])
  const out = !(Number(text) >= min && Number(text) <= max)
  const isDefault = def !== null && Math.abs(value - def) < step / 2
  return (
    <div className={`rm-field${disabled ? ' is-disabled' : ''}`}>
      <div className="rm-field-top">
        <label className="rm-label" htmlFor={id}>
          {label}
        </label>
        {def !== null && <span className={`rm-tag ${isDefault ? 'is-default' : 'dfa-changed'}`}>{isDefault ? 'Default' : `Default ${def}`}</span>}
        <span className="rm-num">
          <input
            id={id}
            className="input"
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={text}
            disabled={disabled}
            aria-invalid={out}
            onChange={(e) => {
              setText(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() !== '' && n >= min && n <= max) onChange(n)
            }}
          />
          {unit && <span className="rm-unit">{unit}</span>}
        </span>
      </div>
      <input
        className="dfa-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${value} ${unit}`.trim()}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="rm-help">
        From {min} to {max}
        {unit ? ` ${unit}` : ''}.
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------

function FitHud({ ev, run, fit, changed }: { ev: AvEvent; run: ScoredRun | null; fit: ReturnType<typeof scoreRun>; changed: boolean }) {
  const obs = observedOf(ev)
  if (!ev.obs || !ev.rel)
    return (
      <div className="ob-hud is-empty" role="status">
        <p>Draw the release and the observed runout to score runs against them.</p>
      </div>
    )
  if (!ev.line)
    return (
      <div className="ob-hud is-empty" role="status">
        <p>Reading the terrain along the path…</p>
      </div>
    )
  if (runsUphill(ev))
    return (
      <div className="ob-hud is-empty" role="status">
        <p>The runout doesn’t fall away from the release. Redraw OBS downhill of REL.</p>
      </div>
    )
  if (!run || !fit)
    return (
      <div className="ob-hud is-empty" role="status">
        <p>No runs yet. Set the model and run a test.</p>
      </div>
    )
  const s = fit.score
  const over = s.dl_m > 0
  return (
    <section className="ob-hud" aria-label="Fit of the run shown">
      <header className="ob-hud-head">
        <span className="mono">{run.code}</span>
        <span>
          {ENGINE_LABEL[run.params.engine]}
          {run.params.release ? ' · from start cells' : ''}
        </span>
      </header>
      <dl className="ob-hud-figs">
        <div className="ob-hud-iou">
          <dt>Overlap (IoU)</dt>
          <dd>{pct(s.iou)}</dd>
        </div>
        <div>
          <dt>Toe error ΔL</dt>
          <dd>
            {signedM(s.dl_m)} <small>{Math.abs(s.dl_m) < 5 ? 'on the toe' : over ? 'overshoot' : 'short'}</small>
          </dd>
        </div>
        <div>
          <dt>Alpha at the toe</dt>
          <dd>
            {fmt(s.alpha_deg, 1)}° {obs && <small>observed {fmt(obs.alpha_deg, 1)}°</small>}
          </dd>
        </div>
        {run.params.engine === 'com1dfa' && s.v_max !== undefined && (
          <div>
            <dt>Peak speed · pressure</dt>
            <dd>
              {Math.round(s.v_max)} m/s · {Math.round(s.p_max ?? 0)} kPa
            </dd>
          </div>
        )}
      </dl>
      {changed && <p className="ob-hud-note">The model’s settings differ from this run. Run a test to score them.</p>}
    </section>
  )
}

// ---------------------------------------------------------------------------

type SortKey = 'iou' | 'dl' | 'code' | 'at'

function RunsTable({
  runs,
  selected,
  best,
  me,
  onPick,
  onBest,
  ev,
}: {
  runs: ScoredRun[]
  selected: string | null
  best: string | undefined
  me: string
  onPick: (r: ScoredRun) => void
  onBest: (r: ScoredRun) => void
  ev: AvEvent
}) {
  const [show, setShow] = useState<'all' | 'adhoc' | 'sweep'>('all')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'iou', desc: true })
  const shown = runs.filter((r) => show === 'all' || r.source === show)
  const val = (r: ScoredRun) => (sort.key === 'iou' ? r.score.iou : sort.key === 'dl' ? Math.abs(r.score.dl_m) : sort.key === 'at' ? Date.parse(r.at) : r.code)
  const sorted = [...shown].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    const c = typeof x === 'string' ? x.localeCompare(String(y)) : (x as number) - (y as number)
    return sort.desc ? -c : c
  })
  // The best-fit mark stays at the top, so it's never lost in the sweep.
  const pinned = sorted.filter((r) => r.id === best)
  const rows = [...pinned, ...sorted.filter((r) => r.id !== best)]
  const counts = { all: runs.length, adhoc: runs.filter((r) => r.source === 'adhoc').length, sweep: runs.filter((r) => r.source === 'sweep').length }
  const head = (key: SortKey, label: string, cls = '') => (
    <th className={cls} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button type="button" onClick={() => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'iou' || key === 'at' }))}>
        {label}
        {sort.key === key && (
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className={`ob-sort${sort.desc ? '' : ' is-up'}`}>
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
    </th>
  )
  return (
    <div className="ob-runs">
      <div className="filter-chips" role="group" aria-label="Show runs">
        {(
          [
            ['all', 'All'],
            ['adhoc', 'Tests'],
            ['sweep', 'Sweep'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" className="filter-chip" aria-pressed={show === k} onClick={() => setShow(k)}>
            {label} <span className="filter-chip-n">{counts[k]}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="ob-empty">No runs yet. Run a test, or queue the sweep.</p>
      ) : (
        <div className="ob-runs-scroll" tabIndex={0} aria-label="Runs on this event">
          <table className="table ob-table">
            <thead>
              <tr>
                <th className="ob-col-star">
                  <span className="sr-only">Best fit</span>
                </th>
                {head('code', 'Run')}
                <th>Settings</th>
                {head('iou', 'IoU', 'ob-num')}
                {head('dl', 'ΔL', 'ob-num')}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const on = r.id === selected
                return (
                  <tr key={r.id} className={on ? 'is-on' : ''} aria-selected={on} onClick={() => onPick(r)}>
                    <td className="ob-col-star">
                      <button
                        type="button"
                        className={`ob-star${r.id === best ? ' is-on' : ''}`}
                        aria-pressed={r.id === best}
                        aria-label={r.id === best ? `${r.code} is the best fit. Unmark it` : `Mark ${r.code} as the best fit`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onBest(r)
                        }}
                      >
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <path d="M8 1.6l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.2l-3.9 2.2.9-4.3-3.3-3 4.4-.5z" />
                        </svg>
                      </button>
                    </td>
                    <td>
                      <button type="button" className="ob-run-code mono" onClick={() => onPick(r)}>
                        {r.code}
                      </button>
                      <span className="ob-run-by">{r.source === 'sweep' ? 'Sweep' : r.by === me ? 'You' : r.by}</span>
                    </td>
                    <td>
                      <span className="ob-run-engine">{ENGINE_LABEL[r.params.engine]}</span>
                      <span className="ob-run-params">{paramsLabel(r.params, ev)}</span>
                    </td>
                    <td className="ob-num">{pct(r.score.iou)}</td>
                    <td className="ob-num">{signedM(r.score.dl_m)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

export default function ObserverWorkbench({
  store,
  update,
  events,
  eventId,
}: {
  store: ObserverStore
  update: StoreUpdate
  events: AvEvent[]
  eventId?: string
}) {
  const me = useUser().username
  const ev = events.find((e) => e.id === eventId) ?? events.find((e) => e.id === readLast()) ?? events[0]
  useEffect(() => {
    try {
      window.localStorage.setItem(LAST, ev.id)
    } catch {
      // Not remembered; the Workbench opens on the first event next time.
    }
  }, [ev.id])

  const [drawerTab, setDrawerTab] = useState<DrawerTab>('model')
  const [collapsed, setCollapsed] = useState(false)
  const [kind, setKind] = useState<PolyKind>('obs')
  const [tool, setTool] = useState<PolyTool>(null)
  const [paramsBy, setParamsBy] = useState<Record<string, Params>>({})
  const [selectedBy, setSelectedBy] = useState<Record<string, string>>({})
  const [showFit, setShowFit] = useState(true)
  const [showSim, setShowSim] = useState(true)
  const [job, setJob] = useState<{ eventId: string; engine: Engine; started: number } | null>(null)
  const [sweep, setSweep] = useState<{ eventId: string; started: number; done: number } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [terrainError, setTerrainError] = useState<string | null>(null)
  const [showMask, setShowMask] = useState(false)

  // Vertex's start cells around the release, read from the terrain once per outline.
  const [mask, setMask] = useState<{ rel: Ring; mask: StartMask | null; error: boolean } | null>(null)
  const curMask = mask && ev.rel && mask.rel === ev.rel ? mask : null
  useEffect(() => {
    const rel = ev.rel
    if (!rel) return
    const known = knownMask(rel)
    if (known) {
      setMask({ rel, mask: known, error: false })
      return
    }
    let live = true
    setMask({ rel, mask: null, error: false })
    startMask(rel).then(
      (m) => live && setMask({ rel, mask: m, error: false }),
      () => live && setMask({ rel, mask: null, error: true }),
    )
    return () => {
      live = false
    }
  }, [ev.rel])
  const startCells = curMask?.mask ?? null

  const runs = useMemo(() => scoredRuns(ev, store), [ev, store])
  const best = store.best[ev.id]
  // The run shown: the one picked, else the best-fit mark, else the newest test, else the sweep's best.
  const shown =
    runs.find((r) => r.id === selectedBy[ev.id]) ??
    runs.find((r) => r.id === best) ??
    [...runs].filter((r) => r.source === 'adhoc').sort((a, b) => b.at.localeCompare(a.at))[0] ??
    [...runs].sort((a, b) => b.score.iou - a.score.iou)[0] ??
    null
  const params = paramsBy[ev.id] ?? shown?.params ?? defaultParams(ev.size)
  const defaults = defaultParams(ev.size)
  const setParams = (p: Params) => setParamsBy((m) => ({ ...m, [ev.id]: p }))
  const fit = useMemo(() => (shown && ev.obs && ev.line ? scoreRun(ev, shown.params) : null), [ev, shown])
  const changed = !!shown && !sameParams(params, shown.params)

  // Leaving an event ends any drawing on it; a new event starts on drawing its release.
  const startTool = useRef<PolyTool>(null)
  useEffect(() => {
    setTool(startTool.current)
    startTool.current = null
    setNotice(null)
  }, [ev.id])

  // --- Editing the event ---
  const patchEvent = (patch: Partial<AvEvent>) =>
    update((s) =>
      ev.sample
        ? { ...s, edits: { ...s.edits, [ev.id]: { ...(s.edits[ev.id] ?? {}), ...patch } } }
        : { ...s, events: s.events.map((e) => (e.id === ev.id ? { ...e, ...patch } : e)) },
    )

  const onOutline = (k: PolyKind, ring: Ring) => {
    // An event drawn here gets its path again from its new outlines; a sample keeps its fall line.
    patchEvent(ev.sample ? { [k]: ring } : { [k]: ring, line: null })
    // A release drawn on an event with no runout goes straight on to drawing the runout.
    if (k === 'rel' && !ev.obs) {
      setKind('obs')
      setTool({ kind: 'obs', mode: 'draw' })
    } else setTool((t) => (t?.mode === 'draw' ? null : t))
  }

  // A hand-drawn event's path: from its release through its runout, on the terrain.
  const reading = useRef<string | null>(null)
  useEffect(() => {
    if (ev.sample || !ev.rel || !ev.obs || ev.line) return
    const key = `${ev.id}:${ev.rel.length}:${ev.obs.length}:${ev.obs[1]?.join(',')}`
    if (reading.current === key) return
    reading.current = key
    setTerrainError(null)
    const axis = axisFor(ev.rel, ev.obs)
    Promise.all(axis.map((p) => pointElevation(p[0], p[1])))
      .then((zs) => {
        if (zs.some((z) => z === null)) throw new Error('missing')
        const line = axis.map((p, i) => [p[0], p[1], zs[i] as number] as [number, number, number])
        update((s) => ({ ...s, events: s.events.map((e) => (e.id === ev.id ? { ...e, line, crown_ft: Math.round(line[0][2] * 3.28084) } : e)) }))
      })
      .catch(() => setTerrainError('The terrain along the path didn’t load. Redraw an outline to try again.'))
  }, [ev, update])

  // --- Runs ---
  const ready = !!ev.obs && !!ev.line && !runsUphill(ev)
  const running = job?.eventId === ev.id
  const runTest = () => {
    if (!ready || job) return
    const engine = params.engine
    const id = `${ev.id}-${Date.now().toString(36)}`
    const code = nextRunCode(ev, store)
    setJob({ eventId: ev.id, engine, started: Date.now() })
    setNotice(null)
    window.setTimeout(() => {
      update((s) => ({ ...s, runs: [...s.runs, { id, event_id: ev.id, source: 'adhoc', by: me, at: new Date().toISOString(), params }] }))
      setSelectedBy((m) => ({ ...m, [ev.id]: id }))
      setJob(null)
      setNotice(`Saved as ${code} to this event’s runs.`)
    }, RUN_MS[engine])
  }

  useEffect(() => {
    if (!sweep) return
    const t = window.setInterval(() => {
      const done = Math.min(SWEEP_SIZE, Math.round(((Date.now() - sweep.started) / SWEEP_MS) * SWEEP_SIZE))
      if (done >= SWEEP_SIZE) {
        window.clearInterval(t)
        update((s) => {
          const e = allEvents(s).find((x) => x.id === sweep.eventId)
          return {
            ...s,
            swept: { ...s.swept, [sweep.eventId]: new Date().toISOString() },
            sweptInputs: e ? { ...s.sweptInputs, [sweep.eventId]: sweepInputs(e) } : s.sweptInputs,
          }
        })
        setSweep(null)
        setNotice(`The sweep finished: ${SWEEP_SIZE} runs added.`)
      } else setSweep((w) => (w ? { ...w, done } : w))
    }, 200)
    return () => window.clearInterval(t)
  }, [sweep?.eventId, sweep?.started, update])
  const queueSweep = () => {
    if (!ready || sweep) return
    setSweep({ eventId: ev.id, started: Date.now(), done: 0 })
    setNotice(null)
  }
  const swept = sweepState(ev, store)
  const [confirmSweep, setConfirmSweep] = useState(false)

  const pick = (r: ScoredRun) => {
    setSelectedBy((m) => ({ ...m, [ev.id]: r.id }))
    setParams(r.params)
    setNotice(null)
  }
  const markBest = (r: ScoredRun) =>
    update((s) => {
      const bestMap = { ...s.best }
      if (bestMap[ev.id] === r.id) delete bestMap[ev.id]
      else bestMap[ev.id] = r.id
      return { ...s, best: bestMap }
    })

  // --- Map ---
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const bounds = boundsOf(ev)
  // The bounds the event opened with: a resize refits to these, not to an outline being drawn.
  const openBounds = useMemo(() => bounds, [ev.id])
  // Fit when an event opens, never while its outlines are drawn, so the map holds still under the pen.
  const fitted = useRef<string | null>(null)
  useEffect(() => {
    if (!map || fitted.current === ev.id) return
    fitted.current = ev.id
    if (bounds) map.fitBounds(bounds, { ...FIT, padding: { ...FIT.padding, bottom: 150, left: 40 }, duration: 0 })
  }, [map, ev.id])
  useObserverLayers(map, {
    rel: ev.rel,
    obs: ev.obs,
    sim: fit?.sim.ring ?? null,
    grid: fit?.grid ?? null,
    showFit,
    showSim,
    showRel: true,
    showObs: true,
    mask: startCells?.grid ?? null,
    showMask,
  })
  usePolygonTool(map, tool, kind === 'rel' ? ev.rel : ev.obs, onOutline)
  // Resize the map when the drawer folds or opens.
  useEffect(() => {
    if (!map) return
    const t = window.setTimeout(() => map.resize(), 0)
    return () => window.clearTimeout(t)
  }, [map, collapsed])

  const ring = kind === 'rel' ? ev.rel : ev.obs
  const kindName = kind === 'rel' ? 'release' : 'observed runout'
  const hint =
    tool?.mode === 'draw'
      ? 'Click to add corners. Click the first corner, double-click, or press Enter to close it. Escape takes back a corner.'
      : tool?.mode === 'edit'
        ? 'Drag a handle to reshape the outline. The corners near it follow.'
        : kind === 'rel'
          ? 'REL: where the slab broke away, from the crown to the flanks and the stauchwall.'
          : 'OBS: everything the avalanche covered, from the crown down to the toe of the debris.'

  // --- Event tab helpers ---
  const obs = observedOf(ev)
  const [pitNote, setPitNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const importPit = async (file: File) => {
    try {
      const pit = readSnowPilot(await file.text())
      const depth = Number(pit.draft.snowDepth)
      const layers = [...pit.draft.layers].sort((a, b) => a.bottom - b.bottom)
      const i = layers.findIndex((l) => l.concern)
      const patch: Partial<AvEvent> = { snowpit: pit.name || file.name }
      if (i >= 0 && depth > 0) {
        const top = layers[i + 1]?.bottom ?? depth
        patch.slab_cm = Math.round(depth - top)
        const g = layers[i].grain_form.slice(0, 2)
        if (WEAK_LAYERS.some((w) => w.code === g)) patch.weak_layer = g
      }
      patchEvent(patch)
      setPitNote(
        i >= 0 ? `Read ${pit.format}: the slab and weak layer come from its layer of concern.` : `Read ${pit.format}. It marks no layer of concern, so set the slab by hand.`,
      )
    } catch {
      setPitNote('That file isn’t a SnowPilot pit (CAAML or SnowPilot XML).')
    }
  }

  const logNew = () => {
    const e = newEvent(store)
    update((s) => ({ ...s, events: [...s.events, e] }))
    navigate({ view: 'observer', tab: 'workbench', eventId: e.id })
    setDrawerTab('event')
    setKind('rel')
    startTool.current = { kind: 'rel', mode: 'draw' }
  }
  const edited = ev.sample && !!store.edits[ev.id]

  const status = running ? (
    <span className="ob-working" role="status">
      <i aria-hidden="true" /> Running {ENGINE_LABEL[job!.engine]}… A real run takes {REAL_TIME[job!.engine]}.
    </span>
  ) : sweep && sweep.eventId === ev.id ? (
    <span className="ob-working" role="status">
      <i aria-hidden="true" /> Sweep: {sweep.done} of {SWEEP_SIZE} runs. Keep working; it runs in the background.
    </span>
  ) : notice ? (
    <span className="ob-saved" role="status">
      {notice}
    </span>
  ) : !ev.rel || !ev.obs ? (
    <span>Draw the release and the observed runout first.</span>
  ) : !ev.line ? (
    <span>{terrainError ?? 'Reading the terrain along the path…'}</span>
  ) : runsUphill(ev) ? (
    <span>The runout climbs from the release. Redraw it below the release to run tests.</span>
  ) : (
    <span>Each test is saved to this event’s runs.</span>
  )

  return (
    <div className="ob-wb">
      <div className="ob-eventbar">
        <label className="sr-only" htmlFor="ob-event">
          Event
        </label>
        <select id="ob-event" className="input ob-event-select" value={ev.id} onChange={(e) => navigate({ view: 'observer', tab: 'workbench', eventId: e.target.value })}>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.code} · {e.place} · {e.size}
            </option>
          ))}
        </select>
        <p className="ob-eventbar-meta">
          <span>{formatTripDay(ev.date)}</span>
          <span>{ev.zone}</span>
          <span>
            {ev.size} {ev.problem.toLowerCase()}
          </span>
          <span>{ev.aspect}</span>
          <span>{ev.crown_ft ? `${ev.crown_ft.toLocaleString()} ft crown` : 'No crown yet'}</span>
          <span>{ev.observer === me ? 'Logged by you' : `Logged by ${ev.observer}`}</span>
        </p>
        <button type="button" className="btn btn-sm" onClick={logNew}>
          Log a new event
        </button>
      </div>

      <div className={`ob-frame${collapsed ? ' is-collapsed' : ''}`}>
        <div className="ob-mapcol">
          <div className="planner-tools ob-tools">
            <div className="segmented segmented-sm" role="radiogroup" aria-label="Outline">
              {(
                [
                  ['rel', 'REL', 'Release'],
                  ['obs', 'OBS', 'Observed runout'],
                ] as const
              ).map(([k, code, name]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => {
                    setKind(k)
                    setTool(null)
                  }}
                >
                  <i className={`ob-key ob-key-${k}`} aria-hidden="true" />
                  <span className="mono">{code}</span> {name}
                </button>
              ))}
            </div>
            <p className="planner-tool-hint">{hint}</p>
            <div className="planner-tool-links">
              {tool?.mode === 'draw' ? (
                <button type="button" className="link-btn" onClick={() => setTool(null)}>
                  Cancel
                </button>
              ) : !ring ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setTool({ kind, mode: 'draw' })}>
                  Draw the {kindName}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="link-btn"
                    aria-pressed={tool?.mode === 'edit'}
                    onClick={() => setTool(tool?.mode === 'edit' ? null : { kind, mode: 'edit' })}
                  >
                    {tool?.mode === 'edit' ? 'Done' : 'Reshape'}
                  </button>
                  <button type="button" className="link-btn" onClick={() => setTool({ kind, mode: 'draw' })}>
                    Redraw
                  </button>
                </>
              )}
              {edited && !tool && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() =>
                    update((s) => {
                      const edits = { ...s.edits }
                      delete edits[ev.id]
                      return { ...s, edits }
                    })
                  }
                >
                  Restore the outlines
                </button>
              )}
              {collapsed && (
                <button type="button" className="link-btn" onClick={() => setCollapsed(false)}>
                  Show the panel
                </button>
              )}
            </div>
          </div>
          <div className="ob-mapwrap">
            <TopoMap
              className="ob-map"
              label="Workbench map"
              view={openBounds ? { bounds: openBounds } : { center: [-105.78, 39.8], zoom: 13 }}
              cooperative
              onReady={setMap}
              fit={{ ...FIT, padding: { ...FIT.padding, bottom: 150, left: 40 } }}
              toggles={[
                { label: 'Fit', pressed: showFit && showSim, onToggle: () => setShowFit((v) => !v) },
                { label: 'Run', pressed: showSim, onToggle: () => setShowSim((v) => !v) },
                { label: 'Start cells', pressed: showMask, onToggle: () => setShowMask((v) => !v) },
              ]}
            />
            <FitHud ev={ev} run={shown} fit={fit} changed={changed} />
          </div>
          <ul className="ob-legend" aria-label="Map key">
            <li>
              <i className="ob-key ob-key-rel" aria-hidden="true" /> Release (REL)
            </li>
            <li>
              <i className="ob-key ob-key-obs" aria-hidden="true" /> Observed runout (OBS)
            </li>
            <li>
              <i className="ob-key ob-key-sim" aria-hidden="true" /> Run
            </li>
            <li>
              <i className="ob-sq" style={{ background: 'rgba(28,31,34,0.36)' }} aria-hidden="true" /> Both
            </li>
            <li>
              <i className="ob-sq" style={{ background: 'rgba(47,106,163,0.47)' }} aria-hidden="true" /> Missed
            </li>
            <li>
              <i className="ob-sq" style={{ background: 'rgba(239,138,20,0.51)' }} aria-hidden="true" /> Overshot
            </li>
            {showMask && (
              <li>
                <i className="ob-sq ob-sq-stipple" aria-hidden="true" /> Start cells ({START_SLOPE.min}° to {START_SLOPE.max}°)
              </li>
            )}
          </ul>
        </div>

        {!collapsed && (
          <aside className="ob-drawer" aria-label="Event, model, and runs">
            <div className="ob-drawer-head">
              <div className="segmented segmented-sm ob-steps" role="tablist" aria-label="Steps">
                {(
                  [
                    ['event', '01', 'Event'],
                    ['model', '02', 'Model'],
                    ['runs', '03', 'Runs'],
                  ] as const
                ).map(([k, n, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={drawerTab === k} onClick={() => setDrawerTab(k)}>
                    <span className="mono ob-step-n">{n}</span> {label}
                    {k === 'runs' && <span className="ob-step-count">{runs.length}</span>}
                  </button>
                ))}
              </div>
              <button type="button" className="ob-fold" aria-label="Fold the panel" title="Fold the panel" onClick={() => setCollapsed(true)}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            <div className="ob-drawer-body">
              {drawerTab === 'event' && (
                <div className="ob-form">
                  <h3 className="subhead ob-group">The event</h3>
                  <div className="ob-grid">
                    <label className="field ob-span">
                      <span className="field-label">Place</span>
                      <input className="input" value={ev.place} onChange={(e) => patchEvent({ place: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="field-label">Date</span>
                      <input className="input" type="date" value={ev.date} onChange={(e) => patchEvent({ date: e.target.value })} />
                    </label>
                    <label className="field">
                      <span className="field-label">Forecast zone</span>
                      <select className="input" value={ev.zone} onChange={(e) => patchEvent({ zone: e.target.value })}>
                        {ZONES.map((z) => (
                          <option key={z}>{z}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Problem</span>
                      <select className="input" value={ev.problem} onChange={(e) => patchEvent({ problem: e.target.value })}>
                        {PROBLEM_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Destructive size</span>
                      <select className="input" value={ev.size} onChange={(e) => patchEvent({ size: e.target.value })}>
                        {D_SIZES.map((d) => (
                          <option key={d}>{d}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Trigger</span>
                      <select className="input" value={ev.trigger} onChange={(e) => patchEvent({ trigger: e.target.value })}>
                        {TRIGGERS.map((t) => (
                          <option key={t.code} value={t.code}>
                            {t.code} · {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">Aspect</span>
                      <select className="input" value={ev.aspect} onChange={(e) => patchEvent({ aspect: e.target.value })}>
                        {ASPECTS.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <h3 className="subhead ob-group">Snowpack</h3>
                  <div className="ob-grid">
                    <label className="field">
                      <span className="field-label">Slab thickness</span>
                      <span className="ob-unit-input">
                        <input className="input" type="number" min={5} max={400} value={ev.slab_cm} onChange={(e) => patchEvent({ slab_cm: Number(e.target.value) || 0 })} />
                        <span>cm</span>
                      </span>
                    </label>
                    <label className="field">
                      <span className="field-label">Slab density</span>
                      <span className="ob-unit-input">
                        <input className="input" type="number" min={50} max={600} step={10} value={ev.density} onChange={(e) => patchEvent({ density: Number(e.target.value) || 0 })} />
                        <span>kg/m³</span>
                      </span>
                    </label>
                    <label className="field">
                      <span className="field-label">Weak layer</span>
                      <select className="input" value={ev.weak_layer} onChange={(e) => patchEvent({ weak_layer: e.target.value })}>
                        {WEAK_LAYERS.map((w) => (
                          <option key={w.code} value={w.code}>
                            {w.code} · {w.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="field">
                      <span className="field-label" id="ob-char">
                        Snow
                      </span>
                      <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="ob-char">
                        {(['Dry', 'Wet'] as const).map((c) => (
                          <button key={c} type="button" role="radio" aria-checked={ev.character === c} onClick={() => patchEvent({ character: c })}>
                            {c}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="field ob-span">
                      <span className="field-label">Snow profile</span>
                      <select className="input" value={ev.snowpit ?? ''} onChange={(e) => patchEvent({ snowpit: e.target.value || null })}>
                        <option value="">None linked</option>
                        {SAVED_PITS.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.label}
                          </option>
                        ))}
                        {ev.snowpit && !SAVED_PITS.some((p) => p.code === ev.snowpit) && <option value={ev.snowpit}>{ev.snowpit} (imported)</option>}
                      </select>
                    </label>
                  </div>
                  <div className="ob-import">
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => fileRef.current?.click()}>
                      Import from SnowPilot
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept={SNOWPILOT_ACCEPT}
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void importPit(f)
                        e.target.value = ''
                      }}
                    />
                    <span className="rm-help">{pitNote ?? 'CAAML or SnowPilot XML. The slab and weak layer come from its layer of concern.'}</span>
                  </div>

                  <h3 className="subhead ob-group">From the outlines</h3>
                  <dl className="route-stats ob-stats">
                    <div>
                      <dt>Runout</dt>
                      <dd>{obs ? `${Math.round(obs.length_m).toLocaleString()} m` : '–'}</dd>
                    </div>
                    <div>
                      <dt>Vertical</dt>
                      <dd>{obs ? `${Math.round(obs.drop_m).toLocaleString()} m` : '–'}</dd>
                    </div>
                    <div>
                      <dt>Alpha at the toe</dt>
                      <dd>{obs ? `${fmt(obs.alpha_deg, 1)}°` : '–'}</dd>
                    </div>
                    <div>
                      <dt>REL in the start cells</dt>
                      <dd>
                        {!ev.rel ? '–' : startCells ? pct(startCells.share) : curMask?.error ? 'Not read' : '…'}
                        {startCells && (
                          <small>
                            {' '}
                            {startCells.in_cells} of {startCells.rel_cells} cells
                          </small>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <p className="rm-help ob-stats-note">
                    The share of the release on {START_SLOPE.min}° to {START_SLOPE.max}° slopes, where Vertex would start a
                    path: a check on the release rule, apart from the runout. Slope only, by Horn’s method on a 10 m grid; an
                    observed event names no problem aspects.{' '}
                    {ev.rel && (
                      <button type="button" className="link-btn" onClick={() => setShowMask(true)} disabled={showMask}>
                        {showMask ? 'Shown on the map' : 'Show them on the map'}
                      </button>
                    )}
                  </p>

                  <label className="field">
                    <span className="field-label">Notes</span>
                    <textarea className="input" rows={3} value={ev.notes} onChange={(e) => patchEvent({ notes: e.target.value })} />
                  </label>
                </div>
              )}

              {drawerTab === 'model' && (
                <div className="ob-form">
                  <div className="field">
                    <span className="field-label" id="ob-engine">
                      Engine
                    </span>
                    <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="ob-engine">
                      {ENGINES.map((e) => (
                        <button key={e.id} type="button" role="radio" aria-checked={params.engine === e.id} onClick={() => setParams({ ...params, engine: e.id })}>
                          {e.label}
                        </button>
                      ))}
                    </div>
                    <span className="rm-help">{ENGINES.find((e) => e.id === params.engine)?.help}</span>
                  </div>

                  <div className="field">
                    <span className="field-label" id="ob-release">
                      Start from
                    </span>
                    <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="ob-release">
                      <button type="button" role="radio" aria-checked={!params.release} onClick={() => setParams({ ...params, release: undefined })}>
                        REL as drawn
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!!params.release}
                        disabled={!startCells || startCells.top_m === null}
                        onClick={() => startCells?.top_m != null && setParams({ ...params, release: { kind: 'mask', top_m: Math.round(startCells.top_m * 10) / 10 } })}
                      >
                        Start cells
                      </button>
                    </div>
                    <span className="rm-help">
                      {params.release
                        ? `Starts from Vertex’s start cells near the release, the highest at ${Math.round(params.release.top_m * 3.28084).toLocaleString()} ft, as a trip check would. The fit then tests the release rule and the runout together.`
                        : !ev.rel
                          ? 'Draw the release first.'
                          : !startCells
                            ? curMask?.error
                              ? 'The terrain for the start cells didn’t load, so only REL is offered.'
                              : 'Reading the start cells from the terrain…'
                            : startCells.top_m === null
                              ? 'No start cells near the release, so only REL is offered.'
                              : 'Starts from the release as drawn, so the fit tests only the runout settings. The sweep always starts here.'}
                    </span>
                  </div>

                  {params.engine === 'com4flowpy' ? (
                    <div className="ob-params">
                      <NumberField
                        id="ob-alpha"
                        {...FLOW_RANGES.alpha}
                        value={params.flow.alpha}
                        def={defaults.flow.alpha}
                        onChange={(v) => setParams({ ...params, flow: { ...params.flow, alpha: v } })}
                      />
                      <NumberField
                        id="ob-exp"
                        {...FLOW_RANGES.exponent}
                        value={params.flow.exponent}
                        def={defaults.flow.exponent}
                        onChange={(v) => setParams({ ...params, flow: { ...params.flow, exponent: v } })}
                      />
                      <label className="ob-check">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={params.flow.forest}
                          disabled={ev.forest_from_m === null}
                          onChange={(e) => setParams({ ...params, flow: { ...params.flow, forest: e.target.checked } })}
                        />
                        <span>
                          <strong>Forest friction</strong>
                          <span className="rm-help">
                            {ev.forest_from_m === null
                              ? 'This path stays above the trees.'
                              : `Slows the flow in the trees, from ${ev.forest_from_m} m down the path.`}
                          </span>
                        </span>
                      </label>
                      {params.flow.forest && (
                        <NumberField
                          id="ob-forest"
                          {...FLOW_RANGES.forest_weight}
                          value={params.flow.forest_weight}
                          def={defaults.flow.forest_weight}
                          onChange={(v) => setParams({ ...params, flow: { ...params.flow, forest_weight: v } })}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="ob-params">
                      <NumberField id="ob-mu" {...DFA_RANGES.mu} value={params.dfa.mu} def={defaults.dfa.mu} onChange={(v) => setParams({ ...params, dfa: { ...params.dfa, mu: v } })} />
                      <NumberField id="ob-xsi" {...DFA_RANGES.xsi} value={params.dfa.xsi} def={defaults.dfa.xsi} onChange={(v) => setParams({ ...params, dfa: { ...params.dfa, xsi: v } })} />
                      <label className="ob-check">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={params.dfa.override}
                          onChange={(e) =>
                            setParams({ ...params, dfa: { ...params.dfa, override: e.target.checked, thickness_cm: ev.slab_cm, density: ev.density } })
                          }
                        />
                        <span>
                          <strong>Set the slab here</strong>
                          <span className="rm-help">
                            Off, the run uses the event’s snowpack: {ev.slab_cm} cm at {ev.density} kg/m³.
                          </span>
                        </span>
                      </label>
                      <NumberField
                        id="ob-thick"
                        {...DFA_RANGES.thickness_cm}
                        value={params.dfa.override ? params.dfa.thickness_cm : ev.slab_cm}
                        def={null}
                        disabled={!params.dfa.override}
                        onChange={(v) => setParams({ ...params, dfa: { ...params.dfa, thickness_cm: v } })}
                      />
                      <NumberField
                        id="ob-density"
                        {...DFA_RANGES.density}
                        value={params.dfa.override ? params.dfa.density : ev.density}
                        def={null}
                        disabled={!params.dfa.override}
                        onChange={(v) => setParams({ ...params, dfa: { ...params.dfa, density: v } })}
                      />
                    </div>
                  )}
                  <div className="ob-reset">
                    <button type="button" className="link-btn" onClick={() => setParams({ ...defaults, engine: params.engine })}>
                      Reset to Vertex’s {`D${Math.ceil(Number(ev.size.slice(1)) || 2)}`} defaults
                    </button>
                    {shown && changed && (
                      <button type="button" className="link-btn" onClick={() => setParams(shown.params)}>
                        Back to {shown.code}’s settings
                      </button>
                    )}
                  </div>
                </div>
              )}

              {drawerTab === 'runs' && (
                <RunsTable runs={runs} selected={shown?.id ?? null} best={best} me={me} onPick={pick} onBest={markBest} ev={ev} />
              )}
            </div>

            <div className="ob-runbar">
              <div className="ob-runbar-status">{status}</div>
              <div className="ob-runbar-actions">
                <p className="ob-sweepline">
                  {sweep?.eventId === ev.id ? (
                    <span>Sweeping…</span>
                  ) : (
                    <>
                      <span className={swept.stale ? 'is-stale' : ''}>
                        {!swept.at
                          ? 'Not swept yet'
                          : swept.stale
                            ? `Sweep out of date (${formatTripDay(swept.at.slice(0, 10))})`
                            : `Swept ${formatTripDay(swept.at.slice(0, 10))} · ${SWEEP_SIZE} runs`}
                      </span>
                      <button type="button" className="link-btn" onClick={() => setConfirmSweep(true)} disabled={!ready || !!sweep}>
                        Run the sweep…
                      </button>
                    </>
                  )}
                </p>
                <button type="button" className="btn btn-accent btn-sm" onClick={runTest} disabled={!ready || !!job}>
                  {running ? 'Running…' : 'Run test'}
                </button>
              </div>
            </div>
          </aside>
        )}
        {confirmSweep && (
          <SweepDialog ev={ev} at={swept.at} stale={swept.stale} onRun={queueSweep} onClose={() => setConfirmSweep(false)} />
        )}
      </div>
    </div>
  )
}

export { REL_COLOR, OBS_COLOR, SIM_COLOR }
