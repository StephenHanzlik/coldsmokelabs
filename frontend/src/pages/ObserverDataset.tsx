import { Fragment, useEffect, useMemo, useState } from 'react'
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl'
import { useUser } from '../api/auth'
import { formatTripDay } from '../api/format'
import { PROBLEM_TYPES } from '../api/planForm'
import { navigate } from '../api/route'
import type { SizeClass } from '../api/runoutModel'
import {
  ENGINE_LABEL,
  ENGINES,
  START_SLOPE,
  SWEEP_ALPHAS,
  SWEEP_EXPONENTS,
  SWEEP_MUS,
  SWEEP_XSIS,
  ZONES,
  cachedScore,
  defaultParams,
  defaultSetKey,
  leader,
  matches,
  median,
  paramsLabel,
  pct,
  scoreRun,
  scoredRuns,
  setScores,
  signedM,
  sizeClassOf,
  startMask,
  trend,
  type AvEvent,
  type Engine,
  type Filters,
  type ObserverStore,
  type ScoredRun,
  type SetScore,
  type TrendPoint,
} from '../api/observer'
import TopoMap, { FIT } from '../map/TopoMap'
import { useEventPins, useObserverLayers } from '../map/useObserverLayers'

// The Dataset: every event logged, and how each parameter set does across
// a size class. Calibration is by size class, since a default is set per
// class (D1 to D5), and one event's best fit says little on its own. So the
// lead figure is the sweep grid for one class and engine, each set's median
// overlap over the class's events, and under it how the leading set held up
// as the season's events came in, beside Vertex's current default. The map
// and the table drill into the events; a picked event shows its runs.

const CLASSES: SizeClass[] = [1, 2, 3, 4, 5]

