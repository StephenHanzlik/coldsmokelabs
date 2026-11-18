import type { Phase } from './records'

// Hash routes, so a refresh or a shared link lands on the same screen:
//   #/                      landing
//   #/trips                 your trips
//   #/trips/community       trips other tourers have shared
//   #/trips/new             new trip
//   #/trips/<id>[/<phase>]  a trip, optionally on a phase tab
//   #/conditions            Conditions (only for the users the backend allows;
//                           an old #/weather link lands here too)
//   #/conditions/<tripId>   Conditions, opened on a trip's routes (Plan 2.0's
//                           link, in a new window)
//   #/signin                sign in (or reset a forgotten password)
//   #/signup                create an account (sign-in when sign-up is closed)
//   #/profile               your profile
//   #/u/<username>          someone's public profile

export type TripsRoute = { kind: 'home' } | { kind: 'community' } | { kind: 'new' } | { kind: 'trip'; id: string; tab?: Phase }

export type Route =
  | { view: 'home' }
  | { view: 'conditions'; tripId?: string }
  | { view: 'signin' }
  | { view: 'signup' }
  | { view: 'profile' }
  | { view: 'user'; username: string }
  | { view: 'trips'; sub: TripsRoute }

const PHASE_IDS: Phase[] = ['plan', 'tour', 'reflect']

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'conditions') return parts[1] ? { view: 'conditions', tripId: parts[1] } : { view: 'conditions' }
  if (parts[0] === 'signin' || parts[0] === 'signup' || parts[0] === 'profile') return { view: parts[0] }
  if (parts[0] === 'weather') return { view: 'conditions' }
  if (parts[0] === 'u' && parts[1]) return { view: 'user', username: parts[1] }
  if (parts[0] !== 'trips') return { view: 'home' }
  if (!parts[1]) return { view: 'trips', sub: { kind: 'home' } }
  if (parts[1] === 'new') return { view: 'trips', sub: { kind: 'new' } }
  if (parts[1] === 'community') return { view: 'trips', sub: { kind: 'community' } }
  const tab = PHASE_IDS.find((p) => p === parts[2])
  return { view: 'trips', sub: { kind: 'trip', id: parts[1], tab } }
}

export function formatRoute(r: Route): string {
  if (r.view === 'home') return '#/'
  if (r.view === 'user') return `#/u/${encodeURIComponent(r.username)}`
  if (r.view === 'conditions') return r.tripId ? `#/conditions/${encodeURIComponent(r.tripId)}` : '#/conditions'
  if (r.view !== 'trips') return `#/${r.view}`
  const s = r.sub
  if (s.kind === 'home') return '#/trips'
  if (s.kind === 'new') return '#/trips/new'
  if (s.kind === 'community') return '#/trips/community'
  return `#/trips/${encodeURIComponent(s.id)}${s.tab ? `/${s.tab}` : ''}`
}

export function navigate(r: Route, opts: { replace?: boolean } = {}) {
  const hash = formatRoute(r)
  if (window.location.hash === hash) return
  if (opts.replace) {
    window.history.replaceState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = hash
  }
}
