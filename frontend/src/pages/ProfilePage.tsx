import { ChangeEvent, FormEvent, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api/client'
import { useAuth, useUser } from '../api/auth'
import { prepareAvatar } from '../api/avatarImage'
import { US_STATES, stateName } from '../api/states'
import Avatar from '../components/Avatar'
import { Card, Field } from '../components/Form'
import Icon from '../components/Icon'
import { CONTACT_EMAIL, FEEDBACK_HREF } from '../api/legal'
import { sentence } from './AuthPage'

const MIN_PASSWORD = 12

const message = (err: unknown) => sentence(err instanceof Error ? err.message : String(err))

function Status({ error, saved }: { error: string | null; saved: string | null }) {
  if (error)
    return (
      <p className="callout callout-error" role="alert">
        {error}
      </p>
    )
  if (saved)
    return (
      <p className="callout callout-ok" role="status">
        <Icon name="check" size={14} />
        {saved}
      </p>
    )
  return null
}

function PhotoAndDetails() {
  const id = useId()
  const user = useUser()
  const { setUser } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)
  const [username, setUsername] = useState(user.username)
  const [city, setCity] = useState(user.city ?? '')
  const [state, setState] = useState(user.state ?? '')
  const [busy, setBusy] = useState<'photo' | 'details' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const changed = username.trim().toLowerCase() !== user.username || city.trim() !== (user.city ?? '') || state !== (user.state ?? '')

  async function run(kind: 'photo' | 'details', fn: () => Promise<string>) {
    setBusy(kind)
    setError(null)
    setSaved(null)
    try {
      setSaved(await fn())
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(null)
    }
  }

  function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still fires
    if (!file) return
    run('photo', async () => {
      setUser(await api.uploadAvatar(await prepareAvatar(file)))
      return 'Photo updated.'
    })
  }

  function saveDetails(e: FormEvent) {
    e.preventDefault()
    if (!changed || busy) return
    run('details', async () => {
      const next = await api.updateProfile({ username: username.trim(), city: city.trim(), state })
      setUser(next)
      setUsername(next.username)
      setCity(next.city ?? '')
      return 'Profile saved.'
    })
  }

  return (
    <Card title="Profile">
      <form className="card-body" onSubmit={saveDetails}>
        <div className="photo-row">
          <Avatar user={user} size={72} />
          <div className="photo-actions">
            <div className="btn-row">
              <button type="button" className="btn btn-quiet btn-sm" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                {busy === 'photo' ? 'Uploading…' : user.avatar_url ? 'Change photo' : 'Upload a photo'}
              </button>
              {user.avatar_url && (
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={busy !== null}
                  onClick={() =>
                    run('photo', async () => {
                      setUser(await api.deleteAvatar())
                      return 'Photo removed.'
                    })
                  }
                >
                  Remove
                </button>
              )}
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={pickPhoto} />
        </div>

        <Field label="Username" help="— 3 to 30 letters, numbers, hyphens, or underscores" htmlFor={`${id}-username`}>
          <input
            id={`${id}-username`}
            className="input"
            autoComplete="nickname"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={30}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </Field>
        <div className="grid-2">
          <Field label="City" htmlFor={`${id}-city`}>
            <input
              id={`${id}-city`}
              className="input"
              autoComplete="address-level2"
              maxLength={100}
              placeholder="e.g. Crested Butte"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </Field>
          <Field label="State" htmlFor={`${id}-state`}>
            <select id={`${id}-state`} className="input" autoComplete="address-level1" value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">No state</option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Status error={error} saved={saved} />
        <div className="form-foot">
          <button type="submit" className="btn btn-accent" disabled={!changed || busy !== null}>
            {busy === 'details' ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </Card>
  )
}

function EmailCard() {
  const id = useId()
  const user = useUser()
  const { setUser } = useAuth()
  const [email, setEmail] = useState(user.email)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const changed = email.trim().toLowerCase() !== user.email

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!changed || !password || busy) return
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      const next = await api.changeEmail({ email: email.trim(), current_password: password })
      setUser(next)
      setEmail(next.email)
      setPassword('')
      setSaved('Email changed. Use it the next time you sign in.')
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Email">
      <form className="card-body" onSubmit={submit}>
        <Field label="Email" htmlFor={`${id}-email`}>
          <input
            id={`${id}-email`}
            className="input"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        {changed && (
          <Field label="Current password" help="— to confirm it’s you" htmlFor={`${id}-pw`}>
            <input
              id={`${id}-pw`}
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        )}
        <Status error={error} saved={saved} />
        <div className="form-foot">
          <button type="submit" className="btn btn-accent" disabled={!changed || !password || busy}>
            {busy ? 'Saving…' : 'Change email'}
          </button>
        </div>
      </form>
    </Card>
  )
}

