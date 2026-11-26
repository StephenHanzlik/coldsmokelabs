// The Observer mockup (#/observer): observed avalanches, drawn as polygons,
// and the model runs tested against them. Everything here is made up in the
// browser. No model runs and nothing is sent to the server: the two engines
// below are stand-ins that answer in the shape the real ones will
// (com4FlowPy's energy line and spreading, com1DFA's friction-model slide),
// so the screens can be tried before the batch workers exist.
//
// The sample events lie on real fall lines (observerPaths.ts, from the
// terrain tiles), and each one's observed outline comes from a hidden
// "true" alpha angle, so a sweep finds a real best fit. A run is scored
// against the observed outline on a grid of a few metres: the overlap
// (intersection over union, which verification calls the critical success
// index), the toe error along the path, and the alpha angle its toe gives.
//
// Calibration is by size class, not by event: every event's grid sweep runs
// the same parameter sets (SWEEP_GRID), so each set has a score on every
// event, and a size class's figure is each set's median over its events.

import { DEFAULT_MODEL, alphaKey } from './runoutModel'
import type { SizeClass } from './runoutModel'
import { OBSERVER_PATHS } from './observerPaths'
import { Sampler, browserTiles, type TileReader } from '../map/terrainElevation'

export type Engine = 'com4flowpy' | 'com1dfa'
export const ENGINES: { id: Engine; label: string; help: string }[] = [
  { id: 'com4flowpy', label: 'com4FlowPy', help: 'Energy line and spreading on the grid. Fast.' },
  { id: 'com1dfa', label: 'com1DFA', help: 'The dense flow, simulated under a friction model. Slower.' },
]
export const ENGINE_LABEL: Record<Engine, string> = { com4flowpy: 'com4FlowPy', com1dfa: 'com1DFA' }

export interface FlowParams {
  alpha: number
  exponent: number
  // Forest friction below the tree line (com4FlowPy's forest interaction).
  forest: boolean
  forest_weight: number
}

export interface DfaParams {
  mu: number
  xsi: number
  // From the event's snowpack unless overridden.
  override: boolean
  thickness_cm: number
  density: number
}

export interface Params {
  engine: Engine
  flow: FlowParams
  dfa: DfaParams
  // Where the run starts: the release as drawn (left out), or Vertex's start
  // cells near it, whose highest elevation the energy line starts from.
  release?: { kind: 'mask'; top_m: number }
}

export type LonLat = [number, number]
export type Ring = LonLat[]

export const ZONES = [
  'Steamboat & Flat Tops',
  'Front Range',
  'Vail & Summit County',
  'Sawatch Range',
  'Aspen',
  'Gunnison',
  'Grand Mesa',
  'Northern San Juan',
  'Southern San Juan',
  'Sangre de Cristo',
] as const

export const D_SIZES = ['D1', 'D1.5', 'D2', 'D2.5', 'D3', 'D3.5', 'D4', 'D5'] as const

export const TRIGGERS = [
  { code: 'N', label: 'Natural' },
  { code: 'AS', label: 'Skier' },
  { code: 'AM', label: 'Snowmobile' },
  { code: 'AE', label: 'Explosive' },
  { code: 'AC', label: 'Cornice fall' },
  { code: 'U', label: 'Unknown' },
] as const

export const WEAK_LAYERS = [
  { code: 'FC', label: 'Faceted crystals' },
  { code: 'DH', label: 'Depth hoar' },
  { code: 'SH', label: 'Surface hoar' },
  { code: 'PP', label: 'Precipitation particles' },
  { code: 'DF', label: 'Decomposing fragments' },
  { code: 'RG', label: 'Rounded grains' },
  { code: 'MF', label: 'Melt forms' },
  { code: 'IF', label: 'Ice layer' },
] as const

export type Character = 'Dry' | 'Wet'

export interface AvEvent {
  id: string
  // AV-01, AV-02, ...
  code: string
  place: string
  date: string
  zone: string
  size: string
  problem: string
  trigger: string
  aspect: string
  // The crown's elevation, from the terrain.
  crown_ft: number
  slab_cm: number
  density: number
  weak_layer: string
  character: Character
  observer: string
  snowpit: string | null
  notes: string
  rel: Ring | null
  obs: Ring | null
  // The fall line, [lon, lat, elevation m], crown first.
  line: [number, number, number][] | null
  // Where forest starts down the path, in m, or null above tree line.
  forest_from_m: number | null
  // A sample event, or one logged in this browser.
  sample: boolean
}

export type RunSource = 'adhoc' | 'sweep'

export interface Run {
  id: string
  event_id: string
  source: RunSource
  by: string
  at: string
  params: Params
}

export interface Score {
  iou: number
  // Toe error along the path, m: simulated minus observed. Positive overshoots.
  dl_m: number
  // The alpha angle the run's toe gives from the crown.
  alpha_deg: number
  toe_m: number
  v_max?: number
  p_max?: number
  hit_m2: number
  miss_m2: number
  over_m2: number
}

export interface ScoredRun extends Run {
  score: Score
  code: string
}

// ---------------------------------------------------------------------------
// Seeded numbers, so the sample data is the same on every load.

