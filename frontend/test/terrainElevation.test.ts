import { readFileSync, existsSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { RouteGeoJSON, RouteLineFeature, RoutePosition } from '../src/api/types'
import {
  STEP_M,
  Sampler,
  decodeTerrarium,
  distanceM,
  fillRouteElevations,
  needsElevations,
  withTerrainElevations,
  type TileReader,
} from '../src/map/terrainElevation'

// The fixtures are shared with the Go tests (backend/internal/terrain): the
// Red Lady Bowl samples, the two z13 tiles they touch, and golden files the
// Go tests write from them. Matching those golden files is how the browser
// and the backend are kept in agreement.
const TERRAIN = new URL('../../backend/internal/terrain/testdata/', import.meta.url)
const SAMPLES = new URL('../public/samples/', import.meta.url)

const json = (url: URL) => JSON.parse(readFileSync(url, 'utf8'))

// A Terrarium tile is an 8-bit RGB, non-interlaced PNG; this reads just that.
function readRgbPng(bytes: Buffer): Uint8Array {
  let pos = 8
  const idat: Buffer[] = []
  let width = 0
  let height = 0
  while (pos < bytes.length) {
    const len = bytes.readUInt32BE(pos)
    const type = bytes.toString('ascii', pos + 4, pos + 8)
    const data = bytes.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[9] !== 2 || data[12] !== 0) throw new Error('expected an 8-bit RGB, non-interlaced PNG')
    }
    if (type === 'IDAT') idat.push(data)
    pos += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const bpp = 3
  const stride = width * bpp
  const out = new Uint8Array(height * stride)
  for (let r = 0; r < height; r++) {
    const filter = raw[r * (stride + 1)]
    const line = raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[r * stride + i - bpp] : 0
      const b = r > 0 ? out[(r - 1) * stride + i] : 0
      const c = r > 0 && i >= bpp ? out[(r - 1) * stride + i - bpp] : 0
      let v = line[i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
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

function fixtureTiles(): TileReader & { reads: number } {
  const read = (async (z: number, x: number, y: number) => {
    read.reads++
    const file = new URL(`tiles/${z}/${x}/${y}.png`, TERRAIN)
    if (!existsSync(file)) return null
    return decodeTerrarium(readRgbPng(readFileSync(file)), 3)
  }) as TileReader & { reads: number }
  read.reads = 0
  return read
}

const firstLine = (g: RouteGeoJSON) => g.features.find((f) => f.geometry.type === 'LineString') as RouteLineFeature
const sample = (name: string) => json(new URL(name, SAMPLES)) as RouteGeoJSON

describe('terrain elevations', () => {
  it('agree with the Go copy at every point of the recorded track', async () => {
    const coords = firstLine(sample('red-lady-bowl-recorded.json')).geometry.coordinates
    const golden: number[] = json(new URL('red-lady-recorded-terrain.json', TERRAIN))
    const tiles = fixtureTiles()
    const s = new Sampler(tiles)
    let worst = 0
    const diffs: number[] = []
    for (let i = 0; i < coords.length; i++) {
      const e = await s.elevation(coords[i][0], coords[i][1])
      worst = Math.max(worst, Math.abs(e - golden[i]))
      diffs.push(Math.abs(e - (coords[i][2] as number)))
    }
    expect(golden.length).toBe(coords.length)
    expect(worst).toBeLessThanOrEqual(0.5)
    expect(tiles.reads).toBe(2)
    // And close to the GPS elevations recorded on the day (see the Go test).
    diffs.sort((a, b) => a - b)
    expect(diffs[Math.floor(diffs.length / 2)]).toBeLessThanOrEqual(6)
  })

  it('fill a drawn plan exactly as the Go copy does', async () => {
    const plan = sample('red-lady-bowl-planned.json')
    expect(needsElevations(plan)).toBe(true)
    const orig = firstLine(plan).geometry.coordinates
    const filled = firstLine(await fillRouteElevations(plan, fixtureTiles()))
    const golden: RoutePosition[] = json(new URL('red-lady-planned-filled.json', TERRAIN))

    expect(filled.properties.elevation_source).toBe('terrain')
    const got = filled.geometry.coordinates
    expect(got.length).toBe(golden.length)
    got.forEach((c, i) => {
      expect(Math.abs(c[0] - golden[i][0])).toBeLessThanOrEqual(1e-6)
      expect(Math.abs(c[1] - golden[i][1])).toBeLessThanOrEqual(1e-6)
      expect(Math.abs((c[2] as number) - (golden[i][2] as number))).toBeLessThanOrEqual(0.5)
    })

    // The plan's own points are all still there, in order, unmoved, and
    // nothing is left more than STEP_M apart.
    let next = 0
    for (const c of got) if (next < orig.length && c[0] === orig[next][0] && c[1] === orig[next][1]) next++
    expect(next).toBe(orig.length)
    for (let i = 1; i < got.length; i++) expect(distanceM(got[i - 1], got[i])).toBeLessThanOrEqual(STEP_M + 0.5)
  })

  it('leave elevations from the file alone', async () => {
    const recorded = sample('red-lady-bowl-recorded.json')
    const tiles = fixtureTiles()
    expect(needsElevations(recorded)).toBe(false)
    expect(await fillRouteElevations(recorded, tiles)).toBe(recorded)
    expect(tiles.reads).toBe(0)
  })

  it('interpolate times for the points they add', async () => {
    const track: RouteGeoJSON = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { coordTimes: ['2022-02-20T15:00:00.000Z', '2022-02-20T15:01:00.000Z'] },
          geometry: { type: 'LineString', coordinates: [[-107.023, 38.869], [-107.023, 38.8698]] },
        },
      ],
    }
    const line = firstLine(await fillRouteElevations(track, fixtureTiles()))
    expect(line.geometry.coordinates.length).toBe(6)
    expect(line.properties.coordTimes?.[1]).toBe('2022-02-20T15:00:12.000Z')
  })

  it('send the route without them when a tile is missing', async () => {
    const away: RouteGeoJSON = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-121.8, 48.77], [-121.81, 48.77]] } }],
    }
    await expect(fillRouteElevations(away, fixtureTiles())).rejects.toThrow()
    const warn = console.warn
    console.warn = () => {}
    try {
      expect(await withTerrainElevations(away, fixtureTiles())).toBe(away)
    } finally {
      console.warn = warn
    }
  })
})
