import { useAuth } from '../api/auth'
import Avatar from './Avatar'
import Icon from './Icon'

export type View = 'home' | 'trips' | 'conditions' | 'signin' | 'profile'

// The signed-in user's avatar and name, opening their profile; or a sign-in
// link. Nothing while the session is still being checked, so it doesn't
// flash "Sign in" at someone who is.
function Account({ view, onNavigate }: { view: View | 'user'; onNavigate: (v: View) => void }) {
  const { state } = useAuth()
  if (state.status === 'loading') return null
  if (state.status === 'signed-out') {
    if (view === 'signin') return null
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
      <span className="hide-narrow">{state.user.username}</span>
    </button>
  )
}

// view is the current page; a public profile (user) highlights nothing.
export default function TopBar({ view, onNavigate }: { view: View | 'user'; onNavigate: (v: View) => void }) {
  // Conditions shows only once signed in, and only to the users it's open to.
  const { state } = useAuth()
  const conditions = state.status === 'signed-in' && state.user.can_see_conditions
  return (
    <header className="topbar">
      <button className="wordmark" onClick={() => onNavigate('home')} aria-label="ColdSmoke Labs home">
        <Icon name="mark" size={20} />
        <span>
          ColdSmoke Labs<span className="wordmark-dot">.</span>
        </span>
      </button>

      {view === 'home' ? (
        <nav className="topbar-nav topbar-nav-end" aria-label="Main">
          <a href="#how-it-works" className="topbar-link hide-narrow">
            How it works
          </a>
          {conditions && (
            <button className="topbar-link hide-narrow" onClick={() => onNavigate('conditions')}>
              Conditions
            </button>
          )}
          <Account view={view} onNavigate={onNavigate} />
          <button className="btn btn-accent btn-sm" onClick={() => onNavigate('trips')}>
            Open trips
          </button>
        </nav>
      ) : (
        <>
          <nav className="topbar-nav" aria-label="Main">
            <button className="topbar-link" aria-current={view === 'trips' ? 'page' : undefined} onClick={() => onNavigate('trips')}>
              Trips
            </button>
            {conditions && (
              <button className="topbar-link" aria-current={view === 'conditions' ? 'page' : undefined} onClick={() => onNavigate('conditions')}>
                Conditions
              </button>
            )}
          </nav>
          <div className="topbar-nav topbar-nav-end">
            <Account view={view} onNavigate={onNavigate} />
          </div>
        </>
      )}
    </header>
  )
}
