import { demoKey } from './demo'
// Snow profile: the layer-by-layer record of a snow pit, drawn the way a
// field book draws it (depth down the page, hand hardness across).
//
// A profile is stored as a snow_profile_tests row with test_type
// 'pit_profile'; the layers ride in results.profile. Depths are centimetres
// from the snow surface, the convention pit records use everywhere.

// --- Hand hardness ---------------------------------------------------------

export const HARDNESS = [
  'F-', 'F', 'F+',
  '4F-', '4F', '4F+',
  '1F-', '1F', '1F+',
  'P-', 'P', 'P+',
  'K-', 'K', 'K+',
  'I-', 'I', 'I+',
] as const

export type Hardness = (typeof HARDNESS)[number]

// The six steps of the hand test, softest first. Each has a softer (−) and a
// harder (+) side.
export const HARDNESS_STEPS: { code: string; name: string }[] = [
  { code: 'F', name: 'Fist' },
  { code: '4F', name: 'Four fingers' },
  { code: '1F', name: 'One finger' },
  { code: 'P', name: 'Pencil' },
  { code: 'K', name: 'Knife' },
  { code: 'I', name: 'Ice' },
]

export const isHardness = (v: unknown): v is Hardness => HARDNESS.includes(v as Hardness)

export const hardnessIndex = (h: Hardness) => HARDNESS.indexOf(h)

export const hardnessAt = (i: number): Hardness => HARDNESS[Math.max(0, Math.min(HARDNESS.length - 1, Math.round(i)))]

// "Four fingers", "Four fingers, softer side", "Four fingers, harder side"
export function hardnessName(h: Hardness): string {
  const step = HARDNESS_STEPS.find((s) => s.code === h.replace(/[+-]$/, ''))
  const side = h.endsWith('-') ? ', softer side' : h.endsWith('+') ? ', harder side' : ''
  return `${step?.name ?? h}${side}`
}

// --- Grain form ------------------------------------------------------------

export interface GrainClass {
  code: string
  name: string
  // What it looks like, for people who know the snow but not the code.
  looks: string
  forms: { code: string; name: string }[]
}

// The international classification for seasonal snow on the ground: nine
// classes, each with its sub-forms.
export const GRAIN_CLASSES: GrainClass[] = [
  {
    code: 'PP',
    name: 'Precipitation particles',
    looks: 'New snow, crystals still recognizable.',
    forms: [
      { code: 'PPco', name: 'Columns' },
      { code: 'PPnd', name: 'Needles' },
      { code: 'PPpl', name: 'Plates' },
      { code: 'PPsd', name: 'Stellars, dendrites' },
      { code: 'PPir', name: 'Irregular crystals' },
      { code: 'PPgp', name: 'Graupel' },
      { code: 'PPhl', name: 'Hail' },
      { code: 'PPip', name: 'Ice pellets' },
      { code: 'PPrm', name: 'Rime' },
    ],
  },
  {
    code: 'DF',
    name: 'Decomposing and fragmented',
    looks: 'New snow breaking down, crystal shapes partly lost.',
    forms: [
      { code: 'DFdc', name: 'Partly decomposed' },
      { code: 'DFbk', name: 'Wind-broken' },
    ],
  },
  {
    code: 'RG',
    name: 'Rounded grains',
    looks: 'Small, rounded grains, usually well bonded.',
    forms: [
      { code: 'RGsr', name: 'Small rounded' },
      { code: 'RGlr', name: 'Large rounded' },
      { code: 'RGwp', name: 'Wind packed' },
      { code: 'RGxf', name: 'Faceted rounded' },
    ],
  },
  {
    code: 'FC',
    name: 'Faceted crystals',
    looks: 'Angular, sugary grains with flat faces.',
    forms: [
      { code: 'FCso', name: 'Solid faceted' },
      { code: 'FCsf', name: 'Near-surface faceted' },
      { code: 'FCxr', name: 'Rounding faceted' },
    ],
  },
  {
    code: 'DH',
    name: 'Depth hoar',
    looks: 'Large cup-shaped or striated grains, usually near the ground.',
    forms: [
      { code: 'DHcp', name: 'Hollow cups' },
      { code: 'DHpr', name: 'Hollow prisms' },
      { code: 'DHch', name: 'Chains of depth hoar' },
      { code: 'DHla', name: 'Large striated crystals' },
      { code: 'DHxr', name: 'Rounding depth hoar' },
    ],
  },
  {
    code: 'SH',
    name: 'Surface hoar',
    looks: 'Feathery frost crystals, on the surface or buried.',
    forms: [
      { code: 'SHsu', name: 'Surface hoar crystals' },
      { code: 'SHcv', name: 'Cavity or crevasse hoar' },
      { code: 'SHxr', name: 'Rounding surface hoar' },
    ],
  },
  {
    code: 'MF',
    name: 'Melt forms',
    looks: 'Wet or refrozen grains, including melt-freeze crusts.',
    forms: [
      { code: 'MFcl', name: 'Clustered rounded grains' },
      { code: 'MFpc', name: 'Rounded polycrystals' },
      { code: 'MFsl', name: 'Slush' },
      { code: 'MFcr', name: 'Melt-freeze crust' },
    ],
  },
  {
    code: 'IF',
    name: 'Ice formations',
    looks: 'Solid ice: ice layers, rain crusts, and sun crusts.',
    forms: [
      { code: 'IFil', name: 'Ice layer' },
      { code: 'IFic', name: 'Ice column' },
      { code: 'IFbi', name: 'Basal ice' },
      { code: 'IFrc', name: 'Rain crust' },
      { code: 'IFsc', name: 'Sun crust' },
    ],
  },
  {
    code: 'MM',
    name: 'Machine-made snow',
    looks: 'Snow from snowmaking.',
    forms: [
      { code: 'MMrp', name: 'Round polycrystalline particles' },
      { code: 'MMci', name: 'Crushed ice particles' },
    ],
  },
]

