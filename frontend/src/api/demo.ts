// The demo: the whole app, with no account, on sample trips kept in this
// browser. It runs on the mock API (api/mock.ts), picked when the page
// loads, so nothing a demo visitor does reaches the backend, except the
// avalanche forecast zones (a public, cached route). Weather and SNOTEL are
// made up, and say so.
//
// A link to #/demo starts it. The choice lasts for the tab (sessionStorage),
// so a visitor who comes back later sees the real app. Entering and leaving
// reload the page, so the app never mixes the two APIs.

const SESSION_KEY = 'coldsmokelabs.demo.session'
// Demo storage keys start with this, so starting over can clear them all.
export const DEMO_PREFIX = 'coldsmokelabs.demo.'
export const DEMO_HASH = '#/demo'

function readDemo(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.location.hash === DEMO_HASH || window.location.hash.startsWith(`${DEMO_HASH}/`)) {
      sessionStorage.setItem(SESSION_KEY, '1')
      // The demo opens on the trips. Replaced before the app reads the route.
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/trips`)
      return true
    }
    return sessionStorage.getItem(SESSION_KEY) === '1'
  } catch {
    // Storage blocked: a #/demo link still runs the demo for this page load.
    return window.location.hash.startsWith(DEMO_HASH)
  }
}

export const IS_DEMO = readDemo()

/** Opens the demo on the trips, in this tab. */
export function enterDemo() {
  try {
    sessionStorage.setItem(SESSION_KEY, '1')
  } catch {
    // Storage blocked: the #/demo link below starts it for this load.
  }
  window.location.hash = DEMO_HASH
  window.location.reload()
}

/** Leaves the demo for the real app, at the given hash (#/signup, say). */
export function leaveDemo(hash: string) {
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // Nothing to clear.
  }
  window.location.hash = hash
  window.location.reload()
}

/** Clears everything the demo kept in this browser. */
export function clearDemo() {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(DEMO_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
  } catch {
    // Storage blocked: the demo held nothing past this page load.
  }
}

/** Clears everything the demo kept, and opens it fresh on the trips. */
export function restartDemo() {
  clearDemo()
  enterDemo()
}

// A demo key in place of the real one, so the demo never reads or writes
// what the visitor keeps for their own account in this browser.
export const demoKey = (key: string) => (IS_DEMO ? `${DEMO_PREFIX}${key.replace(/^coldsmokelabs\./, '')}` : key)
