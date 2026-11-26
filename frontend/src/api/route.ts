import type { Phase } from './records'
import { avalancheCenter } from './avalancheCenters'

// Hash routes, so a refresh or a shared link lands on the same screen:
//   #/                      landing
//   #/trips                 your trips
//   #/trips/community       trips other tourers have shared
//   #/trips/new             new trip
//   #/trips/new/route       new trip with the Route planner's route as its plan
//   #/trips/<id>[/<phase>]  a trip, optionally on a phase tab
//   #/conditions            Conditions (an old #/weather or
//                           #/conditions/<tripId> link lands here too)
//   #/conditions/<center>   Conditions, opened on an avalanche center's
//                           zones (Plan's Conditions section's link, from the trip's center)
//   #/route-planner         the Route planner: one route, kept in this browser
//   #/route-planner/<id>    a trip's planned route and trip-day forecast, read-only
//                           (Plan's Conditions section's link)
//   #/route-planner/<id>/<tool>  the same, opened on one tool (areas,
//                           check-in, or turnaround: Plan's invites to draw them)
//   #/signin                sign in (or reset a forgotten password)
//   #/signup                create an account (sign-in when sign-up is closed)
//   #/profile               your profile
//   #/u/<username>          someone's public profile
//   #/terms, #/privacy      the Terms of Service and the Privacy Policy
//   #/technical-notes       the technical notes (for RUNOUT_USERS only)
//   #/technical-notes/<id>  one note, such as tn-01
//   #/vertex                Vertex, the Vertex engine with no trip (RUNOUT_TUNERS only;
//                           #/flowpy-playground, its old address, opens it too)
//   #/observer              Observer: the Workbench, on the first event (features.observer only)
//   #/observer/<eventId>    the Workbench, on one avalanche event
//   #/observer/dataset      the Dataset: every event, and each size class's parameter sets

export type TripsRoute =
  | { kind: 'home' }
  | { kind: 'community' }
  // withRoute: started from the Route planner, whose route becomes the trip's plan.
  | { kind: 'new'; withRoute?: boolean }
  | { kind: 'trip'; id: string; tab?: Phase }

export type Route =
  | { view: 'home' }
  | { view: 'conditions'; center?: string }
  | { view: 'route-planner'; tripId?: string; tool?: PlannerTool }
  | { view: 'signin' }
  | { view: 'signup' }
  | { view: 'profile' }
  | { view: 'terms' }
  | { view: 'privacy' }
  | { view: 'technical-notes'; note?: string }
  | { view: 'vertex' }
  | { view: 'observer'; tab: 'workbench' | 'dataset'; eventId?: string }
  | { view: 'user'; username: string }
  | { view: 'trips'; sub: TripsRoute }

const PHASE_IDS: Phase[] = ['plan', 'tour', 'reflect']

/** The Route planner tools a link can open it on. */
export type PlannerTool = 'areas' | 'check-in' | 'turnaround'
const PLANNER_TOOLS: PlannerTool[] = ['areas', 'check-in', 'turnaround']

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  // Only a known center counts; anything else (an old trip id) is the plain page.
  if (parts[0] === 'conditions') return avalancheCenter(parts[1]) ? { view: 'conditions', center: parts[1] } : { view: 'conditions' }
  if (
    parts[0] === 'signin' ||
    parts[0] === 'signup' ||
    parts[0] === 'profile' ||
    parts[0] === 'terms' ||
    parts[0] === 'privacy' ||
    parts[0] === 'vertex'
  )
    return { view: parts[0] }
  // Vertex's old address, from when it was the Flowpy Playground.
  if (parts[0] === 'flowpy-playground') return { view: 'vertex' }
  if (parts[0] === 'observer') {
    if (parts[1] === 'dataset') return { view: 'observer', tab: 'dataset' }
    return parts[1] ? { view: 'observer', tab: 'workbench', eventId: parts[1] } : { view: 'observer', tab: 'workbench' }
  }
  if (parts[0] === 'weather') return { view: 'conditions' }
  if (parts[0] === 'route-planner') {
    if (!parts[1]) return { view: 'route-planner' }
    const tool = PLANNER_TOOLS.find((t) => t === parts[2])
    return tool ? { view: 'route-planner', tripId: parts[1], tool } : { view: 'route-planner', tripId: parts[1] }
  }
  if (parts[0] === 'technical-notes') return parts[1] ? { view: 'technical-notes', note: parts[1] } : { view: 'technical-notes' }
  if (parts[0] === 'u' && parts[1]) return { view: 'user', username: parts[1] }
  if (parts[0] !== 'trips') return { view: 'home' }
  if (!parts[1]) return { view: 'trips', sub: { kind: 'home' } }
  if (parts[1] === 'new') return { view: 'trips', sub: parts[2] === 'route' ? { kind: 'new', withRoute: true } : { kind: 'new' } }
  if (parts[1] === 'community') return { view: 'trips', sub: { kind: 'community' } }
  const tab = PHASE_IDS.find((p) => p === parts[2])
  return { view: 'trips', sub: { kind: 'trip', id: parts[1], tab } }
}

export function formatRoute(r: Route): string {
  if (r.view === 'home') return '#/'
  if (r.view === 'user') return `#/u/${encodeURIComponent(r.username)}`
  if (r.view === 'conditions') return r.center ? `#/conditions/${encodeURIComponent(r.center)}` : '#/conditions'
  if (r.view === 'route-planner')
    return r.tripId ? `#/route-planner/${encodeURIComponent(r.tripId)}${r.tool ? `/${r.tool}` : ''}` : '#/route-planner'
  if (r.view === 'technical-notes') return r.note ? `#/technical-notes/${encodeURIComponent(r.note)}` : '#/technical-notes'
  if (r.view === 'observer')
    return r.tab === 'dataset' ? '#/observer/dataset' : r.eventId ? `#/observer/${encodeURIComponent(r.eventId)}` : '#/observer'
  if (r.view !== 'trips') return `#/${r.view}`
  const s = r.sub
  if (s.kind === 'home') return '#/trips'
  if (s.kind === 'new') return s.withRoute ? '#/trips/new/route' : '#/trips/new'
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
