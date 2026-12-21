import { useState } from 'react'
import { cleanToken } from '../lib/baserow'

type Props = {
  onConnect: (token: string) => void
  onDemo: () => void
  error?: string
}

export function ConnectScreen({ onConnect, onDemo, error }: Props) {
  const [token, setToken] = useState('')

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">Stu 25</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">CRM + Daily Calendar</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          Connect this browser to Baserow. The token stays in localStorage on this device and is never committed to git.
        </p>

        <form
          className="mt-6 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (cleanToken(token)) onConnect(cleanToken(token))
          }}
        >
          <label className="block text-sm font-medium text-zinc-300">
            Baserow database token
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Paste token"
              className="mt-2 min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white outline-none ring-emerald-400/40 placeholder:text-zinc-600 focus:ring-2"
            />
          </label>
          <button
            type="submit"
            className="min-h-12 w-full rounded-xl bg-emerald-500 text-sm font-semibold text-zinc-950"
          >
            Connect Baserow
          </button>
        </form>

        {error ? <p className="mt-3 text-sm text-amber-300">{error}</p> : null}

        <button
          type="button"
          onClick={onDemo}
          className="mt-3 min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 text-sm font-semibold text-zinc-100"
        >
          Demo Mode (Sample Data)
        </button>

        <div className="mt-6 space-y-2 text-xs leading-5 text-zinc-500">
          <p>One-time setup link: add <code className="text-zinc-300">#token=YOUR_TOKEN</code> to the page URL. The app saves it, then immediately clears the hash.</p>
          <p>Demo Mode uses clearly labeled fictional rows so the layout can be previewed without a token.</p>
        </div>
      </div>
    </main>
  )
}
