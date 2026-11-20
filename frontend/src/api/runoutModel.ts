import type { RunoutModel } from './types'

// The avalanche path model's defaults and how a problem picks its settings,
// as the backend has them (internal/runout, DefaultModel and SizeClass).
// Keep the two the same: runoutModel.test.ts repeats the Go tests' cases.

// The backend's DefaultModel, until a run answers its own default_model.
export const DEFAULT_MODEL: RunoutModel = {
  alpha_d1_deg: 30,
  alpha_d2_deg: 27,
  alpha_d3_deg: 23,
  alpha_d4_deg: 20,
  alpha_d5_deg: 20,
  max_z_delta_d1_m: 10,
  max_z_delta_d2_m: 18,
  max_z_delta_d3_m: 50,
  max_z_delta_d4_m: 270,
  max_z_delta_d5_m: 270,
  margin_m: 1500,
  exponent: 8,
  flux_threshold: 0.0003,
  release_slope_min_deg: 30,
  release_slope_max_deg: 60,
  track_buffer_m: 10,
}

export type SizeClass = 1 | 2 | 3 | 4 | 5

export const isPersistent = (type: string) => type.toLowerCase().includes('persistent')

/** The largest destructive size a size field names, 1 to 5, or 0 for none. */
export function maxSize(size: string): number {
  const sizes = (size.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((v) => v >= 1 && v <= 5)
  return Math.max(0, ...sizes)
}

/**
 * The size class whose settings a problem runs with: its largest size,
 * rounded up (D1.5 is 2), or 2 when it names none. A persistent or deep
 * persistent slab runs one class larger, up to 5.
 */
export function sizeClass(p: { problem_type: string; size: string }): SizeClass {
  const c = Math.ceil(maxSize(p.size)) || 2
  return Math.min(5, c + (isPersistent(p.problem_type) ? 1 : 0)) as SizeClass
}

export const alphaKey = (c: SizeClass) => `alpha_d${c}_deg` as const
export const energyKey = (c: SizeClass) => `max_z_delta_d${c}_m` as const

/** The alpha angle and energy cap a problem runs with. */
export function runFor(m: RunoutModel, p: { problem_type: string; size: string }) {
  const c = sizeClass(p)
  return { sizeClass: c, alphaDeg: m[alphaKey(c)], maxZDeltaM: m[energyKey(c)] }
}