function rng(seed: string) {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------
// The sample events. `truth` is what made the observed outline; the screens
// never show it.

interface Seed {
  id: string
  date: string
  zone: string
  size: string
  problem: string
  trigger: string
  slab_cm: number
  density: number
  weak_layer: string
  character: Character
  observer: string
  snowpit: string | null
  notes: string
  forest_from: number | null
  truth: { alpha: number; width: number }
}

const SEEDS: Seed[] = [
  { id: 'av-01', date: '2025-12-14', zone: 'Front Range', size: 'D2', problem: 'Persistent slab', trigger: 'AS', slab_cm: 45, density: 220, weak_layer: 'FC', character: 'Dry', observer: 'test_kowalski', snowpit: 'PIT-03', notes: 'Remote trigger from the ridge, 40 m away. Crown 45 cm on November facets.', forest_from: 360, truth: { alpha: 24.5, width: 0.95 } },
  { id: 'av-02', date: '2026-01-03', zone: 'Front Range', size: 'D1', problem: 'Wind slab', trigger: 'N', slab_cm: 25, density: 180, weak_layer: 'DF', character: 'Dry', observer: 'test_whitfield', snowpit: null, notes: 'Natural on a cross-loaded slope after a west wind event.', forest_from: null, truth: { alpha: 29, width: 0.9 } },
  { id: 'av-03', date: '2026-01-18', zone: 'Front Range', size: 'D2', problem: 'Wind slab', trigger: 'AS', slab_cm: 35, density: 240, weak_layer: 'DF', character: 'Dry', observer: 'test_whitfield', snowpit: null, notes: 'Skier-triggered below the cornice. No one caught.', forest_from: null, truth: { alpha: 25.5, width: 1.0 } },
  { id: 'av-04', date: '2026-02-02', zone: 'Front Range', size: 'D2', problem: 'Persistent slab', trigger: 'N', slab_cm: 60, density: 230, weak_layer: 'FC', character: 'Dry', observer: 'test_okafor', snowpit: 'PIT-07', notes: 'Natural during loading. Debris stopped at the bench.', forest_from: 210, truth: { alpha: 23.5, width: 1.05 } },
  { id: 'av-06', date: '2026-02-21', zone: 'Vail & Summit County', size: 'D2', problem: 'Storm slab', trigger: 'AS', slab_cm: 40, density: 160, weak_layer: 'PP', character: 'Dry', observer: 'test_lindqvist', snowpit: null, notes: 'Soft storm slab, ran on the old surface.', forest_from: 250, truth: { alpha: 24.5, width: 0.9 } },
  { id: 'av-07', date: '2026-01-09', zone: 'Sawatch Range', size: 'D3', problem: 'Persistent slab', trigger: 'N', slab_cm: 90, density: 260, weak_layer: 'DH', character: 'Dry', observer: 'test_kowalski', snowpit: 'PIT-04', notes: 'Wide crown across the bowl, debris into the drainage.', forest_from: 520, truth: { alpha: 21.5, width: 1.0 } },
  { id: 'av-08', date: '2026-02-14', zone: 'Aspen', size: 'D3', problem: 'Deep persistent slab', trigger: 'N', slab_cm: 140, density: 290, weak_layer: 'DH', character: 'Dry', observer: 'test_okafor', snowpit: 'PIT-09', notes: 'Stepped to the ground in the starting zone.', forest_from: 600, truth: { alpha: 20.5, width: 1.1 } },
  { id: 'av-09', date: '2026-03-01', zone: 'Gunnison', size: 'D3', problem: 'Persistent slab', trigger: 'AS', slab_cm: 70, density: 250, weak_layer: 'FC', character: 'Dry', observer: 'test_lindqvist', snowpit: null, notes: 'Triggered from the flank. Debris 3 m deep in the gully.', forest_from: 480, truth: { alpha: 22, width: 0.95 } },
  { id: 'av-10', date: '2026-03-07', zone: 'Northern San Juan', size: 'D2', problem: 'Wind slab', trigger: 'N', slab_cm: 50, density: 220, weak_layer: 'DF', character: 'Dry', observer: 'demo', snowpit: null, notes: 'Seen from the road. Outline traced from photos.', forest_from: null, truth: { alpha: 24, width: 1.0 } },
  { id: 'av-11', date: '2026-02-25', zone: 'Northern San Juan', size: 'D4', problem: 'Deep persistent slab', trigger: 'N', slab_cm: 180, density: 320, weak_layer: 'DH', character: 'Dry', observer: 'test_kowalski', snowpit: null, notes: 'Cycle after 4 days of storm. Broke mature trees in the runout.', forest_from: 700, truth: { alpha: 19, width: 1.05 } },
  { id: 'av-12', date: '2025-12-28', zone: 'Southern San Juan', size: 'D2', problem: 'Storm slab', trigger: 'N', slab_cm: 55, density: 140, weak_layer: 'PP', character: 'Dry', observer: 'test_whitfield', snowpit: null, notes: 'Storm slab cycle, many similar on east aspects.', forest_from: 300, truth: { alpha: 25, width: 0.95 } },
  { id: 'av-13', date: '2026-04-12', zone: 'Steamboat & Flat Tops', size: 'D2', problem: 'Wet slab', trigger: 'N', slab_cm: 45, density: 380, weak_layer: 'MF', character: 'Wet', observer: 'test_okafor', snowpit: null, notes: 'Afternoon wet slab after the first hard freeze failed.', forest_from: 380, truth: { alpha: 22.5, width: 0.85 } },
  { id: 'av-14', date: '2026-03-19', zone: 'Sangre de Cristo', size: 'D3', problem: 'Wind slab', trigger: 'N', slab_cm: 80, density: 270, weak_layer: 'DF', character: 'Dry', observer: 'test_lindqvist', snowpit: null, notes: 'Hard wind slab, crown 80 cm. Seen two days after.', forest_from: null, truth: { alpha: 21, width: 1.0 } },
  { id: 'av-15', date: '2026-03-04', zone: 'Front Range', size: 'D3', problem: 'Persistent slab', trigger: 'AE', slab_cm: 75, density: 250, weak_layer: 'FC', character: 'Dry', observer: 'demo', snowpit: 'PIT-05', notes: 'Explosive control. Debris stopped 30 m short of the road.', forest_from: 420, truth: { alpha: 22, width: 1.0 } },
]

/** The snow profiles an event can link to (the mockup's own list). */
export const SAVED_PITS = [
  { code: 'PIT-03', label: 'PIT-03 · Berthoud Pass · Dec 13' },
  { code: 'PIT-04', label: 'PIT-04 · Independence Pass · Jan 8' },
  { code: 'PIT-05', label: 'PIT-05 · Berthoud Pass · Mar 3' },
  { code: 'PIT-07', label: 'PIT-07 · Cameron Pass · Feb 1' },
  { code: 'PIT-09', label: 'PIT-09 · Hayden Peak · Feb 13' },
]

// ---------------------------------------------------------------------------
// Local metres and the path's profile.

const M_PER_LAT = 110540
const mPerLon = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180)

interface Frame {
  lon0: number
  lat0: number
  kx: number
  toXY: (p: LonLat) => [number, number]
  toLL: (x: number, y: number) => LonLat
}

function frame(lon0: number, lat0: number): Frame {
  const kx = mPerLon(lat0)
  return {
    lon0,
    lat0,
    kx,
    toXY: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_LAT],
    toLL: (x, y) => [lon0 + x / kx, lat0 + y / M_PER_LAT],
  }
}

interface Profile {
  f: Frame
  // Per point: x, y, cumulative horizontal distance, elevation.
  x: number[]
  y: number[]
  s: number[]
  z: number[]
  length: number
}

