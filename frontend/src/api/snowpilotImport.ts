// Reads a pit exported from SnowPilot into the Snow profile form. SnowPilot
// offers two downloads, and both are read here:
//
// - CAAML (.caaml): the international SnowProfileIACS v6 format. Depths are
//   centimetres from the surface ("top down") or heights above the ground
//   ("bottom up"), each layer a top and a thickness.
// - SnowPilot XML (.xml): its own <Pit_Observation>, measured from the ground
//   in the observer's units, with the elevation in feet.
//
// Only the pit is read. SnowPilot's XML also carries the observer's name,
// email, and phone number; nothing here reads them, so they never reach the
// form or the record.

import { ASPECTS } from './planForm'
import { metresToFeetInput } from './records'
import {
  GRAIN_CLASSES,
  HARDNESS_STEPS,
  Hardness,
  MAX_DEPTH,
  MIN_THICKNESS,
  ProfileDraft,
  ProfileLayer,
  ProfileTest,
  WETNESS,
  isHardness,
  newLayerId,
} from './snowProfile'
import { XmlElement, child, children, readXml, textAt } from './xmlRead'

export interface PitImport {
  draft: ProfileDraft
  // When the pit was dug, as a datetime-local value, if the file says.
  recordedAt: string | null
  // The pit's name in SnowPilot, which becomes the notes' headline.
  name: string
  format: 'CAAML' | 'SnowPilot XML'
  // What didn't carry over exactly, in words, to show after the import.
  changes: string[]
}

export const SNOWPILOT_ACCEPT = '.caaml,.xml,application/xml,text/xml'

const round1 = (n: number) => Math.round(n * 10) / 10

