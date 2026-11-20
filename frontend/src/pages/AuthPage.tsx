import { FormEvent, ReactNode, useEffect, useId, useState } from 'react'
import { USING_MOCK_API, api } from '../api/client'
import { useAuth } from '../api/auth'
import { formatRoute } from '../api/route'
import { MOCK_CODE } from '../api/mock'
import type { AuthOptions } from '../api/types'
import { Field } from '../components/Form'
import Icon from '../components/Icon'

export type AuthMode = 'signin' | 'signup' | 'reset'

const MIN_PASSWORD = 12
const CODE_LENGTH = 6
// The backend sends at most one code a minute per address, and each works
// for 15 minutes.
const RESEND_AFTER_S = 60
const CODE_MINUTES = 15

// Sign in, create an account, or reset a forgotten password. Shown at
// #/signin and #/signup, and in place of any page that needs an account, in
// which case that page opens once you're in (onDone does nothing then: the
// page renders by itself). Sign-up and reset each take two steps: the form,
// then the six-digit code the backend emails to the address. Sign-up and
// reset show only when the backend offers them (GET /api/auth/options).
export default function AuthPage({
  initialMode = 'signin',
  onMode,
  onDone,
  reason,
}: {
  initialMode?: AuthMode
  onMode?: (m: AuthMode) => void
  onDone: () => void
  reason?: string
}) {
  const id = useId()
  const { setUser } = useAuth()
  const [options, setOptions] = useState<AuthOptions | null>(null)
  const [mode, setMode] = useState<AuthMode>(initialMode)
  // 'code' once a code has been sent, to the address in sentTo.
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [productNews, setProductNews] = useState(true)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [sentAt, setSentAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api
      .authOptions()
      .then((o) => live && setOptions(o))
      .catch(() => live && setOptions({ signup: false, password_reset: false }))
    return () => {
      live = false
    }
  }, [])

  // Ticks the resend countdown while a code is out.
  useEffect(() => {
    if (step !== 'code') return
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [step])

  // A link to sign-up or reset that the backend doesn't offer lands on sign-in.
  const shown: AuthMode =
    options && ((mode === 'signup' && !options.signup) || (mode === 'reset' && !options.password_reset)) ? 'signin' : mode
  const signup = shown === 'signup'
  const newPassword = shown !== 'signin'
  const shortPassword = newPassword && password.length > 0 && password.length < MIN_PASSWORD
  const resendIn = Math.max(0, RESEND_AFTER_S - Math.floor((now - sentAt) / 1000))

  let ready: boolean
  if (step === 'code') ready = code.length === CODE_LENGTH && (shown !== 'reset' || (password !== '' && !shortPassword))
  else if (shown === 'signin') ready = email.trim() !== '' && password !== ''
  else if (shown === 'signup') ready = email.trim() !== '' && username.trim() !== '' && password !== '' && !shortPassword
  else ready = email.trim() !== ''
  ready &&= !busy

  function switchMode(m: AuthMode) {
    setMode(m)
    setStep('form')
    setCode('')
    setPassword('')
    setError(null)
    setNotice(null)
    onMode?.(m)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
    } catch (err) {
      setError(sentence(err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(false)
    }
  }

  // Asks for a code (again, when resending): sign-up sends the whole form,
  // so the account it will create is the one shown.
  async function sendCode() {
    const res =
      shown === 'signup'
        ? await api.signup({ email: email.trim(), username: username.trim(), password, product_news: productNews })
        : await api.requestPasswordReset({ email: email.trim() })
    setSentTo(res.email)
    setSentAt(Date.now())
    setNow(Date.now())
    setCode('')
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    void run(async () => {
      if (shown === 'signin') {
        setUser(await api.login({ email: email.trim(), password }))
        onDone()
      } else if (step === 'form') {
        await sendCode()
        if (shown === 'reset') setPassword('')
        setStep('code')
      } else if (shown === 'signup') {
        setUser(await api.verifySignup({ email: sentTo, code }))
        onDone()
      } else {
        setUser(await api.resetPassword({ email: sentTo, code, password }))
        onDone()
      }
    })
  }

  function resend() {
    void run(async () => {
      await sendCode()
      setNotice('We sent a new code. Only the newest one works.')
    })
  }

  const head: { title: string; help: ReactNode } =
    step === 'code'
      ? {
          title: 'Check your email',
          help:
            shown === 'signup' ? (
              <>
                We sent a {CODE_LENGTH}-digit code to <strong>{sentTo}</strong>. Enter it to create your account. It works for {CODE_MINUTES} minutes.
              </>
            ) : (
              <>
                If <strong>{sentTo}</strong> has an account, we sent it a {CODE_LENGTH}-digit code. It works for {CODE_MINUTES} minutes.
              </>
            ),
        }
      : shown === 'signup'
        ? { title: 'Create your account', help: 'Your trips are private to your account. We’ll email you a code to confirm your address.' }
        : shown === 'reset'
          ? { title: 'Reset your password', help: 'Enter the email you sign in with, and we’ll send you a code to set a new password.' }
          : { title: 'Sign in', help: reason ?? 'Welcome back. Sign in to open your trips.' }

  let submitLabel: string
  if (shown === 'signin') submitLabel = busy ? 'Signing in…' : 'Sign in'
  else if (step === 'form') submitLabel = busy ? 'Sending code…' : 'Send code'
  else if (shown === 'signup') submitLabel = busy ? 'Creating account…' : 'Create account'
  else submitLabel = busy ? 'Saving…' : 'Set password and sign in'

  const passwordField = (
    <PasswordField
      id={`${id}-password`}
      label={shown === 'reset' ? 'New password' : 'Password'}
      isNew={newPassword}
      value={password}
      onChange={setPassword}
      short={shortPassword}
    />
  )

  return (
    <div className="auth-page">
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        <div className="auth-head">
          <Icon name="mark" size={22} />
          <h1 id={`${id}-title`}>{head.title}</h1>
          <p className="help">{head.help}</p>
        </div>
        {/* Keyed, so each mode and step mounts fresh and its first field takes focus. */}
        <form key={`${shown}-${step}`} className="card-body" onSubmit={submit} noValidate>
          {step === 'form' && (
            <Field label="Email" htmlFor={`${id}-email`}>
              <input
                id={`${id}-email`}
                className="input"
                type="email"
                autoComplete={signup ? 'email' : 'username'}
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </Field>
          )}
          {step === 'form' && signup && (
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
          {step === 'form' && shown !== 'reset' && passwordField}
          {step === 'form' && signup && (
            // Ticked to start, but always shown, so each account sees the
            // choice before it's made.
            <label className="check">
              <input type="checkbox" checked={productNews} onChange={(e) => setProductNews(e.target.checked)} />
              <span>
                Email me about new features
                <span className="check-help">Now and then, when something new ships.</span>
              </span>
            </label>
          )}
          {step === 'form' && shown === 'signin' && options?.password_reset && (
            <p className="auth-aside">
              <button type="button" className="link-btn" onClick={() => switchMode('reset')}>
                Forgot your password?
              </button>
            </p>
          )}
          {step === 'code' && (
            <>
              <Field label="Code" htmlFor={`${id}-code`}>
                <input
                  id={`${id}-code`}
                  className="input code-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  spellCheck={false}
                  maxLength={CODE_LENGTH + 2}
                  value={code}
                  // Digits only, so a pasted "123 456" or "123-456" still fits.
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
                  autoFocus
                />
              </Field>
              {shown === 'reset' && passwordField}
              {USING_MOCK_API && <p className="help auth-aside">Mock mode sends no email. The code is {MOCK_CODE}.</p>}
            </>
          )}
          {notice && (
            <p className="callout callout-ok" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="callout callout-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-accent btn-block" disabled={!ready}>
            {submitLabel}
          </button>
          {shown !== 'reset' && step !== 'code' && (
            <p className="auth-terms">
              By {shown === 'signup' ? 'creating an account' : 'signing in'}, you agree to the{' '}
              <a href={formatRoute({ view: 'terms' })}>Terms of Service</a>, including that backcountry travel is at your own risk, and
              the <a href={formatRoute({ view: 'privacy' })}>Privacy Policy</a>.
            </p>
          )}
          {step === 'code' && (
            // A new sending domain's first emails can be slow or land in
            // spam, so the hint comes before the resend, which unlocks once
            // the backend will send another (one a minute).
            <div className="auth-code-actions">
              <p>
                Didn’t get it? Check your spam folder, or{' '}
                {resendIn > 0 ? (
                  `request a new code in ${resendIn}s.`
                ) : (
                  <>
                    <button type="button" className="link-btn" onClick={resend} disabled={busy}>
                      send a new code
                    </button>
                    .
                  </>
                )}
              </p>
              <p>
                Wrong email?{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setStep('form')
                    setCode('')
                    setError(null)
                    setNotice(null)
                  }}
                >
                  Change it
                </button>
              </p>
            </div>
          )}
        </form>
        <p className="auth-switch">
          {shown === 'signin' && options?.signup ? (
            <>
              New to ColdSmoke Labs?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
                Create an account
              </button>
            </>
          ) : shown === 'signin' ? (
            <>
              ColdSmoke Labs is currently in development. Reach out at{' '}
              <a href="mailto:info@coldmountainsoftware.com">info@coldmountainsoftware.com</a> for early access.
            </>
          ) : (
            <>
              {shown === 'signup' ? 'Already have an account?' : 'Remembered it?'}{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </section>
    </div>
  )
}

function PasswordField({
  id,
  label,
  isNew,
  value,
  onChange,
  short,
}: {
  id: string
  label: string
  isNew: boolean
  value: string
  onChange: (v: string) => void
  short: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <Field label={label} help={isNew ? `— at least ${MIN_PASSWORD} characters` : undefined} htmlFor={id}>
      <div className="password-row">
        <input
          id={id}
          className="input"
          type={show ? 'text' : 'password'}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          minLength={isNew ? MIN_PASSWORD : undefined}
          maxLength={256}
          aria-invalid={short}
          aria-describedby={short ? `${id}-short` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="btn btn-quiet" aria-pressed={show} onClick={() => setShow((v) => !v)}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
      {short && (
        <p className="field-note" id={`${id}-short`}>
          {MIN_PASSWORD - value.length} more character{MIN_PASSWORD - value.length === 1 ? '' : 's'}. A few unrelated words make a strong one.
        </p>
      )}
    </Field>
  )
}

// API messages are lowercase fragments ("incorrect email or password").
export function sentence(msg: string): string {
  const m = msg.trim()
  if (!m) return 'Something went wrong. Try again.'
  return m[0].toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.')
}