function profileOf(line: [number, number, number][]): Profile {
  const f = frame(line[0][0], line[0][1])
  const x: number[] = []
  const y: number[] = []
  const s: number[] = []
  const z: number[] = []
  line.forEach(([lon, lat, e], i) => {
    const [px, py] = f.toXY([lon, lat])
    x.push(px)
    y.push(py)
    z.push(e)
    s.push(i === 0 ? 0 : s[i - 1] + Math.hypot(px - x[i - 1], py - y[i - 1]))
  })
  return { f, x, y, s, z, length: s[s.length - 1] }
}

function at(p: Profile, s: number): { x: number; y: number; z: number; dx: number; dy: number } {
  const n = p.s.length
  let i = 1
  while (i < n - 1 && p.s[i] < s) i++
  const s0 = p.s[i - 1]
  const s1 = p.s[i]
  const t = s1 > s0 ? Math.min(1, Math.max(0, (s - s0) / (s1 - s0))) : 0
  // The direction over a few points either side, so normals don't flicker.
  const a = Math.max(0, i - 3)
  const b = Math.min(n - 1, i + 2)
  const dx = p.x[b] - p.x[a]
  const dy = p.y[b] - p.y[a]
  const m = Math.hypot(dx, dy) || 1
  return {
    x: p.x[i - 1] + (p.x[i] - p.x[i - 1]) * t,
    y: p.y[i - 1] + (p.y[i] - p.y[i - 1]) * t,
    z: p.z[i - 1] + (p.z[i] - p.z[i - 1]) * t,
    dx: dx / m,
    dy: dy / m,
  }
}

/** The slope in degrees at s, over about 40 m. */
function slopeAt(p: Profile, s: number): number {
  const a = Math.max(0, s - 20)
  const b = Math.min(p.length, s + 20)
  if (b <= a) return 0
  return (Math.atan((at(p, a).z - at(p, b).z) / (b - a)) * 180) / Math.PI
}

const sizeNumber = (size: string) => Number(size.replace(/[^\d.]/g, '')) || 2

/** The size class an observed size is calibrated in: D1.5 counts as D2. */
export const sizeClassOf = (size: string): SizeClass => Math.min(5, Math.max(1, Math.ceil(sizeNumber(size)))) as SizeClass

/** The half-width the terrain allows at s: wide in the start zone, narrow in the track, fanning where it flattens. */
function terrainHalfWidth(p: Profile, s: number, size: string, seed: string): number {
  const base = 10 + sizeNumber(size) * 16
  const r = rng(seed)
  const ph1 = r() * 6.28
  const ph2 = r() * 6.28
  const slope = slopeAt(p, s)
  const start = s < 140 ? 1.25 - (s / 140) * 0.45 : 0.8
  const fan = slope < 22 ? 1 + Math.min(1.1, (22 - slope) * 0.07) : 1
  const wobble = 1 + 0.12 * Math.sin(s / 41 + ph1) + 0.07 * Math.sin(s / 17 + ph2)
  return base * start * fan * wobble
}

/** A corridor along the line from 0 to `toe`: the crown straight across, a rounded toe. `hwRight` makes it uneven. */
function corridor(p: Profile, toe: number, hw: (s: number) => number, hwRight: (s: number) => number = hw): Ring {
  const step = 8
  const left: [number, number][] = []
  const right: [number, number][] = []
  for (let s = 0; s <= toe; s += step) {
    const q = at(p, s)
    const taper = s > toe * 0.85 ? 1 - ((s - toe * 0.85) / (toe * 0.15)) * 0.55 : 1
    const w = hw(s) * taper
    const wr = hwRight(s) * taper
    left.push([q.x - q.dy * w, q.y + q.dx * w])
    right.push([q.x + q.dy * wr, q.y - q.dx * wr])
  }
  const end = at(p, toe)
  const wl = hw(toe) * 0.45
  const wr = hwRight(toe) * 0.45
  const cap: [number, number][] = []
  for (let k = 1; k < 6; k++) {
    const a = Math.PI * (k / 6)
    // From the left edge round the toe to the right edge, reaching a little past the toe.
    const side = Math.cos(a) * (Math.cos(a) > 0 ? wl : wr)
    const ahead = Math.sin(a) * Math.min(wl, wr) * 0.5
    cap.push([end.x - end.dy * side + end.dx * ahead, end.y + end.dx * side + end.dy * ahead])
  }
  const ring = [...left, ...cap, ...right.reverse()]
  ring.push(ring[0])
  return ring.map(([x, y]) => p.f.toLL(x, y))
}

// ---------------------------------------------------------------------------
// The two stand-in engines.

const G = 9.81
const tanD = (d: number) => Math.tan((d * Math.PI) / 180)

/** com4FlowPy's stand-in: the toe where the energy line meets the ground. */
function flowToe(p: Profile, flow: FlowParams, forestFrom: number | null, z0 = p.z[0]): number {
  const t = tanD(flow.alpha)
  const extra = flow.forest && forestFrom !== null ? tanD(flow.alpha + flow.forest_weight * 4) - t : 0
  let prev = 0
  for (let s = 4; s <= p.length; s += 4) {
    const loss = s * t + (forestFrom !== null && s > forestFrom ? (s - forestFrom) * extra : 0)
    const h = z0 - at(p, s).z - loss
    if (h < 0 && s > 40) {
      // Between the last positive step and this one.
      return prev + (4 * (z0 - at(p, prev).z - (prev * t + (forestFrom !== null && prev > forestFrom ? (prev - forestFrom) * extra : 0)))) / (4 + Math.abs(h) + 1e-9)
    }
    prev = s
  }
  return p.length
}

/** com1DFA's stand-in: a block sliding under Voellmy friction down the profile. */
function dfaSlide(p: Profile, dfa: DfaParams, z0 = p.z[0]): { toe: number; vMax: number; speed: (s: number) => number } {
  const h = Math.min(3, Math.max(0.2, (dfa.thickness_cm / 100) * Math.sqrt(dfa.density / 250)))
  const ds = 2
  // Snow released above the crown arrives with some speed; below it, the slide starts late.
  let v2 = 2 * G * Math.max(0, z0 - p.z[0]) * 0.5
  const startAt = z0 < p.z[0] ? p.s[p.z.findIndex((z) => z <= z0)] ?? 0 : 0
  let vMax = 0
  const speeds: number[] = []
  let s = startAt
  for (let k = 0; k < startAt; k += ds) speeds.push(0)
  for (; s < p.length; s += ds) {
    const dz = at(p, s).z - at(p, s + ds).z
    const theta = Math.atan2(dz, ds)
    const along = Math.hypot(ds, dz)
    const a = G * (Math.sin(theta) - dfa.mu * Math.cos(theta)) - (G * v2) / (dfa.xsi * h)
    v2 += 2 * a * along
    if (v2 <= 0 && s > 30) break
    v2 = Math.max(0, v2)
    vMax = Math.max(vMax, Math.sqrt(v2))
    speeds.push(Math.sqrt(v2))
  }
  return { toe: Math.min(s, p.length), vMax, speed: (x) => speeds[Math.min(speeds.length - 1, Math.max(0, Math.floor(x / ds)))] ?? 0 }
}