// A sequential ramp for the overlap: well grey to deep snow blue.
const RAMP = ['#f6f7f6', '#dbe6ef', '#a9c3db', '#6f9bc4', '#2f6aa3', '#1f4a76']
function rampColor(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1)
  const i = Math.min(RAMP.length - 2, Math.floor(x))
  const f = x - i
  const a = RAMP[i]
  const b = RAMP[i + 1]
  const ch = (h: string, k: number) => parseInt(h.slice(1 + k * 2, 3 + k * 2), 16)
  const mix = (k: number) => Math.round(ch(a, k) + (ch(b, k) - ch(a, k)) * f)
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`
}

function setName(s: SetScore | null): string {
  if (!s) return '–'
  return paramsLabel(s.params)
}

// ---------------------------------------------------------------------------

function SetHeatmap({
  sets,
  engine,
  leadKey,
  defaultKey,
  picked,
  onPick,
}: {
  sets: SetScore[]
  engine: Engine
  leadKey: string | null
  defaultKey: string
  picked: string | null
  onPick: (key: string) => void
}) {
  const cols = engine === 'com4flowpy' ? SWEEP_ALPHAS : SWEEP_MUS
  const rows = [...(engine === 'com4flowpy' ? SWEEP_EXPONENTS : SWEEP_XSIS)].reverse()
  const find = (c: number, r: number) =>
    sets.find((s) => (engine === 'com4flowpy' ? s.params.flow.alpha === c && s.params.flow.exponent === r : s.params.dfa.mu === c && s.params.dfa.xsi === r))
  const vals = sets.map((s) => s.iou).filter(Number.isFinite)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const colLabel = (c: number) => (engine === 'com4flowpy' ? `${c}°` : c.toFixed(2))
  const rowLabel = (r: number) => (engine === 'com4flowpy' ? String(r) : r.toLocaleString())
  return (
    <figure className="ob-heat-fig">
      <div className="ob-heat" style={{ gridTemplateColumns: `56px repeat(${cols.length}, minmax(0, 1fr))` }} role="grid" aria-label="Median overlap of each parameter set">
        <span className="ob-heat-axis ob-heat-corner" aria-hidden="true">
          {engine === 'com4flowpy' ? 'exp \\ α' : 'ξ \\ μ'}
        </span>
        {cols.map((c) => (
          <span key={c} className="ob-heat-axis mono" aria-hidden="true">
            {colLabel(c)}
          </span>
        ))}
        {rows.map((r) => (
          <Fragment key={r}>
            <span className="ob-heat-axis ob-heat-row mono" aria-hidden="true">
              {rowLabel(r)}
            </span>
            {cols.map((c) => {
              const s = find(c, r)
              if (!s) return <span key={c} />
              const t = hi > lo ? (s.iou - lo) / (hi - lo) : 1
              const dark = t > 0.62
              return (
                <button
                  key={c}
                  type="button"
                  role="gridcell"
                  className={`ob-heat-cell${s.key === leadKey ? ' is-lead' : ''}${s.key === defaultKey ? ' is-default' : ''}${s.key === picked ? ' is-picked' : ''}`}
                  style={{ background: rampColor(t), color: dark ? '#fff' : 'var(--ink)' }}
                  aria-pressed={s.key === picked}
                  aria-label={`${setName(s)}: median overlap ${pct(s.iou)}, median toe error ${signedM(s.dl)}, over ${s.n} events${s.key === leadKey ? '. Leads' : ''}${s.key === defaultKey ? '. Vertex default' : ''}`}
                  title={`${setName(s)} · ${pct(s.iou)} · ΔL ${signedM(s.dl)} · n ${s.n}`}
                  onClick={() => onPick(s.key)}
                >
                  <span className="mono">{Number.isFinite(s.iou) ? Math.round(s.iou * 100) : '–'}</span>
                </button>
              )
            })}
          </Fragment>
        ))}
      </div>
      <figcaption className="ob-heat-key">
        <span className="ob-heat-ramp" aria-hidden="true" style={{ background: `linear-gradient(90deg, ${RAMP.join(', ')})` }} />
        <span className="mono">
          {pct(lo)} to {pct(hi)}
        </span>
        <span>
          <i className="ob-mark-lead" aria-hidden="true" /> Leads
        </span>
        <span>
          <i className="ob-mark-default" aria-hidden="true" /> Vertex default
        </span>
        <span>
          <i className="ob-mark-picked" aria-hidden="true" /> Shown below
        </span>
        <span className="ob-heat-unit">Median IoU in each cell, in percent.</span>
      </figcaption>
    </figure>
  )
}

// ---------------------------------------------------------------------------

function TrendChart({ points, sizeLabel }: { points: TrendPoint[]; sizeLabel: string }) {
  const W = 600
  const H = 176
  const L = 40
  const R = 14
  const T = 26
  const B = 34
  if (points.length < 2)
    return <p className="ob-empty">Two or more {sizeLabel} events are needed to show a trend.</p>
  const ys = points.flatMap((p) => [p.leader.iou, p.default_iou]).filter(Number.isFinite)
  const y0 = Math.max(0, Math.floor((Math.min(...ys) - 0.05) * 10) / 10)
  const y1 = Math.min(1, Math.ceil((Math.max(...ys) + 0.02) * 10) / 10)
  const x = (i: number) => L + (i / (points.length - 1)) * (W - L - R)
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B)
  const lead = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.leader.iou).toFixed(1)}`).join('')
  const def = points
    .filter((p) => Number.isFinite(p.default_iou))
    .map((p, i) => `${i ? 'L' : 'M'}${x(points.indexOf(p)).toFixed(1)},${y(p.default_iou).toFixed(1)}`)
    .join('')
  const changes = points.map((p, i) => (p.changed ? i : -1)).filter((i) => i >= 0)
  const ticks: number[] = []
  for (let v = y0; v <= y1 + 1e-9; v += 0.1) ticks.push(Number(v.toFixed(1)))
  return (
    <figure className="ob-trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`The leading set's median overlap as ${sizeLabel} events came in, beside Vertex's default`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ob-trend-grid" />
            <text x={L - 6} y={y(v) + 3.5} className="ob-trend-tick" textAnchor="end">
              {Math.round(v * 100)}
            </text>
          </g>
        ))}
        <path d={def} className="ob-trend-default" />
        <path d={lead} className="ob-trend-lead" />
        {points.map((p, i) => (
          <g key={p.event.id}>
            <circle cx={x(i)} cy={y(p.leader.iou)} r={p.changed ? 4 : 2.75} className={p.changed ? 'ob-trend-change' : 'ob-trend-dot'} />
            {p.changed && (
              <text
                x={x(i)}
                // Alternate above and below the line, so close changes don't collide.
                y={y(p.leader.iou) + (changes.indexOf(i) % 2 ? 19 : -10)}
                className="ob-trend-label"
                textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
              >
                {setName(p.leader)}
              </text>
            )}
            <text x={x(i)} y={H - B + 15} className="ob-trend-tick" textAnchor="middle">
              {p.event.code}
            </text>
          </g>
        ))}
        <text x={L} y={H - 4} className="ob-trend-axis">
          {formatTripDay(points[0].date)}
        </text>
        <text x={W - R} y={H - 4} className="ob-trend-axis" textAnchor="end">
          {formatTripDay(points[points.length - 1].date)}
        </text>
      </svg>
      <figcaption className="ob-trend-key">
        <span>
          <i className="ob-line-lead" aria-hidden="true" /> Leading set, median IoU so far
        </span>
        <span>
          <i className="ob-line-default" aria-hidden="true" /> Vertex default over the same events
        </span>
        <span>
          <i className="ob-dot-change" aria-hidden="true" /> A new set takes the lead
        </span>
      </figcaption>
    </figure>
  )
}

