import { FormEvent, useId, useState } from 'react'
import { api } from '../api/client'
import { useAuth } from '../api/auth'
import { Field } from '../components/Form'
import Icon from '../components/Icon'

export type AuthMode = 'signin' | 'signup'

const MIN_PASSWORD = 12

// Sign in or create an account. Shown at #/signin and #/signup, and in place
// of any page that needs an account, in which case that page opens once
// you're in (onDone does nothing then: the page renders by itself).
export default function AuthPage({
  mode,
  onMode,
  onDone,
  reason,
}: {
  mode: AuthMode
  onMode: (m: AuthMode) => void
  onDone: () => void
  reason?: string
}) {
  const id = useId()
  const { setUser } = useAuth()
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const signup = mode === 'signup'
  const shortPassword = signup && password.length > 0 && password.length < MIN_PASSWORD
  const ready = email.trim() !== '' && password !== '' && (!signup || (username.trim() !== '' && !shortPassword)) && !busy

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const user = signup
        ? await api.signup({ email: email.trim(), username: username.trim(), password })
        : await api.login({ email: email.trim(), password })
      setUser(user)
      onDone()
    } catch (err) {
      setError(sentence(err instanceof Error ? err.message : String(err)))
      setBusy(false)
    }
  }

  function switchMode(m: AuthMode) {
    setError(null)
    onMode(m)
  }

  return (
    <div className="auth-page">
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        <div className="auth-head">
          <Icon name="mark" size={22} />
          <h1 id={`${id}-title`}>{signup ? 'Create your account' : 'Sign in'}</h1>
          <p className="help">{reason ?? (signup ? 'Your trips are private to your account.' : 'Welcome back. Sign in to open your trips.')}</p>
        </div>
        <form className="card-body" onSubmit={submit} noValidate>
          <Field label="Email" htmlFor={`${id}-email`}>
            <input
              id={`${id}-email`}
              className="input"
              type="email"
              autoComplete={signup ? 'email' : 'username'}
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </Field>
          {signup && (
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
          )}
          <Field label="Password" help={signup ? `— at least ${MIN_PASSWORD} characters` : undefined} htmlFor={`${id}-password`}>
            <div className="password-row">
              <input
                id={`${id}-password`}
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={signup ? MIN_PASSWORD : undefined}
                maxLength={256}
                aria-invalid={shortPassword}
                aria-describedby={shortPassword ? `${id}-pw-short` : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" className="btn btn-quiet" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {shortPassword && (
              <p className="field-note" id={`${id}-pw-short`}>
                {MIN_PASSWORD - password.length} more character{MIN_PASSWORD - password.length === 1 ? '' : 's'}. A few unrelated words make a strong one.
              </p>
            )}
          </Field>
          {error && (
            <p className="callout callout-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-accent btn-block" disabled={!ready}>
            {busy ? (signup ? 'Creating account…' : 'Signing in…') : signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          {signup ? 'Already have an account?' : 'New to Companion?'}{' '}
          <button type="button" className="link-btn" onClick={() => switchMode(signup ? 'signin' : 'signup')}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </div>
  )
}

// API messages are lowercase fragments ("incorrect email or password").
export function sentence(msg: string): string {
  const m = msg.trim()
  if (!m) return 'Something went wrong. Try again.'
  return m[0].toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.')
}