export const grainClassOf = (code: string): GrainClass | undefined =>
  GRAIN_CLASSES.find((c) => c.code === code.slice(0, 2))

// "Faceted crystals" for a class code, "Rounding faceted" for a sub-form.
export function grainName(code: string): string {
  const cls = grainClassOf(code)
  if (!cls) return code
  return cls.forms.find((f) => f.code === code)?.name ?? cls.name
}

// --- Wetness ---------------------------------------------------------------

export const WETNESS: { code: string; name: string }[] = [
  { code: 'D', name: 'Dry' },
  { code: 'M', name: 'Moist' },
  { code: 'W', name: 'Wet' },
  { code: 'V', name: 'Very wet' },
  { code: 'S', name: 'Soaked' },
]

export const wetnessName = (code: string) => WETNESS.find((w) => w.code === code)?.name ?? code

// --- Layers ----------------------------------------------------------------

// A layer while it is being edited. Layers stack from the surface with no
// gaps, so each one only stores its lower edge; its top is the layer above's
// bottom (0 for the first).
export interface ProfileLayer {
  id: string
  bottom: number
  hardness: Hardness
  grain_form: string
  grain_size_mm: string
  wetness: string
  comment: string
  concern: boolean
}

// A layer as it is saved and read back.
export interface SavedLayer {
  top: number
  bottom: number
  hardness: Hardness
  grain_form?: string
  grain_size_mm?: number
  wetness?: string
  comment?: string
  concern?: boolean
}

export interface SnowProfileData {
  version: 1
  snow_depth_cm: number | null
  layers: SavedLayer[]
}

export const MIN_THICKNESS = 1
export const MAX_DEPTH = 600

let seq = 0
export const newLayerId = () => `layer-${Date.now().toString(36)}-${(seq += 1)}`

export const layerTop = (layers: ProfileLayer[], i: number) => (i === 0 ? 0 : layers[i - 1].bottom)

export const profileBottom = (layers: { bottom: number }[]) => (layers.length ? layers[layers.length - 1].bottom : 0)

const round1 = (n: number) => Math.round(n * 10) / 10

// Adds a layer under the last one. Without an explicit lower edge it takes
// 20 cm, or whatever is left above the ground when the snow depth is known.
export function appendLayer(
  layers: ProfileLayer[],
  snowDepth: number | null,
  at?: { bottom: number; hardness: Hardness },
): ProfileLayer[] {
  const top = profileBottom(layers)
  const room = snowDepth !== null && snowDepth > top ? snowDepth - top : null
  const bottom = at ? at.bottom : top + (room !== null ? Math.min(20, room) : 20)
  const layer: ProfileLayer = {
    id: newLayerId(),
    bottom: Math.min(MAX_DEPTH, Math.max(top + MIN_THICKNESS, round1(bottom))),
    hardness: at?.hardness ?? layers[layers.length - 1]?.hardness ?? 'F',
    grain_form: '',
    grain_size_mm: '',
    wetness: '',
    comment: '',
    concern: false,
  }
  return [...layers, layer]
}

