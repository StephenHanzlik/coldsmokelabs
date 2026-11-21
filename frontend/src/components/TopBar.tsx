import { useAuth, useRunout, useRunoutTuning } from '../api/auth'
import { INNOVATE_NOTE, IS_INNOVATE } from '../api/site'
import { IS_DEMO, leaveDemo, restartDemo } from '../api/demo'
import Avatar from './Avatar'
import Icon from './Icon'

export type View = 'home' | 'trips' | 'conditions' | 'route-planner' | 'technical-notes' | 'flowpy-playground' | 'signin' | 'signup' | 'profile'

// The signed-in user's avatar and name (just the avatar on the landing page),
// opening their profile; or a sign-in link. Nothing while the session is still
// being checked, so it doesn't flash "Sign in" at someone who is.
function Account({ view, onNavigate }: { view: Current; onNavigate: (v: View) => void }) {
  const { state } = useAuth()
  if (IS_DEMO) return <DemoActions />
  if (state.status === 'loading') return null
  if (state.status === 'signed-out') {
    if (view === 'signin' || view === 'signup') return null
    return (
      <button className="topbar-link" onClick={() => onNavigate('signin')}>
        Sign in
      </button>
    )
  }
  return (
    <button
      className="topbar-account"
      aria-current={view === 'profile' ? 'page' : undefined}
      aria-label={`Your profile (${state.user.username})`}
      onClick={() => onNavigate('profile')}
    >
      <Avatar user={state.user} size={28} />
      {view !== 'home' && <span className="hide-narrow">{state.user.username}</span>}
    </button>
  )
}

// In the demo, the account's place holds the ways out: start over, leave,
// and the real thing.
function DemoActions() {
  return (
    <>
      <button className="topbar-link hide-narrow" onClick={restartDemo}>
        Start over
      </button>
      <button className="topbar-link hide-narrow" onClick={() => leaveDemo('#/')}>
        Leave demo
      </button>
      <button className="btn btn-accent btn-sm demo-cta" aria-label="Create a free account" onClick={() => leaveDemo('#/signup')}>
        <span className="demo-cta-long">Create a free account</span>
        <span className="demo-cta-short">Sign up</span>
      </button>
    </>
  )
}

// view is the current page; a public profile (user) or a legal page highlights nothing.
type Current = View | 'user' | 'terms' | 'privacy'

export default function TopBar({ view, onNavigate }: { view: Current; onNavigate: (v: View) => void }) {
  // Conditions and the Route planner never show on the landing page;
  // elsewhere only once signed in.
  const { state } = useAuth()
  const conditions = state.status === 'signed-in'
  const notes = useRunout()
  const playground = useRunoutTuning()
  // Sign in and sign up show no Trips link: the trips need an account first.
  const trips = view !== 'signin' && view !== 'signup'
  return (
    <header className="topbar">
      <button className="wordmark" onClick={() => onNavigate('home')} aria-label="ColdSmoke Labs home">
        <Icon name="mark" size={20} />
        <span>
          ColdSmoke Labs<span className="wordmark-dot">.</span>
        </span>
      </button>
      {IS_DEMO && (
        <span className="topbar-demo" title="Sample trips, kept in this browser. Nothing is saved to an account.">
          Demo
        </span>
      )}
      {IS_INNOVATE && (
        <span className="topbar-innovate" title={INNOVATE_NOTE}>
          Innovate
        </span>
      )}

      {view === 'home' ? (
        <nav className="topbar-nav topbar-nav-end" aria-label="Main">
          <a href="#how-it-works" className="topbar-link hide-narrow">
            How it works
          </a>
          <Account view={view} onNavigate={onNavigate} />
          {!IS_DEMO && (
            <button className="btn btn-accent btn-sm" onClick={() => onNavigate('trips')}>
              Open trips
            </button>
          )}
        </nav>
      ) : (
        <>
          {(trips || conditions) && (
            <nav className="topbar-nav" aria-label="Main">
              {trips && (
                <button className="topbar-link" aria-current={view === 'trips' ? 'page' : undefined} onClick={() => onNavigate('trips')}>
                  Trips
                </button>
              )}
              {conditions && (
                <button className="topbar-link" aria-current={view === 'conditions' ? 'page' : undefined} onClick={() => onNavigate('conditions')}>
                  Conditions
                </button>
              )}
              {conditions && (
                <button
                  className="topbar-link"
                  aria-current={view === 'route-planner' ? 'page' : undefined}
                  onClick={() => onNavigate('route-planner')}
                >
                  Route planner
                </button>
              )}
              {notes && (
                <button
                  className="topbar-link hide-narrow"
                  aria-current={view === 'technical-notes' ? 'page' : undefined}
                  onClick={() => onNavigate('technical-notes')}
                >
                  Technical notes
                </button>
              )}
              {playground && (
                <button
                  className="topbar-link hide-narrow"
                  aria-current={view === 'flowpy-playground' ? 'page' : undefined}
                  onClick={() => onNavigate('flowpy-playground')}
                >
                  Flowpy Playground
                </button>
              )}
            </nav>
          )}
          <div className="topbar-nav topbar-nav-end">
            <Account view={view} onNavigate={onNavigate} />
          </div>
        </>
      )}
    </header>
  )
}
