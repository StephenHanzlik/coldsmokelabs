import { useCallback, useEffect, useMemo, useState } from 'react'
import { SIGNED_OUT_EVENT, USING_MOCK_API, api } from './api/client'
import { IS_DEMO } from './api/demo'
import DemoGuide from './components/DemoGuide'
import { Auth, AuthContext, AuthState } from './api/auth'
import { Route, navigate, parseRoute } from './api/route'
import type { Profile } from './api/types'
import AuthPage from './pages/AuthPage'
import Landing from './pages/Landing'
import ProfilePage from './pages/ProfilePage'
import PublicProfilePage from './pages/PublicProfilePage'
import TripsPage from './pages/TripsPage'
import ConditionsPage from './pages/ConditionsPage'
import RoutePlannerPage from './pages/RoutePlannerPage'
import TopBar, { View } from './components/TopBar'
import SiteFooter from './components/SiteFooter'
import { PrivacyPage, TermsPage } from './pages/LegalPage'
import TechnicalNotesPage from './pages/TechnicalNotesPage'
import VertexPage from './pages/VertexPage'
import ObserverPage from './pages/ObserverPage'

// `?capture` hides the mock banner, for product screenshots taken in mock mode.
// The demo says so in the top bar instead.
const SHOW_MOCK_BANNER = USING_MOCK_API && !IS_DEMO && !new URLSearchParams(window.location.search).has('capture')

