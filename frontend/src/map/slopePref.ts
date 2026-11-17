import { useSyncExternalStore } from 'react'

// Whether slope shading is on: one preference for every map, remembered in
// this browser. Toggling it on one map turns it on for any other map open on
// the page, and for maps opened later.

const KEY = 'coldsmokelabs.slopeShading'
const listeners = new Set<() => void>()

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

let current = read()

export function setSlopeShading(on: boolean) {
  current = on
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    // Private windows and blocked storage: keep it for this page only.
  }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useSlopeShading(): boolean {
  return useSyncExternalStore(subscribe, () => current)
}
