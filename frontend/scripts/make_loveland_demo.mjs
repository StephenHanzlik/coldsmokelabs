// Writes src/api/lovelandRoute.ts, the demo's Loveland Pass tour: up the ridge
// west of the pass to the knob, then the east face and the gully down to US 6
// below the pass. Run from frontend/:  node scripts/make_loveland_demo.mjs
//
// The waypoints were traced from a map of the usual line and placed on the
// AWS Terrain Tiles (z14, read here over the network). The planned route is
// those waypoints made dense to a point every 20 m with terrain elevations,
// as the app fills in a drawn route. The GPS track follows the same line: a
// little wander on the way up, as a phone records it, ski turns on the way
// down drawn by hand (a point at the end of each turn), stops for a pit on
// the ridge's bump and at the top, and times at a touring pace. The random
// numbers are seeded, so a rerun writes the same file.

import { inflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const Z = 14
const BBOX = [-105.91, 39.65, -105.87, 39.675] // W, S, E, N
const START = Date.parse('2026-11-14T15:05:00Z') // 08:05 MST, at the pass

// Up: the ridge from the pass, on its crest, southwest and then west over
// the shoulder and the bump to the summit of the knob.
const UP = [
  [-105.8794,39.6637], [-105.880099,39.662998], [-105.880697,39.662259], [-105.881405,39.661629], [-105.882022,39.660968], [-105.882572,39.660202], [-105.883207,39.659384], [-105.883982,39.658626], [-105.88484,39.65801], [-105.886146,39.657946], [-105.887163,39.65782], [-105.888322,39.658173], [-105.889534,39.658019], [-105.890594,39.658712], [-105.8916,39.658864], [-105.892771,39.659062], [-105.893864,39.659493], [-105.894459,39.660467], [-105.895256,39.661269], [-105.896707,39.661619], [-105.897498,39.662348], [-105.898204,39.663156], [-105.898333,39.664143], [-105.897151,39.664566], [-105.89672,39.66491],
]
// Down: the east face off the summit, then the gully to the road's hairpin.
const DOWN = [
  [-105.89672,39.66491], [-105.895958,39.664195], [-105.894032,39.664343], [-105.892428,39.664294], [-105.891465,39.664689], [-105.890182,39.665184], [-105.888577,39.665777], [-105.887486,39.666074], [-105.886331,39.666767], [-105.885304,39.66741], [-105.8845,39.6679], [-105.8837,39.6682], [-105.8822,39.66836],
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

const M_LON = 111320 * Math.cos((39.66 * Math.PI) / 180)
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

let seed = 20250222
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

const r6 = (v) => Math.round(v * 1e6) / 1e6
const r1 = (v) => Math.round(v * 10) / 10

// --- The planned route ---------------------------------------------------------

const planned = along([...UP, ...DOWN.slice(1)], 20).map(({ p }) => [r6(p[0]), r6(p[1]), r1(elevation(p[0], p[1]))])

// --- The GPS track -------------------------------------------------------------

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

// Up, a point every 8 m, at 2.5 km/h plus a minute for each 10 m of climb.
const up = along(UP, 8)
// The ridge note: on the shoulder, the highest point of the first leg. The
// pit: west of it, on the bump, the highest point before the summit climb.
const highest = (qs) => qs.reduce((best, q) => (elevation(...q) > elevation(...best) ? q : best))
const SHOULDER = highest(UP.slice(0, Math.ceil(UP.length / 2)))
const PIT = highest(UP.slice(Math.ceil(UP.length / 2), UP.length - 4))
const nearestUp = (q) => up.reduce((best, x, i) => (dist(x.p, q) < dist(up[best].p, q) ? i : best), 0)
const shoulderAt = nearestUp(SHOULDER)
const pitAt = nearestUp(PIT)
let shoulderIndex = 0
let pitIndex = 0
record(up[0].p, 0)
for (let i = 1; i < up.length; i++) {
  const rise = Math.max(0, elevation(...up[i].p) - elevation(...up[i - 1].p))
  record(up[i].p, ((8 / 0.69 + rise * 6) * 1000) * (0.85 + rand() * 0.3), 0, up[i].dir)
  if (i === shoulderAt) shoulderIndex = track.length - 1
  // About 20 minutes for the pit.
  if (i === pitAt) {
    pitIndex = track.length + 3
    for (let k = 0; k < 10; k++) record(up[i].p, 115_000 + rand() * 10_000, 0, up[i].dir, false)
  }
}
// The top: the switch to ski mode, about 10 minutes.
const top = UP[UP.length - 1]
const topIndex = track.length
for (let k = 0; k < 5; k++) record(top, 115_000 + rand() * 10_000)

// Down: ski turns as a person draws them on a map, not as a phone records
// them: a point at the end of each turn, straight lines between, wide turns
// on the face and tighter ones in the gully, with two stops to regroup.
const down = along(DOWN, 1)
const total = down[down.length - 1].d
const faceEnd = 470 // metres: where the face meets the gully
const stops = [faceEnd, 850]
let d = 0
let side = 1
while (d < total) {
  const onFace = d < faceEnd
  const step = onFace ? 38 + rand() * 22 : 28 + rand() * 16
  const next = Math.min(total, d + step)
  const last = next >= total
  const { p, dir } = down[Math.min(down.length - 1, Math.round(next))]
  const width = last ? 0 : (onFace ? 12 + rand() * 8 : 6 + rand() * 5) * side
  const speed = onFace ? 4.5 : 6.5
  record(p, ((next - d) / speed) * 1000 * (0.8 + rand() * 0.4), width, dir, false)
  if (stops.some((at) => d < at && next >= at)) for (let k = 0; k < 3; k++) record(p, 40_000, width, dir, false)
  side = -side
  d = next
}

// --- Write ---------------------------------------------------------------------

const fmt = (rows) => rows.map((r) => `  [${r.join(',')}]`).join(',\n')
const src = `// GENERATED by scripts/make_loveland_demo.mjs: the demo's Loveland Pass tour,
// up the ridge west of the pass to the knob, and down the east face and the
// gully to US 6. Elevations are from the AWS Terrain Tiles. See the script
// for how the GPS track is made.

// The planned route: [lon, lat, elevation m], a point every 20 m.
export const LOVELAND_PLANNED: [number, number, number][] = [
${fmt(planned)},
]

// The GPS track: [lon, lat, elevation m, seconds since 08:05 MST].
export const LOVELAND_TRACK: [number, number, number, number][] = [
${fmt(track)},
]

// The track's points: the top of the knob, the ridge note on the shoulder,
// and the pit on the bump.
export const LOVELAND_TOP_INDEX = ${topIndex}
export const LOVELAND_SHOULDER_INDEX = ${shoulderIndex}
export const LOVELAND_PIT_INDEX = ${pitIndex}
`
writeFileSync(new URL('../src/api/lovelandRoute.ts', import.meta.url), src)
console.log(`planned ${planned.length} points, track ${track.length} points, ${Math.round((clock - START) / 60000)} min`)
