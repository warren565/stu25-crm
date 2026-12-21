import { useState } from 'react'
import { cleanToken, signInWithBaserow } from '../lib/baserow'
import { BrandMark } from './BrandMark'

type Props = {
  onConnect: (token: string) => void
  onDemo: () => void
  error?: string
}

export function ConnectScreen({ onConnect, onDemo, error }: Props) {
  const [email, setEmail] = useState('warren@stu25.com')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [loginError, setLoginError] = useState('')

  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [token, setToken] = useState('')

  async function handleEmailSignIn(event: React.FormEvent) {
    event.preventDefault()
    if (submitting) return
    setLoginError('')
    setSubmitting(true)
    try {
      const dbToken = await signInWithBaserow(email, password)
      // Immediately discard password from component state on success.
      setPassword('')
      onConnect(dbToken)
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in to Baserow.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleTokenConnect(event: React.FormEvent) {
    event.preventDefault()
    const cleaned = cleanToken(token)
    if (!cleaned) {
      setLoginError('Paste a valid Baserow API token.')
      return
    }
    setLoginError('')
    setToken('')
    onConnect(cleaned)
  }

  const displayError = loginError || error

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10 shrink-0" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">Stu 25</p>
            <h1 className="text-2xl font-semibold tracking-tight text-white">CRM + Daily Calendar</h1>
          </div>
        </div>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          Sign in with your Baserow account to connect this device automatically. Your password is never stored.
        </p>

        <form className="mt-6 space-y-3" onSubmit={(e) => void handleEmailSignIn(e)}>
          <label className="block text-sm font-medium text-zinc-300">
            Email
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="warren@stu25.com"
              className="mt-1.5 min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none ring-emerald-400/40 placeholder:text-zinc-600 focus:ring-2 sm:text-sm"
            />
          </label>

          <label className="block text-sm font-medium text-zinc-300">
            Password
            <div className="relative mt-1.5">
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Baserow password"
                className="min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 pl-3 pr-12 text-base text-white outline-none ring-emerald-400/40 placeholder:text-zinc-600 focus:ring-2 sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-1 flex min-w-10 items-center justify-center rounded-lg px-2 text-zinc-400 hover:text-zinc-200"
              >
                {showPassword ? (
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-6.94" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-3.17 4.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M1 1l22 22" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-12 w-full rounded-xl bg-emerald-500 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {displayError ? (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-sm text-amber-200"
          >
            {displayError}
          </div>
        ) : null}

        <button
          type="button"
          onClick={onDemo}
          className="mt-3 min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 text-sm font-semibold text-zinc-100 hover:border-zinc-600"
        >
          Demo Mode (Sample Data)
        </button>

        <div className="mt-5 border-t border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-zinc-400 hover:text-zinc-200"
          >
            <span>Advanced: Use API token</span>
            <span className="text-zinc-500">{advancedOpen ? 'Hide' : 'Show'}</span>
          </button>

          {advancedOpen ? (
            <div className="mt-3 space-y-3">
              <form className="space-y-2.5" onSubmit={handleTokenConnect}>
                <label className="block text-xs font-medium text-zinc-400">
                  Baserow database token
                  <input
                    type="password"
                    autoComplete="off"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder="Paste API token"
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none ring-emerald-400/40 placeholder:text-zinc-600 focus:ring-2 sm:text-sm"
                  />
                </label>
                <button
                  type="submit"
                  className="min-h-11 w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-sm font-semibold text-emerald-200"
                >
                  Connect with API Token
                </button>
              </form>
              <p className="text-xs leading-5 text-zinc-500">
                One-time setup link: add <code className="text-zinc-300">#token=YOUR_TOKEN</code> to the page URL. The app saves it to localStorage, then immediately clears the hash.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </main>
  )
}