function PasswordCard() {
  const id = useId()
  const user = useUser()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const short = next.length > 0 && next.length < MIN_PASSWORD
  const ready = current !== '' && next.length >= MIN_PASSWORD && !busy

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      await api.changePassword({ current_password: current, new_password: next })
      setCurrent('')
      setNext('')
      setSaved('Password changed. Any other browsers you were signed in on are signed out.')
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Password">
      <form className="card-body" onSubmit={submit}>
        {/* Lets password managers tie the new password to this account. */}
        <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
        <div className="grid-2">
          <Field label="Current password" htmlFor={`${id}-current`}>
            <input
              id={`${id}-current`}
              className="input"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </Field>
          <Field label="New password" help={`— at least ${MIN_PASSWORD} characters`} htmlFor={`${id}-new`}>
            <input
              id={`${id}-new`}
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={256}
              aria-invalid={short}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </Field>
        </div>
        <Status error={error} saved={saved} />
        <div className="form-foot">
          <button type="submit" className="btn btn-accent" disabled={!ready}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </Card>
  )
}

function DeleteAccountCard() {
  const id = useId()
  const user = useUser()
  const { signOut } = useAuth()
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Folded by default, so the page's last card isn't a red form waiting under
  // every visit. Folding it again clears what was typed.
  const [open, setOpen] = useState(false)
  const confirmRef = useRef<HTMLInputElement>(null)
  // The Delete button goes once the form opens, so focus moves to the form.
  useEffect(() => {
    if (open) confirmRef.current?.focus()
  }, [open])
  const ready = typed.trim() === user.username && password !== '' && !busy

  function toggle() {
    if (open) {
      setTyped('')
      setPassword('')
      setError(null)
    }
    setOpen(!open)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      await api.deleteAccount({ username: typed.trim(), current_password: password })
      // The session is gone with the account; this resets the app and goes home.
      await signOut()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <Card
      title="Delete account"
      className={`card-fold ${open ? 'card-danger is-open' : ''}`}
      aside={
        !open && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            aria-expanded={false}
            aria-controls={`${id}-body`}
            onClick={toggle}
          >
            Delete
          </button>
        )
      }
    >
      <form className="card-body" id={`${id}-body`} hidden={!open} onSubmit={submit}>
        <p className="delete-account-what">
          This deletes your account and everything in it. <strong>It can’t be undone.</strong>
        </p>
        <div className="grid-2">
          <Field label={<>Type <span className="mono">{user.username}</span> to confirm</>} htmlFor={`${id}-confirm`}>
            <input
              id={`${id}-confirm`}
            ref={confirmRef}
              className="input"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
          <Field label="Current password" htmlFor={`${id}-pw`}>
            <input
              id={`${id}-pw`}
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        </div>
        <Status error={error} saved={null} />
        <div className="form-foot">
          <div className="btn-row">
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={toggle}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" disabled={!ready}>
              {busy ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </div>
      </form>
    </Card>
  )
}

// Product news: the account's opt-in to email about new features. It saves
// as soon as the box changes, as there's nothing else in the card to save.
function ProductNewsCard() {
  const id = useId()
  const user = useUser()
  const { setUser } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  async function change(subscribed: boolean) {
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      setUser(await api.setProductNews(subscribed))
      setSaved(subscribed ? 'You’ll get product news.' : 'You won’t get product news.')
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Product news">
      <div className="card-body product-news-card">
        <label className="check" htmlFor={`${id}-news`}>
          <input
            id={`${id}-news`}
            type="checkbox"
            checked={user.product_news}
            disabled={busy}
            onChange={(e) => void change(e.target.checked)}
          />
          <span>
            Email me about new features
            <span className="check-help">
              Now and then, when something new ships, sent to {user.email}.
            </span>
          </span>
        </label>
        <Status error={error} saved={saved} />
      </div>
    </Card>
  )
}

// Where to send a bug, a feature idea, or any other feedback. The address is
// shown as well as linked, for anyone without a mail app set up.
function FeedbackCard() {
  return (
    <Card title="Feedback">
      <div className="card-body feedback-card">
        <p>
          Found a bug, want a feature, or have a thought on how the app works? Email{' '}
          <a href={FEEDBACK_HREF}>{CONTACT_EMAIL}</a>.
        </p>
        <a className="btn btn-quiet" href={FEEDBACK_HREF}>
          <Icon name="mail" size={14} />
          Email feedback
        </a>
      </div>
    </Card>
  )
}

export default function ProfilePage() {
  const user = useUser()
  const { signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const where = [user.city, stateName(user.state)].filter(Boolean).join(', ')
  const since = new Date(user.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <div className="account-page">
      <header className="account-head">
        <Avatar user={user} size={96} className="account-avatar" />
        <div className="account-id">
          <h1>{user.username}</h1>
          <p className="account-meta">
            {where && <span>{where}</span>}
            <span>Member since {since}</span>
          </p>
        </div>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={signingOut}
          onClick={() => {
            setSigningOut(true)
            signOut().finally(() => setSigningOut(false))
          }}
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </header>
      <PhotoAndDetails />
      <EmailCard />
      <PasswordCard />
      <ProductNewsCard />
      <FeedbackCard />
      <DeleteAccountCard />
    </div>
  )
}
