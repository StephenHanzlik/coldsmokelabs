// Writes src/api/observerPaths.ts: the fall lines of the Observer mockup's
// sample avalanche events, on the AWS Terrain Tiles (z13, read here over the
// network). Run from frontend/:  node scripts/make_observer_paths.mjs
//
// Each event starts from a rough point near a steep Colorado face. The
// script finds the highest cell within SEARCH_M of it whose slope is 35° to
// 45° and whose fall line drops at least MIN_DROP_M, then walks that fall
// line down the terrain (the smoothed gradient, with some persistence, as a
// flow keeps its direction) until the ground flattens. The line is what the
// mockup's simulated runs and observed outlines are drawn along, so they sit
// on real slopes. The names say only where the face is, not which named
// path it is.

import { inflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const Z = 13
const SEARCH_M = 1500
const MIN_DROP_M = 220
const STEP_M = 12

// id, the place, and a rough point near the face: [lon, lat].
const EVENTS = [
  ['av-01', 'Berthoud Pass, east side', [-105.775, 39.806]],
  ['av-02', 'Loveland Pass, west ridge', [-105.893, 39.668]],
  ['av-03', 'Mount Sniktau, east face', [-105.857, 39.679]],
  ['av-04', 'Cameron Pass, Diamond Peaks', [-105.875, 40.535]],
  ['av-05', 'Tenmile Range, Peak 1', [-106.075, 39.566]],
  ['av-06', 'Vail Pass, Uneva Peak', [-106.18, 39.548]],
  ['av-07', 'Independence Pass, north side', [-106.565, 39.115]],
  ['av-08', 'Maroon Creek, Hayden Peak', [-106.84, 39.07]],
  ['av-09', 'Gothic Mountain, east face', [-106.99, 38.955]],
  ['av-10', 'Red Mountain Pass, east of US 550', [-107.66, 37.9]],
  ['av-11', 'Coal Bank Pass, Engineer Mountain', [-107.795, 37.7]],
  ['av-12', 'Wolf Creek Pass, Treasure Mountain', [-106.85, 37.47]],
  ['av-13', 'Park Range, Mount Zirkel south', [-106.663, 40.83]],
  ['av-14', 'Sangre de Cristo, Mount Blanca north', [-105.485, 37.585]],
  ['av-15', 'Berthoud Pass, Second Creek', [-105.765, 39.815]],
]

const N = 2 ** Z
const tx = (lon) => ((lon + 180) / 360) * N
const ty = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * N
const lonOf = (x) => (x / N) * 360 - 180
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI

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
  const elev = new Float64Array(width * width)
  for (let i = 0; i < width * width; i++) elev[i] = out[i * 3] * 256 + out[i * 3 + 1] + out[i * 3 + 2] / 256 - 32768
  return elev
}

const tiles = new Map()
async function tile(x, y) {
  const k = `${x}/${y}`
  if (!tiles.has(k)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)
    if (!res.ok) throw new Error(`tile ${k}: ${res.status}`)
    tiles.set(k, readRgbPng(Buffer.from(await res.arrayBuffer())))
  }
  return tiles.get(k)
}

// Every tile within 3 km of a point, loaded before the walk reads them.
async function load(lon, lat) {
  const d = 3000 / (111320 * Math.cos((lat * Math.PI) / 180))
  const e = 3000 / 110540
  for (let x = Math.floor(tx(lon - d)); x <= Math.floor(tx(lon + d)); x++)
    for (let y = Math.floor(ty(lat + e)); y <= Math.floor(ty(lat - e)); y++) await tile(x, y)
}

// Bilinear elevation at a pixel position in world tile space.
function elevAt(px, py) {
  const gx = px * 256 - 0.5
  const gy = py * 256 - 0.5
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const fx = gx - x0
  const fy = gy - y0
  const v = (x, y) => {
    const t = tiles.get(`${Math.floor(x / 256)}/${Math.floor(y / 256)}`)
    if (!t) return NaN
    return t[(y % 256) * 256 + (x % 256)]
  }
  return (
    v(x0, y0) * (1 - fx) * (1 - fy) + v(x0 + 1, y0) * fx * (1 - fy) + v(x0, y0 + 1) * (1 - fx) * fy + v(x0 + 1, y0 + 1) * fx * fy
  )
}

