// Staggered labels for the record pins (useRecordPins): pins close together
// on screen share a column of labels, so none hides another. Apart from
// MapLibre, so the tests can run it in Node.

// Pins closer than this on screen share a stack of labels.
export const STACK_RADIUS = 24
// One label's height plus a gap.
export const LABEL_STEP = 20
export interface LabelOffset {
  dx: number
  dy: number
  // The pin's place in its stack, and the stack's size (1 when alone).
  index: number
  size: number
}

/**
 * Where each pin's label goes, from the pins' screen points. Pins near each
 * other (a pit and the tests dug in it, say) are grouped, and their labels
 * stack in a column to the right of the group, in the order given, centred
 * on the group, so none hides another. A lone pin's label stays beside it.
 * With the map's `height`, a column is kept inside it.
 */
export function staggerLabels(points: { x: number; y: number }[], height?: number): LabelOffset[] {
  // Group by chains of near neighbours.
  const group = points.map((_, i) => i)
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])))
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++)
      if (Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) < STACK_RADIUS) group[find(j)] = find(i)

  const members = new Map<number, number[]>()
  points.forEach((_, i) => members.set(find(i), [...(members.get(find(i)) ?? []), i]))
  const out: LabelOffset[] = points.map(() => ({ dx: 0, dy: 0, index: 0, size: 1 }))
  for (const ids of members.values()) {
    if (ids.length === 1) continue
    const right = Math.max(...ids.map((i) => points[i].x))
    let middle = ids.reduce((sum, i) => sum + points[i].y, 0) / ids.length
    // Keep the column inside the map, when its height is known: a stack
    // near the top or bottom edge slides in rather than being cut off.
    const half = ((ids.length - 1) / 2) * LABEL_STEP + LABEL_STEP / 2
    if (height !== undefined && 2 * half < height) middle = Math.min(Math.max(middle, half), height - half)
    ids.forEach((i, k) => {
      out[i] = {
        dx: right - points[i].x,
        dy: middle + (k - (ids.length - 1) / 2) * LABEL_STEP - points[i].y,
        index: k,
        size: ids.length,
      }
    })
  }
  return out
}
