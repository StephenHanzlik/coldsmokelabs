// Writes src/api/tetonRoute.ts, the demo's Teton Pass tour: a line drawn by
// hand in the Route planner, in the valley west of the pass. It climbs from
// the pass, drops to a saddle, climbs to a high point at about 9,000 ft,
// skis the valley, and skins back up to the pass.
// Run from frontend/:  node scripts/make_teton_demo.mjs
//
// The planned route is the drawn points made dense to a point every 20 m with
// terrain elevations (AWS Terrain Tiles, z14, read here over the network), as
// the app fills in a drawn route, and it keeps the drawn points, so it can be
// reshaped in the planner. The GPS track follows the same line: where the
// line climbs, a skin track with a little wander, as a phone records it, and
// switchbacks on the steep legs; where it drops, ski turns drawn by hand (a
// point at the end of each turn); a stop at each change; and times at a
// touring pace. The random numbers are seeded, so a rerun writes the same
// file.

import { inflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const Z = 14
const BBOX = [-110.975, 43.485, -110.950, 43.502] // W, S, E, N
const START = Date.parse('2026-11-18T15:30:00Z') // 08:30 MST, at the pass

// The points drawn in the Route planner, [lon, lat].
const DRAWN = [
  [-110.955894,43.497812],
  [-110.957146,43.496264],
  [-110.957476,43.494762],
  [-110.958498,43.493548],
  [-110.961629,43.493002],
  [-110.964833,43.491337],
  [-110.967315,43.491037],
  [-110.967666,43.490416],
  [-110.969155,43.488867],
  [-110.969286,43.48826],
  [-110.966887,43.488674],
  [-110.965942,43.489599],
  [-110.965264,43.489599],
  [-110.963984,43.490217],
  [-110.962544,43.490506],
  [-110.962539,43.49185],
  [-110.962126,43.493716],
  [-110.9623,43.495444],
  [-110.962224,43.496995],
  [-110.961199,43.497548],
  [-110.960188,43.498147],
  [-110.958134,43.498272],
  [-110.957482,43.498115],
  [-110.956745,43.497864],
  [-110.956251,43.497884],
  [-110.955775,43.497819],
]

// --- Terrain -------------------------------------------------------------------

const tx = (lon) => ((lon + 180) / 360) * 2 ** Z
const ty = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z

function readRgbPng(bytes) {
  let pos = 8
  const idat = []
  let width = 0
  while (pos < bytes.length) {
    const len = bytes.readUInt32BE(pos)
    const type = bytes.toString('ascii', pos + 4, pos + 8)
    const data = bytes.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') width = data.readUInt32BE(0)
    if (type === 'IDAT') idat.push(data)
    pos += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * 3
  const out = new Uint8Array(width * stride)
  for (let r = 0; r < width; r++) {
    const f = raw[r * (stride + 1)]
    const line = raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const a = i >= 3 ? out[r * stride + i - 3] : 0
      const b = r > 0 ? out[(r - 1) * stride + i] : 0
      const c = r > 0 && i >= 3 ? out[(r - 1) * stride + i - 3] : 0
      let v = line[i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[r * stride + i] = v & 255
    }
  }
  return out
}

const tiles = new Map()
for (let x = Math.floor(tx(BBOX[0])); x <= Math.floor(tx(BBOX[2])); x++) {
  for (let y = Math.floor(ty(BBOX[3])); y <= Math.floor(ty(BBOX[1])); y++) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)
    if (!res.ok) throw new Error(`tile ${x}/${y}: ${res.status}`)
    tiles.set(`${x}/${y}`, readRgbPng(Buffer.from(await res.arrayBuffer())))
  }
}

function raw(px, py) {
  const t = tiles.get(`${Math.floor(px / 256)}/${Math.floor(py / 256)}`)
  const k = ((py % 256) * 256 + (px % 256)) * 3
  return t[k] * 256 + t[k + 1] + t[k + 2] / 256 - 32768
}

// Bilinear, between pixel centres, as the app reads the tiles.
function elevation(lon, lat) {
  const x = tx(lon) * 256 - 0.5
  const y = ty(lat) * 256 - 0.5
  const i = Math.floor(x)
  const j = Math.floor(y)
  const fx = x - i
  const fy = y - j
  return (raw(i, j) * (1 - fx) + raw(i + 1, j) * fx) * (1 - fy) + (raw(i, j + 1) * (1 - fx) + raw(i + 1, j + 1) * fx) * fy
}

// --- Geometry ------------------------------------------------------------------

const M_LON = 111320 * Math.cos((43.493 * Math.PI) / 180)
const M_LAT = 110540
const dist = (a, b) => Math.hypot((b[0] - a[0]) * M_LON, (b[1] - a[1]) * M_LAT)

// Points every `step` metres along a line, with the distance to each.
function along(line, step) {
  const out = [{ p: line[0], d: 0, dir: [0, 0] }]
  let d = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const len = dist(a, b)
    const dir = [((b[0] - a[0]) * M_LON) / len, ((b[1] - a[1]) * M_LAT) / len]
    const n = Math.max(1, Math.round(len / step))
    for (let k = 1; k <= n; k++) {
      const t = k / n
      out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d: d + len * t, dir })
    }
    d += len
  }
  return out
}

let seed = 20250208
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

const r6 = (v) => Math.round(v * 1e6) / 1e6
const r1 = (v) => Math.round(v * 10) / 10

// --- The planned route: the drawn line -------------------------------------------

const planned = along(DRAWN, 20).map(({ p }) => [r6(p[0]), r6(p[1]), r1(elevation(p[0], p[1]))])

// --- The GPS track ---------------------------------------------------------------