// Moves the lower edge of layer i. An edge between two layers trades depth
// between them; the last edge is free down to `limit`.
export function moveBoundary(layers: ProfileLayer[], i: number, bottom: number, limit = MAX_DEPTH): ProfileLayer[] {
  const top = layerTop(layers, i)
  const next = layers[i + 1]
  const max = next ? next.bottom - MIN_THICKNESS : limit
  const clamped = round1(Math.max(top + MIN_THICKNESS, Math.min(max, bottom)))
  if (clamped === layers[i].bottom) return layers
  return layers.map((l, j) => (j === i ? { ...l, bottom: clamped } : l))
}

// Removing a layer hands its depth to the layer below, so the layers beneath
// stay where they were measured. Removing the last one just shortens the pit.
export const removeLayer = (layers: ProfileLayer[], id: string) => layers.filter((l) => l.id !== id)

export const patchLayer = (layers: ProfileLayer[], id: string, patch: Partial<ProfileLayer>): ProfileLayer[] =>
  layers.map((l) => {
    if (l.id === id) return { ...l, ...patch }
    // Only one layer of concern per pit.
    return patch.concern ? { ...l, concern: false } : l
  })

// "5 layers, surface to 68 cm."
export const profileExtent = (layers: { bottom: number }[]) =>
  layers.length === 0
    ? 'No layers yet.'
    : `${layers.length} ${layers.length === 1 ? 'layer' : 'layers'}, surface to ${profileBottom(layers)} cm.`

// "36–40 cm" for the layer of concern, if one is marked.
export function concernRange(layers: { bottom: number; concern?: boolean }[]): string | null {
  const c = layers.findIndex((l) => l.concern)
  return c < 0 ? null : `${c === 0 ? 0 : layers[c - 1].bottom}–${layers[c].bottom} cm`
}

// "5 layers, surface to 68 cm. Layer of concern: 36–40 cm."
export function profileSummary(layers: { bottom: number; concern?: boolean }[]): string {
  const concern = concernRange(layers)
  return concern ? `${profileExtent(layers)} Layer of concern: ${concern}.` : profileExtent(layers)
}

// "Layer 2, 14 to 36 cm, one finger, wind packed"
export function layerLabel(index: number, top: number, layer: { bottom: number; hardness: Hardness; grain_form?: string; concern?: boolean }): string {
  const bits = [`Layer ${index + 1}`, `${top} to ${layer.bottom} centimetres`, hardnessName(layer.hardness)]
  if (layer.grain_form) bits.push(grainName(layer.grain_form))
  if (layer.concern) bits.push('layer of concern')
  return bits.join(', ')
}

// --- Saving and reading back ------------------------------------------------

export function toSavedProfile(layers: ProfileLayer[], snowDepth: number | null): SnowProfileData {
  return {
    version: 1,
    snow_depth_cm: snowDepth,
    layers: layers.map((l, i) => {
      const size = parseFloat(l.grain_size_mm)
      const saved: SavedLayer = { top: layerTop(layers, i), bottom: l.bottom, hardness: l.hardness }
      if (l.grain_form) saved.grain_form = l.grain_form
      if (Number.isFinite(size) && size > 0) saved.grain_size_mm = size
      if (l.wetness) saved.wetness = l.wetness
      if (l.comment.trim()) saved.comment = l.comment.trim()
      if (l.concern) saved.concern = true
      return saved
    }),
  }
}

// Reads results.profile off a snow test row. Returns null for the simple
// "Pit profile" snow test, which has no layers.
export function profileOf(results: unknown): SnowProfileData | null {
  const raw = (results as { profile?: unknown } | null)?.profile as Partial<SnowProfileData> | undefined
  if (!raw || !Array.isArray(raw.layers)) return null
  const layers = raw.layers.filter(
    (l): l is SavedLayer =>
      !!l && typeof l.top === 'number' && typeof l.bottom === 'number' && l.bottom > l.top && isHardness(l.hardness),
  )
  if (layers.length === 0) return null
  return { version: 1, snow_depth_cm: typeof raw.snow_depth_cm === 'number' ? raw.snow_depth_cm : null, layers }
}

// A saved profile's layers back in the editor's shape, for editing a
// profile already in the record.
export const layersFromSaved = (layers: SavedLayer[]): ProfileLayer[] =>
  layers.map((l) => ({
    id: newLayerId(),
    bottom: l.bottom,
    hardness: l.hardness,
    grain_form: l.grain_form ?? '',
    grain_size_mm: l.grain_size_mm != null ? String(l.grain_size_mm) : '',
    wetness: l.wetness ?? '',
    comment: l.comment ?? '',
    concern: !!l.concern,
  }))