export interface Simulation {
  ring: Ring
  toe: number
  vMax?: number
  pMax?: number
}

function dfaFor(ev: AvEvent, d: DfaParams): DfaParams {
  return d.override ? d : { ...d, thickness_cm: ev.slab_cm, density: ev.density }
}

export function simulate(ev: AvEvent, params: Params): Simulation | null {
  if (!ev.line || ev.line.length < 3) return null
  const p = profileOf(ev.line)
  const z0 = params.release?.kind === 'mask' ? params.release.top_m : p.z[0]
  if (params.engine === 'com4flowpy') {
    const f = params.flow
    const toe = Math.min(p.length, flowToe(p, f, ev.forest_from_m, z0) * (1 + (f.exponent - 8) * 0.012))
    const spread = (8 / f.exponent) ** 0.35
    const ring = corridor(p, toe, (s) => {
      const w = terrainHalfWidth(p, s, ev.size, ev.id)
      // Spreading counts most where the path opens out.
      return w * (slopeAt(p, s) < 25 ? spread : 1 + (spread - 1) * 0.4)
    })
    return { ring, toe }
  }
  const d = dfaFor(ev, params.dfa)
  const { toe, vMax, speed } = dfaSlide(p, d, z0)
  const ring = corridor(p, toe, (s) => terrainHalfWidth(p, s, ev.size, ev.id) * (0.82 + 0.3 * Math.min(1, speed(s) / 18)))
  return { ring, toe, vMax, pMax: (d.density * vMax * vMax) / 1000 }
}

// ---------------------------------------------------------------------------
// Scoring on a grid.

export interface FitGrid {
  cols: number
  rows: number
  // 0 nothing, 1 hit (both), 2 missed (observed only), 3 overshoot (simulated only).
  cells: Uint8Array
  // South-west and north-east corners.
  sw: LonLat
  ne: LonLat
}

function fill(ring: [number, number][], minX: number, minY: number, cell: number, cols: number, rows: number, out: Uint8Array, bit: number) {
  const xs: number[] = []
  for (let j = 0; j < rows; j++) {
    const y = minY + (j + 0.5) * cell
    xs.length = 0
    for (let k = 0; k < ring.length - 1; k++) {
      const [x1, y1] = ring[k]
      const [x2, y2] = ring[k + 1]
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - minX) / cell - 0.5))
      const i1 = Math.min(cols - 1, Math.floor((xs[k + 1] - minX) / cell - 0.5))
      for (let i = i0; i <= i1; i++) out[j * cols + i] |= bit
    }
  }
}

const closed = (r: Ring): Ring => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) ? [...r, r[0]] : r)

/** The overlap of two outlines on a grid of a few metres, with the grid for drawing. */
export function overlap(obs: Ring, sim: Ring, maxCells = 20000): { iou: number; hit: number; miss: number; over: number; grid: FitGrid } {
  const f = frame(obs[0][0], obs[0][1])
  const a = closed(obs).map(f.toXY)
  const b = closed(sim).map(f.toXY)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of [...a, ...b]) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  minX -= 6
  minY -= 6
  maxX += 6
  maxY += 6
  const cell = Math.max(3, Math.sqrt(((maxX - minX) * (maxY - minY)) / maxCells))
  const cols = Math.ceil((maxX - minX) / cell)
  const rows = Math.ceil((maxY - minY) / cell)
  const mask = new Uint8Array(cols * rows)
  fill(a, minX, minY, cell, cols, rows, mask, 1)
  fill(b, minX, minY, cell, cols, rows, mask, 2)
  let hit = 0
  let miss = 0
  let over = 0
  const cells = new Uint8Array(cols * rows)
  for (let i = 0; i < mask.length; i++) {
    const m = mask[i]
    if (m === 3) {
      hit++
      cells[i] = 1
    } else if (m === 1) {
      miss++
      cells[i] = 2
    } else if (m === 2) {
      over++
      cells[i] = 3
    }
  }
  const area = cell * cell
  const union = hit + miss + over
  return {
    iou: union ? hit / union : 0,
    hit: hit * area,
    miss: miss * area,
    over: over * area,
    grid: { cols, rows, cells, sw: f.toLL(minX, minY), ne: f.toLL(minX + cols * cell, minY + rows * cell) },
  }
}

/** How far along the line a ring reaches: its furthest point projected onto the path. */
function reachAlong(p: Profile, ring: Ring): number {
  let best = 0
  for (const ll of ring) {
    const [x, y] = p.f.toXY(ll)
    let bi = 0
    let bd = Infinity
    for (let i = 0; i < p.x.length; i++) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2
      if (d < bd) {
        bd = d
        bi = i
      }
    }
    best = Math.max(best, p.s[bi])
  }
  return best
}

/** The alpha angle from the crown to a point s along the path. */
function alphaTo(p: Profile, s: number): number {
  if (s <= 0) return 0
  return (Math.atan((p.z[0] - at(p, s).z) / s) * 180) / Math.PI
}

export interface Observed {
  toe_m: number
  alpha_deg: number
  length_m: number
  drop_m: number
}

export function observedOf(ev: AvEvent): Observed | null {
  if (!ev.line || !ev.obs) return null
  const p = profileOf(ev.line)
  const toe = reachAlong(p, ev.obs)
  return { toe_m: toe, alpha_deg: alphaTo(p, toe), length_m: toe, drop_m: p.z[0] - at(p, toe).z }
}

const scoreCache = new Map<string, Score>()

export function scoreRun(ev: AvEvent, params: Params): { score: Score; sim: Simulation; grid: FitGrid } | null {
  if (!ev.obs || !ev.line) return null
  const sim = simulate(ev, params)
  if (!sim) return null
  const p = profileOf(ev.line)
  const o = overlap(ev.obs, sim.ring)
  const obsToe = reachAlong(p, ev.obs)
  const simToe = reachAlong(p, sim.ring)
  return {
    sim,
    grid: o.grid,
    score: {
      iou: o.iou,
      dl_m: simToe - obsToe,
      alpha_deg: alphaTo(p, simToe),
      toe_m: simToe,
      v_max: sim.vMax,
      p_max: sim.pMax,
      hit_m2: o.hit,
      miss_m2: o.miss,
      over_m2: o.over,
    },
  }
}

