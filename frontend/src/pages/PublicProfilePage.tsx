import { useEffect, useState } from 'react'
import { api } from '../api/client'
import { useUser } from '../api/auth'
import { stateName } from '../api/states'
import { useCommunityList, useCommunityTrips, useOpenSet } from '../api/tripLists'
import type { PublicProfile } from '../api/types'
import Avatar from '../components/Avatar'
import Icon from '../components/Icon'
import { CommunityTable, ExpandAll } from '../components/TripsTable'
import { sentence } from './AuthPage'

// Someone's profile as anyone signed in sees it, at #/u/<username>: their
// avatar, username, and location, and the trips they've shared. Never their
// email. The Community tab's "Shared by" links here.

type Load = { status: 'loading' } | { status: 'missing' } | { status: 'error'; message: string } | { status: 'ok'; profile: PublicProfile }

function SharedTrips({ username }: { username: string }) {
  const { items, loading, error, retry } = useCommunityTrips(username)
  const f = useCommunityList(items)
  const open = useOpenSet()

  let body
  if (error) {
    body = (
      <div className="card-body">
        <p className="callout callout-error" role="alert">
          Couldn’t load shared trips. {sentence(error)}
        </p>
        <button type="button" className="btn btn-quiet btn-sm" onClick={retry}>
          Try again
        </button>
      </div>
    )
  } else if (loading) {
    body = <p className="card-body help">Loading shared trips…</p>
  } else if (items.length === 0) {
    body = <p className="card-body help">No shared trips yet. A trip shows here once it’s reflected on and shared.</p>
  } else {
    body = <CommunityTable f={f} open={open} showAuthor={false} />
  }

  return (
    <section className="card" aria-labelledby="shared-trips">
      <div className="card-head">
        <h2 className="card-title" id="shared-trips">
          Shared trips
        </h2>
        {items.length > 1 && (
          <div className="card-aside">
            <ExpandAll ids={f.shown.map((t) => t.id)} open={open} />
          </div>
        )}
      </div>
      {body}
    </section>
  )
}

export default function PublicProfilePage({ username }: { username: string }) {
  const me = useUser()
  const [load, setLoad] = useState<Load>({ status: 'loading' })

  useEffect(() => {
    let live = true
    setLoad({ status: 'loading' })
    api.getPublicProfile(username).then(
      (profile) => live && setLoad(profile ? { status: 'ok', profile } : { status: 'missing' }),
      (e) => live && setLoad({ status: 'error', message: sentence(e instanceof Error ? e.message : String(e)) }),
    )
    return () => {
      live = false
    }
  }, [username])

  if (load.status === 'loading') {
    return (
      <p className="auth-loading" role="status">
        Loading…
      </p>
    )
  }
  if (load.status !== 'ok') {
    return (
      <div className="people-page">
        <div className="card empty empty-lg">
          <p className="empty-title">{load.status === 'missing' ? `No one goes by ${username}` : 'Couldn’t load this profile'}</p>
          <p>{load.status === 'missing' ? 'They may have changed their username.' : load.message}</p>
          <a className="btn btn-quiet" href="#/trips/community">
            Back to shared trips
          </a>
        </div>
      </div>
    )
  }

  const p = load.profile
  const where = [p.city, stateName(p.state)].filter(Boolean).join(', ')
  const since = new Date(p.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const isMe = p.id === me.id

  return (
    <div className="people-page">
      <a className="back-link" href="#/trips/community">
        <Icon name="arrow-left" size={14} />
        Shared trips
      </a>
      <header className="account-head">
        <Avatar user={p} size={96} className="account-avatar" />
        <div className="account-id">
          <h1>
            {p.username}
            {p.is_test && (
              <span className="badge badge-test" title="Seeded test data, not a real person">
                Test account
              </span>
            )}
          </h1>
          <p className="account-meta">
            {where && <span>{where}</span>}
            <span>Member since {since}</span>
            <span>
              {p.shared_trips} shared trip{p.shared_trips === 1 ? '' : 's'}
            </span>
          </p>
        </div>
        {isMe && (
          <a className="btn btn-quiet" href="#/profile">
            Edit profile
          </a>
        )}
      </header>
      <SharedTrips username={p.username} />
    </div>
  )
}