// "Snow profile, 5 layers to 68 cm"
export const profileTitle = (p: SnowProfileData) =>
  `Snow profile, ${p.layers.length} ${p.layers.length === 1 ? 'layer' : 'layers'} to ${profileBottom(p.layers)} cm`

// --- Draft -------------------------------------------------------------------

// A stability test that came with an imported pit. It goes in the record as
// its own snow test when the profile is added, at the pit's place and time.
export interface ProfileTest {
  test_type: 'compression_test' | 'extended_column_test' | 'propagation_saw_test' | 'other'
  result: string
  notes: string
}

const TEST_KINDS: ProfileTest['test_type'][] = ['compression_test', 'extended_column_test', 'propagation_saw_test', 'other']

// A profile takes a while to enter, so the one in progress is kept in this
// browser per trip until it is added to the record.
export interface ProfileDraft {
  aspect: string
  slope: string
  elevFt: string
  snowDepth: string
  layers: ProfileLayer[]
  notes: string
  place: { lat: number | null; lon: number | null }
  tests: ProfileTest[]
}

// A new profile starts at this snow depth, so layers can go on the plot at
// once.
export const DEFAULT_SNOW_DEPTH = '150'

export const emptyProfileDraft = (): ProfileDraft => ({
  aspect: '',
  slope: '',
  elevFt: '',
  snowDepth: DEFAULT_SNOW_DEPTH,
  layers: [],
  notes: '',
  place: { lat: null, lon: null },
  tests: [],
})

export const isDraftEmpty = (d: ProfileDraft) =>
  d.layers.length === 0 &&
  d.tests.length === 0 &&
  ![d.aspect, d.slope, d.elevFt, d.notes].some((v) => v.trim()) &&
  (!d.snowDepth.trim() || d.snowDepth === DEFAULT_SNOW_DEPTH) &&
  d.place.lat === null

export const draftSnowDepth = (d: ProfileDraft): number | null => {
  const n = parseFloat(d.snowDepth)
  return Number.isFinite(n) && n > 0 ? n : null
}

// Layers that run deeper than the snow depth can't be right; one of the two
// needs fixing before the profile goes in the record.
export const isBelowGround = (d: ProfileDraft) => {
  const depth = draftSnowDepth(d)
  return depth !== null && profileBottom(d.layers) > depth
}

const draftKey = (tripId: string) => demoKey(`coldsmokelabs.profile.v1.${tripId}`)

export function loadProfileDraft(tripId: string): ProfileDraft {
  const empty = emptyProfileDraft()
  try {
    const raw = localStorage.getItem(draftKey(tripId))
    if (!raw) return empty
    const d = JSON.parse(raw) as Partial<ProfileDraft>
    const layers = (Array.isArray(d.layers) ? d.layers : []).filter(
      (l) => l && typeof l.bottom === 'number' && isHardness(l.hardness),
    )
    // Only the form's own fields, each of the right type.
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    const num = (v: unknown) => (typeof v === 'number' ? v : null)
    return {
      aspect: str(d.aspect),
      slope: str(d.slope),
      elevFt: str(d.elevFt),
      // A draft with no depth and no layers yet starts at the default too.
      snowDepth: str(d.snowDepth) || (layers.length ? '' : DEFAULT_SNOW_DEPTH),
      notes: str(d.notes),
      place: { lat: num(d.place?.lat), lon: num(d.place?.lon) },
      tests: (Array.isArray(d.tests) ? d.tests : [])
        .filter((t) => t && TEST_KINDS.includes(t.test_type) && typeof t.result === 'string')
        .map((t) => ({ test_type: t.test_type, result: t.result, notes: str(t.notes) })),
      layers: layers.map((l) => ({
        id: l.id || newLayerId(),
        bottom: l.bottom,
        hardness: l.hardness,
        grain_form: l.grain_form ?? '',
        grain_size_mm: l.grain_size_mm ?? '',
        wetness: l.wetness ?? '',
        comment: l.comment ?? '',
        concern: !!l.concern,
      })),
    }
  } catch {
    // Unreadable or blocked storage: start a fresh profile.
    return empty
  }
}

// For a deleted trip, whose unfinished profile would otherwise sit in storage.
export function clearProfileDraft(tripId: string) {
  try {
    localStorage.removeItem(draftKey(tripId))
  } catch {
    // Storage unavailable: nothing was kept.
  }
}

export function saveProfileDraft(tripId: string, draft: ProfileDraft) {
  try {
    if (isDraftEmpty(draft)) localStorage.removeItem(draftKey(tripId))
    else localStorage.setItem(draftKey(tripId), JSON.stringify(draft))
  } catch {
    // Storage unavailable: the profile still lives for this page load.
  }
}