const num = (s: string | undefined): number | null => {
  if (s == null || s.trim() === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

const GRAIN_CODES = new Set(GRAIN_CLASSES.flatMap((c) => [c.code, ...c.forms.map((f) => f.code)]))
const WETNESS_CODES = new Set(WETNESS.map((w) => w.code))
const STEP = `(${HARDNESS_STEPS.map((s) => s.code).join('|')})`

// A hand hardness as the editor takes it. A range between two steps
// ("4F-1F") keeps its softer end; `to` is the other.
function readHardness(raw: string): { hardness: Hardness; to: string | null } | null {
  const h = raw.trim().replace('−', '-')
  if (isHardness(h)) return { hardness: h, to: null }
  const m = h.match(new RegExp(`^(${STEP}[+-]?)-(${STEP}[+-]?)$`))
  if (m && isHardness(m[1])) return { hardness: m[1], to: m[3] }
  return null
}

// "NE", "northeast", or degrees from north, to one of the eight points.
function readAspect(raw: string): string {
  const s = raw.trim().toUpperCase()
  if ((ASPECTS as readonly string[]).includes(s)) return s
  const deg = num(raw)
  if (deg === null) return ''
  return ASPECTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
}

// Centimetres from a value and its unit ("cm", "m", "in", "inches").
function toCm(value: number, unit: string): number {
  const u = unit.trim().toLowerCase()
  if (u === 'm') return value * 100
  if (u === 'in' || u === 'inch' || u === 'inches') return value * 2.54
  return value
}

// A layer read from either file, in centimetres from the surface.
interface RawLayer {
  top: number
  bottom: number | null
  hardness: string
  hardnessBottom: string
  grain: string
  grainSecondary: string
  grainSize: number | null
  wetness: string
  comment: string
  concern: boolean
}

interface RawTest {
  kind: 'CT' | 'ECT' | 'PST' | 'other'
  label: string
  result: string
  depth: number | null
}

interface RawPit {
  format: PitImport['format']
  name: string
  comment: string
  recordedAt: string | null
  aspect: string
  slope: number | null
  elevFt: string
  lat: number | null
  lon: number | null
  snowDepth: number | null
  layers: RawLayer[]
  tests: RawTest[]
}

// --- CAAML -------------------------------------------------------------------

function caamlDepth(el: XmlElement | undefined): number | null {
  const n = num(el?.text)
  return n === null ? null : toCm(n, el?.attrs.uom ?? 'cm')
}

// A failed-on block's result: "CTV Q1", "ECTP 30", "PST 45/100 End".
function caamlResult(kind: RawTest['kind'], results: XmlElement | undefined): string {
  const score = textAt(results, 'testScore')
  const fracture = textAt(results, 'fractureCharacter')
  if (kind === 'PST') {
    const cut = textAt(results, 'cutLength')
    const column = textAt(results, 'columnLength')
    return ['PST', cut && column ? `${cut}/${column}` : cut, textAt(results, 'fracturePropagation')].filter(Boolean).join(' ')
  }
  // "ECTP30" reads as "ECTP 30", the way the form's hint writes it.
  const spaced = score.replace(/^(CT|ECTP|ECTN)(\d+)$/, '$1 $2')
  return [spaced, fracture].filter(Boolean).join(' ')
}

const CAAML_TESTS: Record<string, { kind: RawTest['kind']; label: string; none: string }> = {
  ComprTest: { kind: 'CT', label: 'Compression test', none: 'CTN' },
  ExtColumnTest: { kind: 'ECT', label: 'Extended column test', none: 'ECTX' },
  PropSawTest: { kind: 'PST', label: 'Propagation saw test', none: 'PST no fracture' },
  RBlockTest: { kind: 'other', label: 'Rutschblock', none: 'RB7' },
  ShearFrameTest: { kind: 'other', label: 'Shear frame test', none: 'No failure' },
}

function readCaaml(root: XmlElement): RawPit {
  const loc = child(root, 'locRef')
  const meas = child(root, 'snowProfileResultsOf', 'SnowProfileMeasurements')
  const bottomUp = (meas?.attrs.dir ?? 'top down').trim() === 'bottom up'
  const snowDepth = caamlDepth(child(meas, 'snowPackCond', 'hS', 'Components', 'height')) ?? caamlDepth(child(meas, 'profileDepth'))
  // Bottom up, depthTop is the layer top's height above the ground.
  const fromSurface = (d: number | null) => (d === null ? null : bottomUp ? (snowDepth === null ? null : snowDepth - d) : d)

  const layers: RawLayer[] = []
  for (const l of children(child(meas, 'stratProfile'), 'Layer')) {
    const top = fromSurface(caamlDepth(child(l, 'depthTop')))
    if (top === null) continue
    const thickness = caamlDepth(child(l, 'thickness'))
    layers.push({
      top,
      bottom: thickness === null ? null : top + thickness,
      hardness: textAt(l, 'hardness') || textAt(l, 'hardnessTop'),
      hardnessBottom: textAt(l, 'hardnessBottom'),
      grain: textAt(l, 'grainFormPrimary'),
      grainSecondary: textAt(l, 'grainFormSecondary'),
      grainSize: num(textAt(l, 'grainSize', 'Components', 'avg')),
      wetness: textAt(l, 'wetness'),
      comment: textAt(l, 'metaData', 'comment'),
      concern: textAt(l, 'layerOfConcern') === 'true',
    })
  }

  const tests: RawTest[] = []
  for (const t of child(meas, 'stbTests')?.children ?? []) {
    const info = CAAML_TESTS[t.name] ?? { kind: 'other' as const, label: t.name, none: 'No failure' }
    const failed = children(t, 'failedOn')
    if (failed.length === 0 && child(t, 'noFailure')) tests.push({ kind: info.kind, label: info.label, result: info.none, depth: null })
    for (const f of failed)
      tests.push({ kind: info.kind, label: info.label, result: caamlResult(info.kind, child(f, 'Results')), depth: fromSurface(caamlDepth(child(f, 'Layer', 'depthTop'))) })
  }

  // CRS84 is longitude first, but SnowPilot writes latitude first under it.
  const pos = textAt(loc, 'pointLocation', 'Point', 'pos').split(/\s+/).map(Number)
  const srs = child(loc, 'pointLocation', 'Point')?.attrs.srsName ?? ''
  const lonFirst = /CRS84/i.test(srs) && textAt(root, 'application') !== 'SnowPilot'
  let [lat, lon] = pos.length >= 2 && pos.every(Number.isFinite) ? (lonFirst ? [pos[1], pos[0]] : [pos[0], pos[1]]) : [null, null]
  if (lat !== null && Math.abs(lat) > 90) [lat, lon] = [lon, lat]

  const elev = child(loc, 'validElevation', 'ElevationPosition')
  const elevValue = num(textAt(elev, 'position'))
  const elevUnit = (elev?.attrs.uom ?? 'm').toLowerCase()
  const time = textAt(root, 'timeRef', 'recordTime', 'TimeInstant', 'timePosition')
  return {
    format: 'CAAML',
    name: textAt(loc, 'name'),
    comment: textAt(root, 'metaData', 'comment') || textAt(meas, 'metaData', 'comment'),
    // The pit's own clock: the date and time as written, whatever the offset.
    recordedAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(time) ? time.slice(0, 16) : null,
    aspect: readAspect(textAt(loc, 'validAspect', 'AspectPosition', 'position')),
    slope: num(textAt(loc, 'validSlopeAngle', 'SlopeAnglePosition', 'position')),
    elevFt: elevValue === null ? '' : elevUnit === 'ft' ? String(Math.round(elevValue)) : metresToFeetInput(elevValue),
    lat,
    lon,
    snowDepth,
    layers,
    tests,
  }
}

// --- SnowPilot XML -----------------------------------------------------------

const XML_TESTS: Record<string, { kind: RawTest['kind']; label: string }> = {
  CT: { kind: 'CT', label: 'Compression test' },
  ECT: { kind: 'ECT', label: 'Extended column test' },
  PST: { kind: 'PST', label: 'Propagation saw test' },
  RB: { kind: 'other', label: 'Rutschblock' },
  ST: { kind: 'other', label: 'Stuffblock' },
  SB: { kind: 'other', label: 'Stuffblock' },
}

// "2025-02-19T10:00" in this browser's time zone.
function localInput(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function readSnowPilotXml(root: XmlElement): RawPit {
  const a = root.attrs
  const location = child(root, 'Location')
  const unit = a.depthUnits ?? 'cm'
  const cm = (s: string | undefined) => {
    const n = num(s)
    return n === null ? null : toCm(n, unit)
  }
  const snowDepth = cm(a.heightOfSnowpack)
  const fromBottom = (a.measureFrom ?? 'top') === 'bottom'
  const fromSurface = (d: number | null) => (d === null ? null : fromBottom ? (snowDepth === null ? null : snowDepth - d) : d)
  const concernAt = a.iLayerNumber ?? ''

  const layers: RawLayer[] = []
  for (const l of children(root, 'Layer')) {
    const ends = [fromSurface(cm(l.attrs.startDepth)), fromSurface(cm(l.attrs.endDepth))]
    if (ends.some((d) => d === null)) continue
    const [top, bottom] = (ends as number[]).sort((x, y) => x - y)
    const wet = (l.attrs.waterContent ?? '').trim().toUpperCase()
    layers.push({
      top,
      bottom,
      hardness: l.attrs.hardness1 ?? '',
      hardnessBottom: l.attrs.hardness2 ?? '',
      grain: l.attrs.grainType ?? '',
      grainSecondary: l.attrs.grainType1 ?? '',
      grainSize: num(l.attrs.grainSize),
      wetness: WETNESS_CODES.has(wet) ? wet : WETNESS_CODES.has(wet[0]) ? wet[0] : '',
      comment: (l.attrs.comments ?? '').trim(),
      concern: concernAt !== '' && l.attrs.layerNumber === concernAt,
    })
  }

  const tests: RawTest[] = []
  for (const t of children(root, 'Shear_Test_Result')) {
    const code = (t.attrs.code ?? '').trim()
    const info = XML_TESTS[code] ?? { kind: 'other' as const, label: code || 'Snow test' }
    const score = (t.attrs.score ?? '').trim()
    const taps = (code === 'ECT' ? t.attrs.ecScore : code === 'CT' ? t.attrs.ctScore : '')?.trim()
    const result =
      info.kind === 'PST'
        ? ['PST', t.attrs.lengthOfCut && t.attrs.lengthOfColumn ? `${t.attrs.lengthOfCut}/${t.attrs.lengthOfColumn}` : '', score.replace(/^PST/, '')].filter(Boolean).join(' ')
        : [score.replace(/^(CT|ECTP|ECTN)(\d+)$/, '$1 $2'), taps, t.attrs.quality?.trim() || t.attrs.fractureCharacter?.trim()].filter(Boolean).join(' ')
    tests.push({ kind: info.kind, label: info.label, result, depth: fromSurface(cm(t.attrs.sdepth)) })
  }

  const lat = num(a.lat ?? location?.attrs.lat)
  const lonRaw = num(a.longitude ?? location?.attrs.longitude)
  // Longitude is written unsigned with a hemisphere, or signed.
  const lon = lonRaw === null ? null : (a.longType ?? location?.attrs.ew) === 'W' ? -Math.abs(lonRaw) : lonRaw
  const elv = num(location?.attrs.elv)
  const elvUnit = (a.elvUnits ?? 'ft').toLowerCase()
  const ts = num(a.timestamp)
  return {
    format: 'SnowPilot XML',
    name: (location?.attrs.name ?? '').trim(),
    comment: (a.pitNotes ?? '').trim(),
    recordedAt: ts === null ? null : localInput(ts),
    aspect: readAspect(a.aspect ?? ''),
    slope: num(a.incline),
    elevFt: elv === null ? '' : elvUnit === 'm' ? metresToFeetInput(elv) : String(Math.round(elv)),
    lat: lat === null ? null : (a.latType ?? location?.attrs.ns) === 'S' ? -Math.abs(lat) : lat,
    lon,
    snowDepth,
    layers,
    tests,
  }
}

// --- Into the form -------------------------------------------------------------

const TEST_TYPES: Record<RawTest['kind'], ProfileTest['test_type']> = {
  CT: 'compression_test',
  ECT: 'extended_column_test',
  PST: 'propagation_saw_test',
  other: 'other',
}

function toImport(pit: RawPit): PitImport {
  const changes: string[] = []
  const sorted = [...pit.layers].sort((x, y) => x.top - y.top)
  const layers: ProfileLayer[] = []
  let ranges = 0
  let unknownHardness = 0
  let concernSeen = false
  sorted.forEach((l, i) => {
    const top = layers.length ? layers[layers.length - 1].bottom : 0
    // A layer with no thickness runs to the next one, or to the ground.
    const next = sorted[i + 1]?.top ?? pit.snowDepth
    const bottom = round1(Math.min(MAX_DEPTH, Math.max(top + MIN_THICKNESS, l.bottom ?? next ?? top + MIN_THICKNESS)))
    if (top >= MAX_DEPTH) return
    const notes: string[] = []
    let hardness = readHardness(l.hardness)
    if (!hardness) {
      unknownHardness += 1
      hardness = { hardness: 'F', to: null }
    }
    // The editor has one hardness per layer: the top's, with the rest noted.
    const lower = l.hardnessBottom ? readHardness(l.hardnessBottom) : null
    const to = lower && lower.hardness !== hardness.hardness ? lower.hardness : hardness.to
    if (to) {
      ranges += 1
      notes.push(`Hardness ${hardness.hardness} to ${to}`)
    }
    let grain = l.grain.trim()
    if (grain && !GRAIN_CODES.has(grain)) {
      notes.push(`Grain form ${grain}`)
      grain = ''
    }
    if (l.grainSecondary.trim()) notes.push(`Secondary grain form ${l.grainSecondary.trim()}`)
    const concern = l.concern && !concernSeen
    concernSeen ||= concern
    layers.push({
      id: newLayerId(),
      bottom,
      hardness: hardness.hardness,
      grain_form: grain,
      grain_size_mm: l.grainSize !== null && l.grainSize > 0 ? String(l.grainSize) : '',
      wetness: WETNESS_CODES.has(l.wetness) ? l.wetness : '',
      comment: [l.comment, notes.join('; ')].filter(Boolean).join('. '),
      concern,
    })
  })
  if (ranges) changes.push(`${ranges === 1 ? 'One layer has' : `${ranges} layers have`} a hardness range. The plot shows the top's hardness, and the layer's comment keeps the range.`)
  if (unknownHardness) changes.push(`${unknownHardness === 1 ? 'One layer has' : `${unknownHardness} layers have`} no hand hardness we can read, so ${unknownHardness === 1 ? 'it shows' : 'they show'} as F. Check ${unknownHardness === 1 ? 'it' : 'them'}.`)

  const snowDepth = pit.snowDepth ?? (layers.length ? layers[layers.length - 1].bottom : null)
  const depthText = (d: number | null) => (d === null ? '' : snowDepth !== null ? `${round1(snowDepth - d)} cm above the ground` : `${round1(d)} cm down`)
  const tests: ProfileTest[] = pit.tests
    .filter((t) => t.result)
    .map((t) => ({
      test_type: TEST_TYPES[t.kind],
      result: t.kind === 'other' && !t.result.startsWith(t.label) ? `${t.label}: ${t.result}` : t.result,
      notes: t.depth === null ? '' : `Failed at ${depthText(t.depth)}.`,
    }))

  return {
    format: pit.format,
    name: pit.name,
    recordedAt: pit.recordedAt,
    changes,
    draft: {
      aspect: pit.aspect,
      slope: pit.slope === null ? '' : String(Math.round(pit.slope)),
      elevFt: pit.elevFt,
      snowDepth: snowDepth === null ? '' : String(round1(snowDepth)),
      layers,
      notes: [pit.name, pit.comment].filter(Boolean).join('\n'),
      place: pit.lat !== null && pit.lon !== null && Math.abs(pit.lat) <= 90 && Math.abs(pit.lon) <= 180 ? { lat: pit.lat, lon: pit.lon } : { lat: null, lon: null },
      tests,
    },
  }
}

export class NotAPitError extends Error {}

// Reads a SnowPilot export's text. Throws NotAPitError for anything that
// isn't a pit in either format.
export function readSnowPilot(text: string): PitImport {
  let root: XmlElement
  try {
    root = readXml(text)
  } catch {
    throw new NotAPitError('This file isn’t readable XML.')
  }
  let pit: RawPit
  if (root.name === 'SnowProfile') pit = readCaaml(root)
  else if (root.name === 'Pit_Observation') pit = readSnowPilotXml(root)
  else throw new NotAPitError('This file isn’t a SnowPilot pit. Export the pit from SnowPilot as CAAML or SnowPilot XML.')
  if (pit.layers.length === 0) throw new NotAPitError('This pit has no layers to import.')
  return toImport(pit)
}
