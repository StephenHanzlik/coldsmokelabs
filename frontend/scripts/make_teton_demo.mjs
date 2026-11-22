// Writes src/api/tetonRoute.ts, the demo's Teton Pass tour: two laps in the
// low-angle, south-facing trees below the pass, south of WY 22 at the head of
// Black Canyon. Run from frontend/:  node scripts/make_teton_demo.mjs
//
// The lines were picked on a slope map made from the AWS Terrain Tiles (z14,
// read here over the network), with the highway's line from OpenStreetMap:
// the ski lines keep to about 13° to 24°, and the skin track switchbacks up
// a 20° to 25° slope beside them. The planned route is one lap, made dense
// to a point every 20 m with terrain elevations, as the app fills in a drawn
// route. The GPS track is two laps: a little wander on the skin track, as a
// phone records it, ski turns drawn by hand (a point at the end of each
// turn), and times at a touring pace. The random numbers are seeded, so a
// rerun writes the same file.

import { inflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const Z = 14
const BBOX = [-110.965, 43.488, -110.935, 43.502] // W, S, E, N
const START = Date.parse('2026-11-18T15:30:00Z') // 08:30 MST, at the pass

// Points on the slope map: x and y in its pixels, 0.09° by 0.055° over
// 1049 by 884 from (-111, 43.53).
const ll = ([x, y]) => [Math.round((-111 + (x / 1049) * 0.09) * 1e6) / 1e6, Math.round((43.53 - (y / 884) * 0.055) * 1e6) / 1e6]

const PARKING = [524, 532] // the pass, south of the road
const OUT = [[524, 532], [545, 537], [570, 538], [600, 537]] // below the road to the top of the trees
const LAP1 = [[600, 537], [604, 550], [604, 563], [600, 575], [603, 590], [610, 603], [618, 611]]
// The skin track: switchbacks about 90 m long, up the slope east of the laps.
const switchbacks = (from) => [from, ...Array.from({ length: 9 }, (_, k) => [k % 2 ? 640 + (k % 3) : 656 - (k % 4), 606 - k * 7.4]), [645, 541]]
const SKIN = switchbacks([618, 611])
const LAP2 = [[645, 541], [625, 541], [625, 552], [628, 565], [624, 578], [626, 592], [628, 604], [630, 612]]
const SKIN2 = switchbacks([630, 612])
const BACK = [[645, 541], [620, 537], [590, 535], [560, 535], [530, 533], PARKING]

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

const M_LON = 111320 * Math.cos((43.497 * Math.PI) / 180)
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

// --- The planned route: one lap and back -----------------------------------------

const planLine = [...OUT, ...LAP1.slice(1), ...SKIN.slice(1), ...BACK.slice(1)].map(ll)
const planned = along(planLine, 20).map(({ p }) => [r6(p[0]), r6(p[1]), r1(elevation(p[0], p[1]))])

// --- The GPS track: two laps -------------------------------------------------------

const track = []
let clock = START
let wander = 0
let eleNoise = 0

function record(p, ms, sideways = 0, dir = [0, 0], noisy = true) {
  wander = wander * 0.9 + (rand() - 0.5) * 1.6
  eleNoise = eleNoise * 0.8 + (rand() - 0.5) * 0.8
  // Sideways is metres to the right of the direction of travel.
  const off = sideways + (noisy ? wander : 0)
  const lon = p[0] + (dir[1] * off) / M_LON
  const lat = p[1] - (dir[0] * off) / M_LAT
  clock += ms
  track.push([r6(lon), r6(lat), Math.round(elevation(lon, lat) + eleNoise), Math.round((clock - START) / 1000)])
}

// Skinning, a point every 8 m, at 2.5 km/h plus a minute for each 10 m of climb.
function skin(line) {
  const pts = along(line.map(ll), 8)
  for (let i = 1; i < pts.length; i++) {
    const rise = Math.max(0, elevation(...pts[i].p) - elevation(...pts[i - 1].p))
    record(pts[i].p, ((8 / 0.69 + rise * 6) * 1000) * (0.85 + rand() * 0.3), 0, pts[i].dir)
  }
}

// Skiing, as a person draws it: a point at the end of each turn, straight
// lines between, short turns in the trees.
function ski(line) {
  const pts = along(line.map(ll), 1)
  const total = pts[pts.length - 1].d
  let d = 0
  let side = 1
  while (d < total) {
    const next = Math.min(total, d + 22 + rand() * 14)
    const { p, dir } = pts[Math.min(pts.length - 1, Math.round(next))]
    const width = next >= total ? 0 : (7 + rand() * 6) * side
    record(p, ((next - d) / 3.5) * 1000 * (0.8 + rand() * 0.4), width, dir, false)
    side = -side
    d = next
  }
}

// A stop in one spot: transitions, a test, a bite to eat.
function stop(at, minutes) {
  const p = ll(at)
  for (let k = 0; k < Math.round(minutes / 2); k++) record(p, 115_000 + rand() * 10_000, 0, [0, 0], false)
}

record(ll(PARKING), 0)
skin(OUT)
stop(OUT[OUT.length - 1], 4) // skins off
const lap1Top = track.length - 1
ski(LAP1)
stop(LAP1[LAP1.length - 1], 6) // skins on
skin(SKIN)
stop(SKIN[SKIN.length - 1], 4)
skin(LAP2.slice(0, 2))
// The test: at the top of the second lap, in the trees.
const testIndex = track.length - 1
stop(LAP2[1], 12)
ski(LAP2.slice(1))
stop(LAP2[LAP2.length - 1], 6)
skin(SKIN2)
stop(SKIN2[SKIN2.length - 1], 4)
skin(BACK)

// --- Write ---------------------------------------------------------------------

const fmt = (rows) => rows.map((r) => `  [${r.join(',')}]`).join(',\n')
const src = `// GENERATED by scripts/make_teton_demo.mjs: the demo's Teton Pass tour, two
// laps in the low-angle, south-facing trees below the pass, south of WY 22.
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

// The track's points: the top of the first lap (the observation), and the
// top of the second, where the test was done.
export const TETON_LAP1_TOP_INDEX = ${lap1Top}
export const TETON_TEST_INDEX = ${testIndex}
`
writeFileSync(new URL('../src/api/tetonRoute.ts', import.meta.url), src)
console.log(`planned ${planned.length} points, track ${track.length} points, ${Math.round((clock - START) / 60000)} min`)
