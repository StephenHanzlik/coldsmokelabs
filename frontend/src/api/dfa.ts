// com1DFA's own settings, for Vertex's com1DFA engine: sent as the run's
// `dfa` (backend internal/runout, DFA; com1dfa-service/app/dfa.py). The
// three copies keep the same names, defaults, and ranges; test/dfa.test.ts checks
// this one against the service's.
//
// com1DFA simulates the flow itself, from a friction model, so the path
// model's alpha angles and energy caps reach it only through the filters'
// energy rules (rules 1 and 2).

export type FrictionModel = 'samosATAuto' | 'samosAT' | 'Voellmy' | 'Coulomb'

export interface DFASettings {
  friction_model: FrictionModel
  release_thickness_m: number
  density_kg_m3: number
  mu: number
  xsi: number
  t_end_s: number
  stop_energy_pct: number
  min_pressure_kpa: number
}

export const DEFAULT_DFA: DFASettings = {
  friction_model: 'samosATAuto',
  release_thickness_m: 1,
  density_kg_m3: 200,
  mu: 0.155,
  xsi: 4000,
  t_end_s: 400,
  stop_energy_pct: 1,
  min_pressure_kpa: 1,
}

export const FRICTION_MODELS: { id: FrictionModel; label: string; help: string }[] = [
  {
    id: 'samosATAuto',
    label: 'samosAT, auto',
    help: 'samosAT, calibrated for the release’s size: small, medium, or large, from its volume. It sets its own friction.',
  },
  { id: 'samosAT', label: 'samosAT', help: 'samosAT with the friction coefficient below.' },
  { id: 'Voellmy', label: 'Voellmy', help: 'Dry friction (mu) and turbulent friction (xsi).' },
  { id: 'Coulomb', label: 'Coulomb', help: 'Dry friction only. It stops a flow on slopes below atan(mu).' },
]

export type DFAKey = Exclude<keyof DFASettings, 'friction_model'>

export interface DFASpec {
  key: DFAKey
  label: string
  unit: string
  // The range the service takes.
  min: number
  max: number
  step: number
  log?: boolean
  group: 'release' | 'friction' | 'stop'
  help: string
  // Only these friction models read it; every model when left out.
  models?: FrictionModel[]
}

export const DFA_SPECS: DFASpec[] = [
  { key: 'release_thickness_m', label: 'Release depth', unit: 'm', min: 0.1, max: 5, step: 0.1, group: 'release', help: 'The snow that releases on every start cell.' },
  { key: 'density_kg_m3', label: 'Snow density', unit: 'kg/m³', min: 50, max: 600, step: 10, group: 'release', help: 'The flowing snow’s density. With the depth, it sets the mass.' },
  { key: 'mu', label: 'Friction coefficient (mu)', unit: '', min: 0.01, max: 1, step: 0.005, log: true, group: 'friction', help: 'Higher stops a flow sooner, on steeper ground.', models: ['samosAT', 'Voellmy', 'Coulomb'] },
  { key: 'xsi', label: 'Turbulent friction (xsi)', unit: 'm/s²', min: 100, max: 10000, step: 100, log: true, group: 'friction', help: 'Lower slows a fast flow more.', models: ['Voellmy'] },
  { key: 't_end_s', label: 'Longest simulation', unit: 's', min: 10, max: 1200, step: 10, log: true, group: 'stop', help: 'Simulated time. A flow still moving then stops where it is.' },
  { key: 'stop_energy_pct', label: 'Stop at kinetic energy', unit: '%', min: 0.1, max: 50, step: 0.1, log: true, group: 'stop', help: 'The simulation ends once the flow’s kinetic energy falls to this share of its peak.' },
  { key: 'min_pressure_kpa', label: 'Reached from pressure', unit: 'kPa', min: 0.1, max: 100, step: 0.1, log: true, group: 'stop', help: 'A cell counts as reached where the peak pressure gets to this. AvaFrame’s runout uses 1 kPa.' },
]

export const DFA_GROUPS: { id: DFASpec['group']; title: string }[] = [
  { id: 'release', title: 'The snow released' },
  { id: 'friction', title: 'Friction' },
  { id: 'stop', title: 'When it stops' },
]

/** The settings a friction model reads. */
export const dfaSpecsFor = (m: FrictionModel) => DFA_SPECS.filter((s) => !s.models || s.models.includes(m))

/** Settings read back from storage: the defaults for anything missing or
 * out of range. */
export function cleanDFA(raw: unknown): DFASettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: DFASettings = { ...DEFAULT_DFA }
  if (FRICTION_MODELS.some((f) => f.id === r.friction_model)) out.friction_model = r.friction_model as FrictionModel
  for (const s of DFA_SPECS) {
    const v = r[s.key]
    if (typeof v === 'number' && v >= s.min && v <= s.max) out[s.key] = v
  }
  return out
}

/** Whether every setting is in the service's range. */
export const dfaInRange = (d: DFASettings) => DFA_SPECS.every((s) => d[s.key] >= s.min && d[s.key] <= s.max)