// Pages that need an account. Signed out, they show the sign-in form in
// their place and open once you're in.
const needsAccount = (r: Route) =>
  r.view === 'trips' || r.view === 'profile' || r.view === 'user' || r.view === 'conditions' || r.view === 'route-planner' ||
  r.view === 'technical-notes' ||
  r.view === 'vertex' ||
  r.view === 'observer'

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash))
  const [authState, setAuthState] = useState<AuthState>({ status: 'loading' })
  const [sessionEnded, setSessionEnded] = useState(false)

  useEffect(() => {
    let live = true
    api
      .me()
      .then((user) => live && setAuthState(user ? { status: 'signed-in', user } : { status: 'signed-out' }))
      // The API is unreachable: treat as signed out, so the sign-in form
      // shows its own error on the next attempt rather than a blank page.
      .catch(() => live && setAuthState({ status: 'signed-out' }))
    // Any request answered 401: the session expired or was ended elsewhere.
    const onSignedOut = () =>
      setAuthState((prev) => {
        if (prev.status === 'signed-in') setSessionEnded(true)
        return { status: 'signed-out' }
      })
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut)
    return () => {
      live = false
      window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut)
    }
  }, [])

  useEffect(() => {
    const onChange = () => {
      const hash = window.location.hash
      const next = parseRoute(hash)
      // An in-page anchor such as #how-it-works isn't a route: the browser has
      // already scrolled to it, so don't send the page back to the top.
      const isAnchor = hash !== '' && !hash.startsWith('#/')
      setRoute((prev) => {
        // Moving between screens, or between a trip's phases, starts at the
        // top: a phase is usually left from its foot, and the next one starts
        // with its header. Only the same screen again keeps its place.
        const sameScreen =
          prev.view === 'trips' &&
          next.view === 'trips' &&
          prev.sub.kind === 'trip' &&
          next.sub.kind === 'trip' &&
          prev.sub.id === next.sub.id &&
          (prev.sub.tab ?? null) === (next.sub.tab ?? null)
        if (!sameScreen && !isAnchor) window.scrollTo({ top: 0 })
        return next
      })
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const setUser = useCallback((user: Profile) => {
    setSessionEnded(false)
    setAuthState({ status: 'signed-in', user })
  }, [])
  const signOut = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setAuthState({ status: 'signed-out' })
      navigate({ view: 'home' })
    }
  }, [])
  const auth = useMemo<Auth>(() => ({ state: authState, setUser, signOut }), [authState, setUser, signOut])

  const go = (v: View) =>
    navigate(
      v === 'trips' ? { view: 'trips', sub: { kind: 'home' } } : v === 'observer' ? { view: 'observer', tab: 'workbench' } : { view: v },
    )
  const signedIn = authState.status === 'signed-in'
  const gated = needsAccount(route) && !signedIn

  let page
  if (gated) {
    page =
      authState.status === 'loading' ? (
        <p className="auth-loading" role="status">
          Loading…
        </p>
      ) : (
        <AuthPage
          // Start a trip on the landing page leads here: a new visitor most
          // likely has no account yet.
          initialMode={route.view === 'trips' && route.sub.kind === 'new' ? 'signup' : 'signin'}
          onDone={() => {}}
          reason={sessionEnded ? 'Your session ended. Sign in again to pick up where you were.' : undefined} />
      )
  } else if (route.view === 'signin' || route.view === 'signup') {
    page = signedIn ? (
      <Redirect to={{ view: 'trips', sub: { kind: 'home' } }} />
    ) : (
      <AuthPage
        initialMode={route.view}
        // Keeps the address on #/signin or #/signup; reset stays on #/signin.
        onMode={(m) => navigate({ view: m === 'signup' ? 'signup' : 'signin' }, { replace: true })}
        onDone={() => navigate({ view: 'trips', sub: { kind: 'home' } }, { replace: true })}
      />
    )
  } else if (route.view === 'home') {
    page = <Landing onStartTrip={() => navigate({ view: 'trips', sub: { kind: 'new' } })} />
  } else if (route.view === 'trips') {
    // Keyed by user, so a different account never sees the last one's list.
    page = (
      <TripsPage
        key={signedIn ? authState.user.id : 'none'}
        route={route.sub}
        onNavigate={(sub, opts) => navigate({ view: 'trips', sub }, opts)}
      />
    )
  } else if (route.view === 'terms') {
    page = <TermsPage />
  } else if (route.view === 'privacy') {
    page = <PrivacyPage />
  } else if (route.view === 'profile') {
    page = <ProfilePage />
  } else if (route.view === 'user') {
    // Public profiles are part of Community; with it off, the link goes to
    // the trips.
    page = authState.status === 'signed-in' && authState.user.features?.community ? (
      <PublicProfilePage key={route.username} username={route.username} />
    ) : (
      <Redirect to={{ view: 'trips', sub: { kind: 'home' } }} />
    )
  } else if (route.view === 'technical-notes') {
    // Only for the accounts that get the avalanche path check; anyone else
    // goes to the trips, as if the page didn't exist.
    page = authState.status === 'signed-in' && authState.user.features?.runout ? (
      <TechnicalNotesPage key={route.note ?? 'index'} note={route.note} />
    ) : (
      <Redirect to={{ view: 'trips', sub: { kind: 'home' } }} />
    )
  } else if (route.view === 'vertex') {
    // Only for the accounts that tune the avalanche path model; anyone else
    // goes to the trips, as if the page didn't exist.
    page = authState.status === 'signed-in' && authState.user.features?.runout_tuning ? (
      <VertexPage />
    ) : (
      <Redirect to={{ view: 'trips', sub: { kind: 'home' } }} />
    )
  } else if (route.view === 'observer') {
    // Only for observer accounts; anyone else goes to the trips.
    page = authState.status === 'signed-in' && authState.user.features?.observer ? (
      <ObserverPage tab={route.tab} eventId={route.eventId} />
    ) : (
      <Redirect to={{ view: 'trips', sub: { kind: 'home' } }} />
    )
  } else if (route.view === 'route-planner') {
    page = (
      <div className="page">
        <h1 className="page-title">Route planner</h1>
        {!route.tripId && <DemoGuide id="route-planner" />}
        {/* Keyed by trip, so a trip's link opens on its own route. */}
        <RoutePlannerPage key={`${route.tripId ?? 'mine'}/${route.tool ?? ''}`} tripId={route.tripId} tool={route.tool} />
      </div>
    )
  } else {
    page = (
      <div className="page">
        <h1 className="page-title">Conditions</h1>
        <DemoGuide id="conditions" />
        {/* Keyed by center, so another trip's link opens on its own center. */}
        <ConditionsPage key={route.center ?? 'all'} center={route.center} />
      </div>
    )
  }

  return (
    <AuthContext.Provider value={auth}>
      <div className={`app app-${route.view}`}>
        <TopBar view={route.view} onNavigate={go} />
        {SHOW_MOCK_BANNER && (
          <p className="mock-banner" role="status">
            Mock data: sample trips stored in this browser, not the API.
          </p>
        )}
        {page}
        {route.view !== 'home' && <SiteFooter />}
      </div>
    </AuthContext.Provider>
  )
}

function Redirect({ to }: { to: Route }) {
  useEffect(() => navigate(to, { replace: true }), [to])
  return null
}