// A cheap key for an event's geometry, so scores are kept until it changes.
const geomKey = (ev: AvEvent) =>
  `${ev.id}|${ev.obs ? ev.obs.length + ':' + ev.obs[0].join(',') + ':' + ev.obs[Math.floor(ev.obs.length / 2)].join(',') : '-'}|${ev.line?.length ?? 0}|${ev.slab_cm}|${ev.density}|${ev.forest_from_m}`

export const paramsKey = (p: Params) =>
  (p.engine === 'com4flowpy'
    ? `f:${p.flow.alpha}:${p.flow.exponent}:${p.flow.forest ? p.flow.forest_weight : 0}`
    : `d:${p.dfa.mu}:${p.dfa.xsi}:${p.dfa.override ? `${p.dfa.thickness_cm}:${p.dfa.density}` : 'ev'}`) +
  (p.release?.kind === 'mask' ? `:m${p.release.top_m}` : '')

export function cachedScore(ev: AvEvent, params: Params): Score | null {
  const k = `${geomKey(ev)}|${paramsKey(params)}`
  const hit = scoreCache.get(k)
  if (hit) return hit
  const r = scoreRun(ev, params)
  if (!r) return null
  scoreCache.set(k, r.score)
  return r.score
}

// ---------------------------------------------------------------------------
// Parameters, defaults, and the shared sweep grid.

export const FLOW_RANGES = {
  alpha: { min: 16, max: 32, step: 0.1, label: 'Alpha angle', unit: '°' },
  exponent: { min: 4, max: 12, step: 0.5, label: 'Spreading exponent', unit: '' },
  forest_weight: { min: 0, max: 1, step: 0.05, label: 'Forest friction', unit: '' },
}

export const DFA_RANGES = {
  mu: { min: 0.1, max: 0.45, step: 0.005, label: 'Friction coefficient (mu)', unit: '' },
  xsi: { min: 500, max: 4000, step: 50, label: 'Turbulent friction (xsi)', unit: 'm/s²' },
  thickness_cm: { min: 10, max: 300, step: 5, label: 'Slab thickness', unit: 'cm' },
  density: { min: 100, max: 500, step: 10, label: 'Slab density', unit: 'kg/m³' },
}

/** Vertex's current defaults for a size class: its alpha, exponent 8, and com1DFA's mu and xsi. */
export function defaultParams(size: string): Params {
  const c = sizeClassOf(size)
  return {
    engine: 'com4flowpy',
    flow: { alpha: DEFAULT_MODEL[alphaKey(c)], exponent: DEFAULT_MODEL.exponent, forest: false, forest_weight: 0.5 },
    dfa: { mu: 0.155, xsi: 4000, override: false, thickness_cm: 50, density: 250 },
  }
}

export const SWEEP_ALPHAS = Array.from({ length: 17 }, (_, i) => 16 + i)
export const SWEEP_EXPONENTS = [4, 6, 8, 10, 12]
export const SWEEP_MUS = [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45]
export const SWEEP_XSIS = [500, 1000, 1500, 2000, 3000, 4000]

/** The grid every event's sweep runs, so a parameter set has a score on every event. */
export function sweepGrid(engine: Engine): Params[] {
  const base = defaultParams('D2')
  if (engine === 'com4flowpy')
    return SWEEP_EXPONENTS.flatMap((exponent) => SWEEP_ALPHAS.map((alpha) => ({ ...base, engine, flow: { ...base.flow, alpha, exponent } })))
  return SWEEP_XSIS.flatMap((xsi) => SWEEP_MUS.map((mu) => ({ ...base, engine, dfa: { ...base.dfa, mu, xsi } })))
}

export const SWEEP_SIZE = sweepGrid('com4flowpy').length + sweepGrid('com1dfa').length

export function paramsLabel(p: Params, ev?: AvEvent): string {
  if (p.engine === 'com4flowpy') {
    const f = p.flow
    return `α ${fmt(f.alpha, 1)}° · exp ${fmt(f.exponent, 1)}${f.forest ? ` · forest ${fmt(f.forest_weight, 2)}` : ''}${p.release ? ' · start cells' : ''}`
  }
  const d = ev ? dfaFor(ev, p.dfa) : p.dfa
  return `μ ${fmt(d.mu, 3)} · ξ ${fmt(d.xsi, 0)}${p.dfa.override ? ` · ${d.thickness_cm} cm · ${d.density} kg/m³` : ''}${p.release ? ' · start cells' : ''}`
}

export const fmt = (n: number, places: number) => String(Number(n.toFixed(places)))

// ---------------------------------------------------------------------------
// Building the sample events.

function aspectOf(line: [number, number, number][]): string {
  const f = frame(line[0][0], line[0][1])
  const end = line[Math.min(line.length - 1, 6)]
  const [x, y] = f.toXY([end[0], end[1]])
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]
}

function buildSample(seed: Seed, index: number): AvEvent | null {
  const path = OBSERVER_PATHS[seed.id]
  if (!path) return null
  const line = path.line
  const p = profileOf(line)
  const truth = seed.truth
  const r = rng(`${seed.id}-obs`)
  const ph = [r(), r(), r(), r()].map((x) => x * 6.28)
  const lobe = r() < 0.5 ? 1 : -1
  // Real debris doesn't stop on the energy line: a toe up to 7% either side of
  // it, and short of the line's end where a valley floor stops it.
  let toe = flowToe(p, { alpha: truth.alpha, exponent: 8, forest: false, forest_weight: 0 }, null) * (1 + (r() - 0.5) * 0.14)
  toe = Math.min(toe, p.length * 0.86)
  // Uneven flanks, and a lobe to one side in the runout.
  const flank = (s: number, a: number, b: number, side: number) => {
    const q = Math.max(0, (s - toe * 0.65) / (toe * 0.35))
    return terrainHalfWidth(p, s, seed.size, seed.id) * truth.width * (1 + 0.24 * Math.sin(s / a + ph[side * 2]) + 0.11 * Math.sin(s / b + ph[side * 2 + 1])) * (1 + lobe * (side ? -0.28 : 0.38) * q)
  }
  const obs = corridor(p, toe, (s) => flank(s, 23, 7.3, 0), (s) => flank(s, 31, 9.1, 1))
  const relLen = Math.min(toe * 0.28, 50 + sizeNumber(seed.size) * 30)
  const rel = corridor(p, relLen, (s) => terrainHalfWidth(p, s, seed.size, seed.id) * truth.width * 1.02)
  // Keep the line a little past the observed toe, as the walk can run on for kilometres.
  const keep = Math.min(p.length, toe * 1.6 + 200)
  const trimmed = line.filter((_, i) => p.s[i] <= keep)
  return {
    id: seed.id,
    code: `AV-${String(index + 1).padStart(2, '0')}`,
    place: path.place,
    date: seed.date,
    zone: seed.zone,
    size: seed.size,
    problem: seed.problem,
    trigger: seed.trigger,
    aspect: aspectOf(line),
    crown_ft: Math.round(line[0][2] * 3.28084),
    slab_cm: seed.slab_cm,
    density: seed.density,
    weak_layer: seed.weak_layer,
    character: seed.character,
    observer: seed.observer,
    snowpit: seed.snowpit,
    notes: seed.notes,
    rel: round6(rel),
    obs: round6(obs),
    line: trimmed,
    forest_from_m: seed.forest_from,
    sample: true,
  }
}

