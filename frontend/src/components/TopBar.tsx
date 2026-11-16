import { useAuth } from '../api/auth'
import Avatar from './Avatar'
import Icon from './Icon'

export type View = 'home' | 'trips' | 'weather' | 'signin' | 'signup' | 'profile'

// The signed-in user's avatar and name, opening their profile; or a sign-in
// link. Nothing while the session is still being checked, so it doesn't
// flash "Sign in" at someone who is.
function Account({ view, onNavigate }: { view: View | 'user'; onNavigate: (v: View) => void }) {
  const { state } = useAuth()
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
      <span className="hide-narrow">{state.user.username}</span>
    </button>
  )
}

// view is the current page; a public profile (user) highlights nothing.
export default function TopBar({ view, onNavigate }: { view: View | 'user'; onNavigate: (v: View) => void }) {
  return (
    <header className="topbar">
      <button className="wordmark" onClick={() => onNavigate('home')} aria-label="Companion home">
        <Icon name="mark" size={20} />
        <span>
          Companion<span className="wordmark-dot">.</span>
        </span>
      </button>

      {view === 'home' ? (
        <nav className="topbar-nav topbar-nav-end" aria-label="Main">
          <a href="#how-it-works" className="topbar-link hide-narrow">
            How it works
          </a>
          <button className="topbar-link hide-narrow" onClick={() => onNavigate('weather')}>
            Weather
          </button>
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
            <button className="topbar-link" aria-current={view === 'weather' ? 'page' : undefined} onClick={() => onNavigate('weather')}>
              Weather
            </button>
          </nav>
          <div className="topbar-nav topbar-nav-end">
            <Account view={view} onNavigate={onNavigate} />
          </div>
        </>
      )}
    </header>
  )
}