// ---------------------------------------------------------------------------

function EventRuns({ ev, store, engine, me }: { ev: AvEvent; store: ObserverStore; engine: Engine; me: string }) {
  const runs = scoredRuns(ev, store)
    .filter((r) => r.params.engine === engine)
    .sort((a, b) => b.score.iou - a.score.iou)
  const top = runs.slice(0, 8)
  const tests = runs.filter((r) => r.source === 'adhoc').length
  return (
    <div className="ob-evruns">
      <div className="ob-evruns-head">
        <h4 className="subhead">
          {ENGINE_LABEL[engine]} runs on {ev.code}
        </h4>
        <span className="rm-help">
          {runs.length} runs: {tests} {tests === 1 ? 'test' : 'tests'} and {runs.length - tests} from the sweep. Best 8.
        </span>
        <button type="button" className="btn btn-sm" onClick={() => navigate({ view: 'observer', tab: 'workbench', eventId: ev.id })}>
          Open in the Workbench
        </button>
      </div>
      <table className="table ob-table">
        <thead>
          <tr>
            <th>Run</th>
            <th>By</th>
            <th>Settings</th>
            <th className="ob-num">IoU</th>
            <th className="ob-num">ΔL</th>
            <th className="ob-num">Alpha at the toe</th>
          </tr>
        </thead>
        <tbody>
          {top.map((r: ScoredRun) => (
            <tr key={r.id}>
              <td className="mono">{r.code}</td>
              <td>{r.source === 'sweep' ? 'Sweep' : r.by === me ? 'You' : r.by}</td>
              <td>{paramsLabel(r.params, ev)}</td>
              <td className="ob-num">{pct(r.score.iou)}</td>
              <td className="ob-num">{signedM(r.score.dl_m)}</td>
              <td className="ob-num">{r.score.alpha_deg.toFixed(1)}°</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------

function boundsOfAll(evs: AvEvent[]): LngLatBoundsLike | null {
  const pts = evs.flatMap((e) => e.obs ?? [])
  if (!pts.length) return null
  return [
    [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))],
    [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))],
  ]
}

export default function ObserverDataset({
  store,
  events,
  warm,
  progress,
}: {
  store: ObserverStore
  events: AvEvent[]
  warm: boolean
  progress: [number, number]
}) {
  const me = useUser().username
  const [filters, setFilters] = useState<Filters>({ zone: '', problem: '', character: '' })
  const [engine, setEngine] = useState<Engine>('com4flowpy')
  const [size, setSize] = useState<SizeClass>(2)
  const [picked, setPicked] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  // Each event's release against Vertex's start cells, read from the terrain one event at a time.
  const [shares, setShares] = useState<Record<string, number | null>>({})
  useEffect(() => {
    let live = true
    void (async () => {
      for (const e of events) {
        if (!e.rel || !live) continue
        const rel = e.rel
        const share = await startMask(rel).then(
          (m) => m.share,
          () => null,
        )
        if (live) setShares((x) => ({ ...x, [e.id]: share }))
      }
    })()
    return () => {
      live = false
    }
  }, [events])

  const filtered = useMemo(() => events.filter((e) => e.obs && e.line && matches(e, filters)), [events, filters])
  const inClass = useMemo(() => filtered.filter((e) => sizeClassOf(e.size) === size), [filtered, size])
  const counts = useMemo(() => Object.fromEntries(CLASSES.map((c) => [c, filtered.filter((e) => sizeClassOf(e.size) === c).length])), [filtered])

  const sets = useMemo(() => (warm ? setScores(inClass, engine, store) : []), [warm, inClass, engine, store])
  const lead = useMemo(() => leader(sets), [sets])
  const defaultKey = defaultSetKey(engine, size)
  const def = sets.find((s) => s.key === defaultKey) ?? null
  const shownSet = sets.find((s) => s.key === picked) ?? lead
  const points = useMemo(() => (warm ? trend(inClass, engine, store, size) : []), [warm, inClass, engine, store, size])

  // A new class or engine starts on its leading set.
  useEffect(() => setPicked(null), [size, engine, filters])

  const totals = useMemo(() => {
    if (!warm) return null
    const runs = filtered.map((e) => scoredRuns(e, store))
    const best = runs.map((rs) => Math.max(...rs.filter((r) => r.params.engine === engine).map((r) => r.score.iou)))
    return { runs: runs.reduce((a, r) => a + r.length, 0), medianBest: median(best.filter(Number.isFinite)) }
  }, [warm, filtered, store, engine])

  const where = [filters.zone || 'Colorado', filters.problem && filters.problem.toLowerCase() + 's', filters.character && filters.character.toLowerCase() + ' snow']
    .filter(Boolean)
    .join(', ')

  // --- Map ---
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const sel = inClass.find((e) => e.id === selected) ?? null
  const pins = useMemo(
    () => inClass.map((e) => ({ id: e.id, code: e.code, label: e.place, at: [e.rel?.[0][0] ?? e.line![0][0], e.rel?.[0][1] ?? e.line![0][1]] as [number, number] })),
    [inClass],
  )
  useEventPins(map, pins, selected, (id) => setSelected((s) => (s === id ? null : id)))
  const simOf = useMemo(() => (sel && shownSet ? scoreRun(sel, shownSet.params) : null), [sel, shownSet])
  useObserverLayers(map, {
    rel: sel?.rel ?? null,
    obs: sel?.obs ?? null,
    sim: simOf?.sim.ring ?? null,
    grid: simOf?.grid ?? null,
    showFit: true,
    showSim: true,
    showRel: true,
    showObs: true,
  })
  const allBounds = boundsOfAll(inClass)
  // The map's view follows the pick, so a refit on resize keeps it.
  const target = sel ? boundsOfAll([sel]) : allBounds
  const mapFit = sel ? FIT : { ...FIT, maxZoom: 9, padding: { top: 60, right: 90, bottom: 40, left: 40 } }
  useEffect(() => {
    if (map && target) map.fitBounds(target, mapFit)
  }, [map, sel?.id, JSON.stringify(allBounds)])

  const setScore = (e: AvEvent) => (shownSet ? cachedScore(e, shownSet.params) : null)
  const bestOf = (e: AvEvent) =>
    scoredRuns(e, store)
      .filter((r) => r.params.engine === engine)
      .reduce<ScoredRun | null>((b, r) => (!b || r.score.iou > b.score.iou ? r : b), null)
  const rows = [...inClass].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <div className="ob-ds">
      <div className="ob-ds-toolbar">
        <label className="ob-ds-filter">
          <span className="rm-label">Zone</span>
          <select className="input" value={filters.zone} onChange={(e) => setFilters({ ...filters, zone: e.target.value })}>
            <option value="">All zones</option>
            {ZONES.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <label className="ob-ds-filter">
          <span className="rm-label">Problem</span>
          <select className="input" value={filters.problem} onChange={(e) => setFilters({ ...filters, problem: e.target.value })}>
            <option value="">All problems</option>
            {PROBLEM_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div className="ob-ds-filter">
          <span className="rm-label" id="ob-ds-snow">
            Snow
          </span>
          <div className="filter-chips" role="group" aria-labelledby="ob-ds-snow">
            {(['', 'Dry', 'Wet'] as const).map((c) => (
              <button key={c || 'all'} type="button" className="filter-chip" aria-pressed={filters.character === c} onClick={() => setFilters({ ...filters, character: c })}>
                {c || 'All'}
              </button>
            ))}
          </div>
        </div>
        <div className="ob-ds-filter">
          <span className="rm-label" id="ob-ds-engine">
            Engine
          </span>
          <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="ob-ds-engine">
            {ENGINES.map((e) => (
              <button key={e.id} type="button" role="radio" aria-checked={engine === e.id} onClick={() => setEngine(e.id)}>
                {e.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <dl className="route-stats ob-figs">
        <div>
          <dt>Events</dt>
          <dd>{filtered.length}</dd>
        </div>
        <div>
          <dt>Runs logged</dt>
          <dd>{totals ? totals.runs.toLocaleString() : '…'}</dd>
        </div>
        <div>
          <dt>Median best IoU, {ENGINE_LABEL[engine]}</dt>
          <dd>{totals ? pct(totals.medianBest) : '…'}</dd>
        </div>
        <div>
          <dt>REL in start cells, median</dt>
          <dd>
            {(() => {
              const got = filtered.map((e) => shares[e.id]).filter((x): x is number => typeof x === 'number')
              return got.length ? pct(median(got)) : '…'
            })()}
            <small> {START_SLOPE.min}° to {START_SLOPE.max}°</small>
          </dd>
        </div>
      </dl>

      {!warm ? (
        <p className="ob-loading" role="status">
          <i aria-hidden="true" /> Scoring the sweeps: {progress[0]} of {progress[1]} events…
        </p>
      ) : (
        <>
          <div className="ob-ds-main">
            <section className="ob-card ob-class" aria-labelledby="ob-class-title">
              <header className="ob-card-head">
                <h2 id="ob-class-title">By size class</h2>
                <div className="filter-chips" role="group" aria-label="Size class">
                  {CLASSES.map((c) => (
                    <button key={c} type="button" className="filter-chip" aria-pressed={size === c} disabled={!counts[c]} onClick={() => setSize(c)}>
                      D{c} <span className="filter-chip-n">{counts[c]}</span>
                    </button>
                  ))}
                </div>
              </header>
              {inClass.length === 0 ? (
                <p className="ob-empty">No D{size} events match these filters.</p>
              ) : (
                <>
                  <p className="ob-sentence">
                    For D{size} in {where} ({inClass.length} {inClass.length === 1 ? 'event' : 'events'}), <strong>{setName(lead)}</strong> leads{' '}
                    {ENGINE_LABEL[engine]}, at a median overlap of <strong>{pct(lead?.iou ?? NaN)}</strong> and a median toe error of{' '}
                    {signedM(lead?.dl ?? NaN)}. Vertex’s D{size} default, {setName(def) === '–' ? paramsLabel(defaultParams(`D${size}`)) : setName(def)}, gets{' '}
                    {pct(def?.iou ?? NaN)}.
                  </p>
                  <SetHeatmap sets={sets} engine={engine} leadKey={lead?.key ?? null} defaultKey={defaultKey} picked={shownSet?.key ?? null} onPick={setPicked} />
                  <h3 className="subhead">Over the season</h3>
                  <TrendChart points={points} sizeLabel={`D${size}`} />
                  <p className="rm-help">
                    Only the sweep’s grid counts here, since every event runs the same sets. Tests stay with their own event.
                  </p>
                </>
              )}
            </section>

            <section className="ob-card ob-ds-mapcard" aria-labelledby="ob-ds-map-title">
              <header className="ob-card-head">
                <h2 id="ob-ds-map-title">{sel ? `${sel.code} · ${sel.place}` : `D${size} events`}</h2>
                {sel && (
                  <button type="button" className="link-btn" onClick={() => setSelected(null)}>
                    All D{size} events
                  </button>
                )}
              </header>
              <TopoMap
                className="ob-ds-map"
                label="Dataset map"
                view={target ? { bounds: target } : { center: [-106.3, 39.0], zoom: 7 }}
                fit={mapFit}
                cooperative
                onReady={setMap}
              />
              <p className="rm-help ob-ds-mapnote">
                {sel && shownSet
                  ? `${sel.code} under ${setName(shownSet)}: ${pct(simOf?.score.iou ?? NaN)} overlap, ${signedM(simOf?.score.dl_m ?? NaN)} at the toe. Grey is both, blue missed, orange overshot.`
                  : 'Pick an event to see its outlines under the set shown in the grid.'}
              </p>
            </section>
          </div>

          <section className="ob-card ob-events" aria-labelledby="ob-events-title">
            <header className="ob-card-head">
              <h2 id="ob-events-title">D{size} events</h2>
              <span className="rm-help">
                {shownSet ? `“Set” is ${setName(shownSet)}, the set picked in the grid.` : ''}
              </span>
            </header>
            <div className="table-wrap">
              <table className="table ob-table ob-events-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Date</th>
                    <th>Problem</th>
                    <th className="ob-num">REL in start cells</th>
                    <th className="ob-num">IoU, set</th>
                    <th className="ob-num">ΔL, set</th>
                    <th>Best run</th>
                    <th>Logged by</th>
                    <th>
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const s = setScore(e)
                    const b = bestOf(e)
                    const on = e.id === selected
                    return (
                      <Fragment key={e.id}>
                        <tr className={on ? 'is-on' : ''} aria-selected={on} onClick={() => setSelected(on ? null : e.id)}>
                          <td>
                            <span className="mono ob-ev-code">{e.code}</span> {e.place}
                            <span className="ob-ev-zone">{e.zone}</span>
                          </td>
                          <td>{formatTripDay(e.date)}</td>
                          <td>
                            {e.size} {e.problem.toLowerCase()}
                            <span className="ob-ev-zone">{e.character}</span>
                          </td>
                          <td className="ob-num">{e.id in shares ? (shares[e.id] === null ? 'Not read' : pct(shares[e.id] as number)) : '…'}</td>
                          <td className="ob-num">{s ? pct(s.iou) : '–'}</td>
                          <td className="ob-num">{s ? signedM(s.dl_m) : '–'}</td>
                          <td>
                            {b ? (
                              <>
                                <strong>{pct(b.score.iou)}</strong> <span className="ob-run-params">{paramsLabel(b.params, e)}</span>
                                <span className="ob-ev-zone">
                                  {b.code} · {b.source === 'sweep' ? 'sweep' : b.by === me ? 'you' : b.by}
                                </span>
                              </>
                            ) : (
                              '–'
                            )}
                          </td>
                          <td>{e.observer === me ? 'You' : e.observer}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-quiet btn-sm"
                              onClick={(x) => {
                                x.stopPropagation()
                                navigate({ view: 'observer', tab: 'workbench', eventId: e.id })
                              }}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                        {on && (
                          <tr className="ob-events-open">
                            <td colSpan={9}>
                              <EventRuns ev={e} store={store} engine={engine} me={me} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