const round6 = (r: Ring): Ring => r.map(([a, b]) => [Number(a.toFixed(6)), Number(b.toFixed(6))])

export const SAMPLE_EVENTS: AvEvent[] = SEEDS.map(buildSample).filter((e): e is AvEvent => e !== null)

// A few hand-tuned runs per sample event, from its observer and others:
// near the truth, as someone dialling in would get.
function sampleAdhoc(ev: AvEvent, seed: Seed): Run[] {
  const r = rng(`${ev.id}-adhoc`)
  const people = [seed.observer, 'test_okafor', 'test_lindqvist', 'test_whitfield']
  const n = 3 + Math.floor(r() * 4)
  const out: Run[] = []
  const day = Date.parse(`${ev.date}T18:00:00Z`)
  for (let i = 0; i < n; i++) {
    const base = defaultParams(ev.size)
    const dfa = r() < 0.35
    const params: Params = dfa
      ? { ...base, engine: 'com1dfa', dfa: { ...base.dfa, mu: Number((0.16 + r() * 0.16).toFixed(3)), xsi: Math.round((900 + r() * 2200) / 50) * 50 } }
      : {
          ...base,
          engine: 'com4flowpy',
          flow: { ...base.flow, alpha: Number((seed.truth.alpha + (r() - 0.5) * 4).toFixed(1)), exponent: [6, 7, 8, 8, 9, 10][Math.floor(r() * 6)], forest: ev.forest_from_m !== null && r() < 0.3 },
        }
    out.push({
      id: `${ev.id}-adhoc-${i}`,
      event_id: ev.id,
      source: 'adhoc',
      by: people[Math.floor(r() * people.length)],
      at: new Date(day + (i + 1) * 3.6e6 * (6 + r() * 20)).toISOString(),
      params,
    })
  }
  return out
}

export const SAMPLE_ADHOC: Run[] = SAMPLE_EVENTS.flatMap((ev) => sampleAdhoc(ev, SEEDS.find((s) => s.id === ev.id)!))

/** An event's sweep, as runs. The sample events were swept two days after they were logged. */
export function sweepRuns(ev: AvEvent, at: string): Run[] {
  return (['com4flowpy', 'com1dfa'] as Engine[]).flatMap((engine) =>
    sweepGrid(engine).map((params) => ({
      id: `${ev.id}-sweep-${paramsKey(params)}`,
      event_id: ev.id,
      source: 'sweep' as const,
      by: 'Grid sweep',
      at,
      params,
    })),
  )
}

export const sampleSweptAt = (ev: AvEvent) => new Date(Date.parse(`${ev.date}T06:00:00Z`) + 2 * 864e5).toISOString()

// ---------------------------------------------------------------------------
// What this browser keeps: events logged or edited here, the runs tried
// here, the best-fit marks, and the sweeps queued here.

const STORE = 'coldsmokelabs.observer.v1'

export interface ObserverStore {
  events: AvEvent[]
  edits: Record<string, Partial<AvEvent>>
  runs: Run[]
  // Event id to the run marked best fit.
  best: Record<string, string>
  // Event id to when its sweep finished (events logged here).
  swept: Record<string, string>
  // Event id to what the sweep read (sweepInputs) when it last ran here.
  sweptInputs: Record<string, string>
}

export const emptyStore = (): ObserverStore => ({ events: [], edits: {}, runs: [], best: {}, swept: {}, sweptInputs: {} })

export function loadStore(): ObserverStore {
  try {
    const raw = window.localStorage.getItem(STORE)
    if (!raw) return emptyStore()
    const s = JSON.parse(raw) as Partial<ObserverStore>
    return {
      events: Array.isArray(s.events) ? s.events : [],
      edits: s.edits && typeof s.edits === 'object' ? s.edits : {},
      runs: Array.isArray(s.runs) ? s.runs : [],
      best: s.best && typeof s.best === 'object' ? s.best : {},
      swept: s.swept && typeof s.swept === 'object' ? s.swept : {},
      sweptInputs: s.sweptInputs && typeof s.sweptInputs === 'object' ? s.sweptInputs : {},
    }
  } catch {
    return emptyStore()
  }
}

export function saveStore(s: ObserverStore) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(s))
  } catch {
    // Storage full or blocked: the mockup still works until the page closes.
  }
}

export function allEvents(store: ObserverStore): AvEvent[] {
  return [...SAMPLE_EVENTS.map((e) => ({ ...e, ...(store.edits[e.id] ?? {}) })), ...store.events]
}

export function runsFor(ev: AvEvent, store: ObserverStore): Run[] {
  const sweptAt = store.swept[ev.id] ?? (ev.sample ? sampleSweptAt(ev) : undefined)
  return [
    ...(ev.sample ? SAMPLE_ADHOC.filter((r) => r.event_id === ev.id) : []),
    ...store.runs.filter((r) => r.event_id === ev.id),
    ...(sweptAt ? sweepRuns(ev, sweptAt) : []),
  ]
}

/** An event's runs with their scores and codes: ad-hoc runs RUN-01 on in time order, sweep runs SWP-001 on in grid order. */
export function scoredRuns(ev: AvEvent, store: ObserverStore): ScoredRun[] {
  const runs = runsFor(ev, store)
  const adhoc = runs.filter((r) => r.source === 'adhoc').sort((a, b) => a.at.localeCompare(b.at))
  const sweep = runs.filter((r) => r.source === 'sweep')
  const out: ScoredRun[] = []
  adhoc.forEach((r, i) => {
    const score = cachedScore(ev, r.params)
    if (score) out.push({ ...r, score, code: `RUN-${String(i + 1).padStart(2, '0')}` })
  })
  sweep.forEach((r, i) => {
    const score = cachedScore(ev, r.params)
    if (score) out.push({ ...r, score, code: `SWP-${String(i + 1).padStart(3, '0')}` })
  })
  return out
}

