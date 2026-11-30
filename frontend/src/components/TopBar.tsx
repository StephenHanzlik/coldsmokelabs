import { useEffect, useRef, useState } from 'react'
import { useAuth, useObserver, useRunout, useRunoutTuning } from '../api/auth'
import { INNOVATE_NOTE, IS_INNOVATE } from '../api/site'
import { IS_DEMO, leaveDemo } from '../api/demo'
import Avatar from './Avatar'
import Icon from './Icon'

export type View = 'home' | 'trips' | 'conditions' | 'route-planner' | 'technical-notes' | 'vertex' | 'observer' | 'signin' | 'signup' | 'profile'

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

// In the demo, the account's place holds the ways out: leave, and the real thing.
function DemoActions() {
  return (
    <>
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

// On narrower screens there's no room for Technical notes and
// Vertex beside the three main links, so they fold under a More button
// (shown only up to 1040px, where those two links hide). It closes on a pick,
// on Escape, and on a tap anywhere else.
function MoreMenu({
  items,
  view,
  onNavigate,
}: {
  items: { view: View; label: string }[]
  view: Current
  onNavigate: (v: View) => void
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  if (items.length === 0) return null
  const here = items.some((i) => i.view === view)
  return (
    <div className="topbar-more" ref={wrap}>
      <button
        className="topbar-link topbar-more-btn"
        aria-expanded={open}
        aria-controls="topbar-more-list"
        aria-label="More pages"
        aria-current={here ? 'page' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={20} />
      </button>
      {open && (
        <ul className="topbar-more-list" id="topbar-more-list">
          {items.map((i) => (
            <li key={i.view}>
              <button
                aria-current={view === i.view ? 'page' : undefined}
                onClick={() => {
                  setOpen(false)
                  onNavigate(i.view)
                }}
              >
                {i.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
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
  const vertex = useRunoutTuning()
  const observer = useObserver()
  // Sign in and sign up show no Trips link: the trips need an account first.
  const trips = view !== 'signin' && view !== 'signup'
  return (
    <header className="topbar">
      <button
        className={`wordmark${IS_INNOVATE ? ' is-innovate' : ''}`}
        onClick={() => onNavigate('home')}
        aria-label="ColdSmoke Labs home"
      >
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
                  className="topbar-link topbar-extra"
                  aria-current={view === 'technical-notes' ? 'page' : undefined}
                  onClick={() => onNavigate('technical-notes')}
                >
                  Technical notes
                </button>
              )}
              {vertex && (
                <button
                  className="topbar-link topbar-extra"
                  aria-current={view === 'vertex' ? 'page' : undefined}
                  onClick={() => onNavigate('vertex')}
                >
                  Vertex
                </button>
              )}
              {observer && (
                <button
                  className="topbar-link topbar-extra"
                  aria-current={view === 'observer' ? 'page' : undefined}
                  onClick={() => onNavigate('observer')}
                >
                  Observer
                </button>
              )}
              <MoreMenu
                items={[
                  ...(notes ? [{ view: 'technical-notes' as const, label: 'Technical notes' }] : []),
                  ...(vertex ? [{ view: 'vertex' as const, label: 'Vertex' }] : []),
                  ...(observer ? [{ view: 'observer' as const, label: 'Observer' }] : []),
                ]}
                view={view}
                onNavigate={onNavigate}
              />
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