const track = []
let clock = START
let wander = 0
let eleNoise = 0

function record(p, ms, sideways = 0, dir = [0, 0], noisy = true) {
  wander = Math.max(-9, Math.min(9, wander * 0.93 + (rand() - 0.5) * 3.2))
  eleNoise = eleNoise * 0.8 + (rand() - 0.5) * 0.8
  // Sideways is metres to the right of the direction of travel.
  const off = sideways + (noisy ? wander : 0)
  const lon = p[0] + (dir[1] * off) / M_LON
  const lat = p[1] - (dir[0] * off) / M_LAT
  clock += ms
  track.push([r6(lon), r6(lat), Math.round(elevation(lon, lat) + eleNoise), Math.round((clock - START) / 1000)])
}

// Skinning, a point every 8 m, at 2.5 km/h plus a minute for each 10 m of
// climb. Where the line is steeper than about 15°, the skin track switchbacks
// across it.
function skin(line) {
  const pts = along(line, 8)
  const total = pts[pts.length - 1].d
  const rise = elevation(...line[line.length - 1]) - elevation(...line[0])
  const steep = rise / total > Math.tan((15 * Math.PI) / 180)
  let side = 1
  let nextTurn = 50
  for (let i = 1; i < pts.length; i++) {
    const { p, d, dir } = pts[i]
    let sideways = 0
    if (steep && d < total - 30) {
      // A switchback every 50 to 70 m, 25 m to either side.
      if (d >= nextTurn) {
        side = -side
        nextTurn = d + 50 + rand() * 20
      }
      const legStart = nextTurn - 60
      sideways = side * 25 * Math.min(1, Math.max(0, (d - legStart) / 30)) - side * 25 * Math.min(1, Math.max(0, (nextTurn - d) / 30) - 1)
    }
    const up = Math.max(0, elevation(...p) - elevation(...pts[i - 1].p))
    record(p, ((8 / 0.69 + up * 6) * 1000) * (0.85 + rand() * 0.3), sideways, dir)
  }
}

// Skiing, as the phone recorded it: turns of every size, a point at the end
// of each, and the whole line drifting off the planned one and back, as a
// skier picks a way through the trees.
function ski(line) {
  const pts = along(line, 1)
  const total = pts[pts.length - 1].d
  let d = 0
  let side = 1
  let drift = 0
  while (d < total) {
    const next = Math.min(total, d + 14 + rand() * 30)
    const { p, dir } = pts[Math.min(pts.length - 1, Math.round(next))]
    drift = Math.max(-28, Math.min(28, drift * 0.85 + (rand() - 0.5) * 14))
    // Fade the drift out over the last 60 m, to finish where the line does.
    const fade = Math.min(1, (total - next) / 60)
    const width = next >= total ? 0 : ((3 + rand() * 14) * side + drift) * fade
    record(p, ((next - d) / 3.5) * 1000 * (0.7 + rand() * 0.6), width, dir, false)
    // Now and then two turns the same way: a traverse around a tree well.
    if (rand() > 0.15) side = -side
    d = next
  }
}

// A stop in one spot: transitions, a test, a bite to eat.
function stop(at, minutes) {
  for (let k = 0; k < Math.round(minutes / 2); k++) record(at, 115_000 + rand() * 10_000, 0, [0, 0], false)
}

// The line in parts: up to a drawn point where it starts down, and down to one
// where it starts up.
const ele = DRAWN.map((q) => elevation(...q))
const turns = [0]
for (let i = 1; i < DRAWN.length - 1; i++) if (Math.sign(ele[i] - ele[i - 1]) !== Math.sign(ele[i + 1] - ele[i])) turns.push(i)
turns.push(DRAWN.length - 1)

const tops = []
record(DRAWN[0], 0)
for (let k = 1; k < turns.length; k++) {
  const part = DRAWN.slice(turns[k - 1], turns[k] + 1)
  const climbing = ele[turns[k]] > ele[turns[k - 1]]
  if (climbing) skin(part)
  else ski(part)
  if (k < turns.length - 1) {
    if (climbing) tops.push(track.length - 1)
    // Skins off at a top (longer at the high point, with the test), on at a bottom.
    stop(DRAWN[turns[k]], climbing ? (ele[turns[k]] === Math.max(...ele) ? 14 : 4) : 6)
  }
}
const high = tops.reduce((best, i) => (track[i][2] > track[best][2] ? i : best), tops[0])

// --- Write ---------------------------------------------------------------------

const fmt = (rows) => rows.map((r) => `  [${r.join(',')}]`).join(',\n')
const src = `// GENERATED by scripts/make_teton_demo.mjs: the demo's Teton Pass tour, a
// line drawn in the Route planner in the valley west of the pass.
// Elevations are from the AWS Terrain Tiles. See the script for how the GPS
// track is made.

// The planned route: [lon, lat, elevation m], a point every 20 m.
export const TETON_PLANNED: [number, number, number][] = [
${fmt(planned)},
]

// The GPS track: [lon, lat, elevation m, seconds since 08:30 MST].
export const TETON_TRACK: [number, number, number, number][] = [
${fmt(track)},
]

// The drawn points, kept on the planned route so it can be reshaped.
export const TETON_DRAWN: [number, number][] = ${JSON.stringify(DRAWN)}

// The track's points: the first top (the observation), and the high point,
// where the test was done.
export const TETON_FIRST_TOP_INDEX = ${tops[0]}
export const TETON_TEST_INDEX = ${high + 3}
`
writeFileSync(new URL('../src/api/tetonRoute.ts', import.meta.url), src)
console.log(`planned ${planned.length} points, track ${track.length} points, ${Math.round((clock - START) / 60000)} min`)