export const nextRunCode = (ev: AvEvent, store: ObserverStore) =>
  `RUN-${String(runsFor(ev, store).filter((r) => r.source === 'adhoc').length + 1).padStart(2, '0')}`

// ---------------------------------------------------------------------------
// The dataset: size classes and parameter sets across events.

export interface Filters {
  zone: string
  problem: string
  character: '' | Character
}

export const matches = (ev: AvEvent, f: Filters) =>
  (!f.zone || ev.zone === f.zone) && (!f.problem || ev.problem === f.problem) && (!f.character || ev.character === f.character)

export const median = (xs: number[]) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface SetScore {
  params: Params
  key: string
  iou: number
  dl: number
  n: number
}

/** Each grid set's median score over the given events (only the swept ones count). */
export function setScores(events: AvEvent[], engine: Engine, store: ObserverStore): SetScore[] {
  const swept = events.filter((e) => isSwept(e, store))
  return sweepGrid(engine).map((params) => {
    const scores = swept.map((e) => cachedScore(e, params)).filter((s): s is Score => !!s)
    return {
      params,
      key: paramsKey(params),
      iou: median(scores.map((s) => s.iou)),
      dl: median(scores.map((s) => s.dl_m)),
      n: scores.length,
    }
  })
}

export const leader = (sets: SetScore[]) => sets.reduce<SetScore | null>((b, s) => (s.n && (!b || s.iou > b.iou) ? s : b), null)

/** The grid set nearest the size class's current default. */
export function defaultSetKey(engine: Engine, c: SizeClass): string {
  const d = defaultParams(`D${c}`)
  const grid = sweepGrid(engine)
  const dist = (p: Params) =>
    engine === 'com4flowpy'
      ? Math.abs(p.flow.alpha - d.flow.alpha) * 10 + Math.abs(p.flow.exponent - d.flow.exponent)
      : Math.abs(p.dfa.mu - d.dfa.mu) * 100 + Math.abs(p.dfa.xsi - d.dfa.xsi) / 100
  return paramsKey(grid.reduce((b, p) => (dist(p) < dist(b) ? p : b)))
}

export interface TrendPoint {
  date: string
  event: AvEvent
  n: number
  leader: SetScore
  // The default set's median over the same events.
  default_iou: number
  changed: boolean
}

/** As a size class's events came in, by date: which set led, and how the default did. */
export function trend(events: AvEvent[], engine: Engine, store: ObserverStore, c: SizeClass): TrendPoint[] {
  const sorted = [...events].filter((e) => isSwept(e, store)).sort((a, b) => a.date.localeCompare(b.date))
  const dk = defaultSetKey(engine, c)
  const out: TrendPoint[] = []
  for (let k = 1; k <= sorted.length; k++) {
    const sets = setScores(sorted.slice(0, k), engine, store)
    const l = leader(sets)
    if (!l) continue
    out.push({
      date: sorted[k - 1].date,
      event: sorted[k - 1],
      n: k,
      leader: l,
      default_iou: sets.find((s) => s.key === dk)?.iou ?? NaN,
      changed: !out.length || out[out.length - 1].leader.key !== l.key,
    })
  }
  return out
}

export const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '–')
export const signedM = (m: number) => (Number.isFinite(m) ? `${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(Math.round(m))} m` : '–')

/** A new event logged in this browser, with no outlines yet. */
export function newEvent(store: ObserverStore): AvEvent {
  const n = SAMPLE_EVENTS.length + store.events.length + 1
  return {
    id: `local-${Date.now().toString(36)}`,
    code: `AV-${String(n).padStart(2, '0')}`,
    place: 'New event',
    date: new Date().toISOString().slice(0, 10),
    zone: 'Front Range',
    size: 'D2',
    problem: 'Persistent slab',
    trigger: 'AS',
    aspect: 'NE',
    crown_ft: 0,
    slab_cm: 50,
    density: 250,
    weak_layer: 'FC',
    character: 'Dry',
    observer: 'demo',
    snowpit: null,
    notes: '',
    rel: null,
    obs: null,
    line: null,
    forest_from_m: null,
    sample: false,
  }
}

/** The axis for an event drawn by hand: from the release's middle through the far end of the outline, and on a little. */
export function axisFor(rel: Ring, obs: Ring): LonLat[] {
  const c: LonLat = [rel.reduce((a, p) => a + p[0], 0) / rel.length, rel.reduce((a, p) => a + p[1], 0) / rel.length]
  const f = frame(c[0], c[1])
  const far = obs.map(f.toXY).reduce((b, p) => (Math.hypot(p[0], p[1]) > Math.hypot(b[0], b[1]) ? p : b), [0, 0] as [number, number])
  const len = Math.hypot(far[0], far[1]) * 1.4
  const ux = far[0] / (Math.hypot(far[0], far[1]) || 1)
  const uy = far[1] / (Math.hypot(far[0], far[1]) || 1)
  // Start at the release's top edge: the release point furthest up the axis.
  const top = Math.min(...rel.map(f.toXY).map(([x, y]) => x * ux + y * uy))
  const pts: LonLat[] = []
  for (let s = top; s <= len; s += 12) pts.push(f.toLL(ux * s, uy * s))
  return pts
}

export const isSwept = (e: AvEvent, store: ObserverStore) => !!e.obs && !!e.line && (e.sample || !!store.swept[e.id])

/** Whether every grid set has a score cached for these events. */
export const isWarm = (events: AvEvent[]) =>
  events.every((e) => !e.obs || !e.line || scoreCache.has(`${geomKey(e)}|${paramsKey(sweepGrid('com1dfa')[sweepGrid('com1dfa').length - 1])}`))

/** Scores every event's grid a slice at a time, so the page keeps answering. */
export function warmScores(events: AvEvent[], onProgress: (done: number, total: number) => void): () => void {
  const todo = events.filter((e) => e.obs && e.line)
  const grid = [...sweepGrid('com4flowpy'), ...sweepGrid('com1dfa')]
  let i = 0
  let stopped = false
  const step = () => {
    if (stopped) return
    const t = performance.now()
    while (i < todo.length && performance.now() - t < 30) {
      for (const p of grid) cachedScore(todo[i], p)
      i++
    }
    onProgress(i, todo.length)
    if (i < todo.length) window.setTimeout(step, 0)
  }
  window.setTimeout(step, 0)
  return () => {
    stopped = true
  }
}

