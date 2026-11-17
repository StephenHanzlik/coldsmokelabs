import { FormEvent, useId, useState } from 'react'
import { api } from '../api/client'
import { useAuth } from '../api/auth'
import { Field } from '../components/Form'
import Icon from '../components/Icon'

// Sign in. Shown at #/signin, and in place of any page that needs an
// account, in which case that page opens once you're in (onDone does nothing
// then: the page renders by itself). There's no sign-up: accounts come from
// the seed (backend/db/seed/test_data.sql).
export default function AuthPage({ onDone, reason }: { onDone: () => void; reason?: string }) {
  const id = useId()
  const { setUser } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = email.trim() !== '' && password !== '' && !busy

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      setUser(await api.login({ email: email.trim(), password }))
      onDone()
    } catch (err) {
      setError(sentence(err instanceof Error ? err.message : String(err)))
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        <div className="auth-head">
          <Icon name="mark" size={22} />
          <h1 id={`${id}-title`}>Sign in</h1>
          <p className="help">{reason ?? 'Welcome back. Sign in to open your trips.'}</p>
        </div>
        <form className="card-body" onSubmit={submit} noValidate>
          <Field label="Email" htmlFor={`${id}-email`}>
            <input
              id={`${id}-email`}
              className="input"
              type="email"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Password" htmlFor={`${id}-password`}>
            <div className="password-row">
              <input
                id={`${id}-password`}
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={256}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" className="btn btn-quiet" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </Field>
          {error && (
            <p className="callout callout-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-accent btn-block" disabled={!ready}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">
          ColdSmoke Labs is currently in development. Reach out at{' '}
          <a href="mailto:info@coldmountainsoftware.com">info@coldmountainsoftware.com</a>{' '}
          for early access.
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
