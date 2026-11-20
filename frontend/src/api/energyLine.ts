// The made-up slope in TN-01's energy line figure, and where an avalanche
// from its top stops at a given alpha angle. Metres throughout: x is the
// distance out from the top of the start zone, the drop is below it.

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180)
const T38 = tan(38)
const T20 = tan(20)
const T6 = tan(6)

// 38° for 600 m (the start zone and track), a 20° apron to 900 m, then a 6°
// valley floor out to 2,100 m.
export const SLOPE = {
  footX: 600,
  betaX: 900,
  startZoneX: 220,
  trackX: 1650,
  maxX: 2100,
}

export function drop(x: number): number {
  if (x <= 600) return x * T38
  if (x <= 900) return 600 * T38 + (x - 600) * T20
  return 600 * T38 + 300 * T20 + (x - 900) * T6
}

// The first point past the start where the energy line, drawn down from the
// top at the alpha angle, meets the ground: where the avalanche runs out.
export function runoutEnd(alphaDeg: number): number {
  const t = tan(alphaDeg)
  for (let x = 20; x <= SLOPE.maxX; x += 1) if (x * t >= drop(x)) return x
  return SLOPE.maxX
}

// Rounded to 10 m, as the figure reads them.
export const round10 = (m: number) => Math.round(m / 10) * 10

// How far an avalanche can run, straight-line, for every 100 m it falls.
export const runPer100 = (alphaDeg: number) => Math.round(100 / tan(alphaDeg))