// Metres per degree near a latitude.
const mPerLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180)
const M_PER_LAT = 110540

const z = (lon, lat) => elevAt(tx(lon), ty(lat))

// The gradient (dz/dx east, dz/dy north, per metre) over a 30 m baseline,
// which smooths the z13 tiles' steps.
function grad(lon, lat, h = 30) {
  const dl = h / mPerLon(lat)
  const dp = h / M_PER_LAT
  return [(z(lon + dl, lat) - z(lon - dl, lat)) / (2 * h), (z(lon, lat + dp) - z(lon, lat - dp)) / (2 * h)]
}

const slopeDeg = (g) => (Math.atan(Math.hypot(g[0], g[1])) * 180) / Math.PI

function walk(lon, lat) {
  const pts = [[lon, lat, z(lon, lat)]]
  let dir = null
  let flat = 0
  for (let i = 0; i < 400; i++) {
    const g = grad(lon, lat)
    const m = Math.hypot(g[0], g[1])
    if (!(m > 0)) break
    let d = [-g[0] / m, -g[1] / m]
    if (dir) {
      d = [0.55 * d[0] + 0.45 * dir[0], 0.55 * d[1] + 0.45 * dir[1]]
      const n = Math.hypot(d[0], d[1])
      d = [d[0] / n, d[1] / n]
    }
    dir = d
    lon += (d[0] * STEP_M) / mPerLon(lat)
    lat += (d[1] * STEP_M) / M_PER_LAT
    const e = z(lon, lat)
    if (!Number.isFinite(e)) break
    pts.push([lon, lat, e])
    flat = slopeDeg(g) < 9 ? flat + 1 : 0
    if (flat * STEP_M > 160) break
    // Climbing again: the walk has reached a valley floor.
    if (e > pts[pts.length - 2][2] + 1.5) break
  }
  return pts
}

const out = []
for (const [id, place, [lon0, lat0]] of EVENTS) {
  await load(lon0, lat0)
  let best = null
  const stepDeg = 60
  for (let dx = -SEARCH_M; dx <= SEARCH_M; dx += stepDeg) {
    for (let dy = -SEARCH_M; dy <= SEARCH_M; dy += stepDeg) {
      if (dx * dx + dy * dy > SEARCH_M * SEARCH_M) continue
      const lon = lon0 + dx / mPerLon(lat0)
      const lat = lat0 + dy / M_PER_LAT
      const s = slopeDeg(grad(lon, lat))
      if (s < 35 || s > 45) continue
      const e = z(lon, lat)
      if (best && e <= best.e) continue
      const pts = walk(lon, lat)
      const drop = pts[0][2] - pts[pts.length - 1][2]
      if (drop < MIN_DROP_M) continue
      best = { e, pts, drop }
    }
  }
  if (!best) {
    console.warn(`${id}: no face found near ${place}; skipped`)
    continue
  }
  const pts = best.pts.map(([lo, la, e]) => [Number(lo.toFixed(6)), Number(la.toFixed(6)), Math.round(e * 10) / 10])
  console.log(`${id} ${place}: ${pts.length} points, ${Math.round(best.drop)} m drop, crown ${Math.round(best.e)} m`)
  out.push({ id, place, line: pts })
}

const body = out
  .map((e) => `  ${JSON.stringify(e.id)}: {\n    place: ${JSON.stringify(e.place)},\n    line: ${JSON.stringify(e.line)},\n  },`)
  .join('\n')
writeFileSync(
  new URL('../src/api/observerPaths.ts', import.meta.url),
  `// Written by scripts/make_observer_paths.mjs; don't edit by hand.\n//\n// The Observer mockup's sample events: each one's fall line from the crown\n// down, [lon, lat, elevation in m], a point about every ${STEP_M} m on the AWS\n// Terrain Tiles (z${Z}).\n\nexport const OBSERVER_PATHS: Record<string, { place: string; line: [number, number, number][] }> = {\n${body}\n}\n`,
)