// ---------------------------------------------------------------------------
// The start mask: Vertex's start cells around an event's release, to see
// how much of what released the release rule would have started from. The
// slope comes from the terrain tiles by Horn's 3 x 3 kernel on a 10 m grid
// (the roadmap's one slope method); the rule here is the slope alone, 30° to
// 60°, since an observed event names no problem aspects.

export const START_SLOPE = { min: 30, max: 60 }
const MASK_CELL = 10
const MASK_MARGIN = 120
// How far from the release a start cell can set the top of a "start cells" run.
const MASK_NEAR = 60

export interface StartMask {
  // The share of the release's cells that are start cells.
  share: number
  rel_cells: number
  in_cells: number
  // The highest start cell within MASK_NEAR of the release, m, or null for none.
  top_m: number | null
  // Start cells are 4.
  grid: FitGrid
}

const ringKey = (r: Ring) => r.map((p) => p.join(',')).join(';')
const maskPending = new Map<string, Promise<StartMask>>()
const maskDone = new Map<string, StartMask>()

/** The start mask already worked out for a release, if it has been. */
export const knownMask = (rel: Ring | null) => (rel ? maskDone.get(ringKey(rel)) : undefined)

export function startMask(rel: Ring, read: TileReader = browserTiles): Promise<StartMask> {
  const key = ringKey(rel)
  let p = maskPending.get(key)
  if (!p) {
    p = computeMask(rel, read).then((m) => {
      maskDone.set(key, m)
      return m
    })
    p.catch(() => maskPending.delete(key))
    maskPending.set(key, p)
  }
  return p
}

async function computeMask(rel: Ring, read: TileReader): Promise<StartMask> {
  const f = frame(rel[0][0], rel[0][1])
  const xy = closed(rel).map(f.toXY)
  const xs = xy.map((q) => q[0])
  const ys = xy.map((q) => q[1])
  const rx0 = Math.min(...xs)
  const rx1 = Math.max(...xs)
  const ry0 = Math.min(...ys)
  const ry1 = Math.max(...ys)
  const minX = rx0 - MASK_MARGIN
  const minY = ry0 - MASK_MARGIN
  const cols = Math.ceil((rx1 - rx0 + 2 * MASK_MARGIN) / MASK_CELL)
  const rows = Math.ceil((ry1 - ry0 + 2 * MASK_MARGIN) / MASK_CELL)
  const W = cols + 2
  const pos: LonLat[] = []
  for (let j = -1; j <= rows; j++) for (let i = -1; i <= cols; i++) pos.push(f.toLL(minX + (i + 0.5) * MASK_CELL, minY + (j + 0.5) * MASK_CELL))
  const sampler = new Sampler(read)
  await sampler.prefetch(pos)
  const z = await Promise.all(pos.map(([lon, lat]) => sampler.elevation(lon, lat)))
  const Z = (i: number, j: number) => z[(j + 1) * W + (i + 1)]
  const inRel = new Uint8Array(cols * rows)
  fill(xy, minX, minY, MASK_CELL, cols, rows, inRel, 1)
  const cells = new Uint8Array(cols * rows)
  let relN = 0
  let inN = 0
  let top: number | null = null
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      // Rows run south to north, so j + 1 is the row to the north.
      const a = Z(i - 1, j + 1)
      const b = Z(i, j + 1)
      const c = Z(i + 1, j + 1)
      const d = Z(i - 1, j)
      const e = Z(i + 1, j)
      const g = Z(i - 1, j - 1)
      const h = Z(i, j - 1)
      const k = Z(i + 1, j - 1)
      const dzdx = (c + 2 * e + k - (a + 2 * d + g)) / (8 * MASK_CELL)
      const dzdy = (a + 2 * b + c - (g + 2 * h + k)) / (8 * MASK_CELL)
      const slope = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI
      const start = slope >= START_SLOPE.min && slope <= START_SLOPE.max
      const idx = j * cols + i
      if (start) cells[idx] = 4
      if (inRel[idx]) {
        relN++
        if (start) inN++
      }
      const x = minX + (i + 0.5) * MASK_CELL
      const y = minY + (j + 0.5) * MASK_CELL
      if (start && x > rx0 - MASK_NEAR && x < rx1 + MASK_NEAR && y > ry0 - MASK_NEAR && y < ry1 + MASK_NEAR) top = Math.max(top ?? -Infinity, Z(i, j))
    }
  }
  return {
    share: relN ? inN / relN : 0,
    rel_cells: relN,
    in_cells: inN,
    top_m: top,
    grid: { cols, rows, cells, sw: f.toLL(minX, minY), ne: f.toLL(minX + cols * MASK_CELL, minY + rows * MASK_CELL) },
  }
}

// ---------------------------------------------------------------------------
// When a sweep is out of date. A sweep reads the outlines, the path, and the
// snowpack (com1DFA's slab), so it needs running again only when one of
// those changes, or the engines do. Rarely, and it's expensive.

export const SWEEP_COUNTS = { com4flowpy: SWEEP_ALPHAS.length * SWEEP_EXPONENTS.length, com1dfa: SWEEP_MUS.length * SWEEP_XSIS.length }
// The real engines' time per run on one core, for the cost in the confirmation.
export const RUN_MINUTES: Record<Engine, number> = { com4flowpy: 2, com1dfa: 10 }
export const SWEEP_HOURS = Math.round((SWEEP_COUNTS.com4flowpy * RUN_MINUTES.com4flowpy + SWEEP_COUNTS.com1dfa * RUN_MINUTES.com1dfa) / 60)

export const sweepInputs = (ev: AvEvent) =>
  [ev.rel ? ringKey(ev.rel) : '-', ev.obs ? ringKey(ev.obs) : '-', ev.line?.length ?? 0, ev.slab_cm, ev.density].join('|')

/** When the event was last swept, and whether what the sweep reads has changed since. */
export function sweepState(ev: AvEvent, store: ObserverStore): { at: string | null; stale: boolean } {
  const at = store.swept[ev.id] ?? (ev.sample ? sampleSweptAt(ev) : null)
  if (!at) return { at: null, stale: false }
  const original = SAMPLE_EVENTS.find((e) => e.id === ev.id)
  const ran = store.sweptInputs[ev.id] ?? (original ? sweepInputs(original) : undefined)
  return { at, stale: ran !== undefined && ran !== sweepInputs(ev) }
}
