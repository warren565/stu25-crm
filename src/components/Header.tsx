import { BASEROW_APP_URL } from '../types'

type Props = {
  demo: boolean
  lastSyncLabel: string
  loading: boolean
  hideTest: boolean
  autoRefresh: boolean
  onRefresh: () => void
  onToggleHideTest: () => void
  onToggleAutoRefresh: () => void
  onDisconnect: () => void
}

export function Header({
  demo,
  lastSyncLabel,
  loading,
  hideTest,
  autoRefresh,
  onRefresh,
  onToggleHideTest,
  onToggleAutoRefresh,
  onDisconnect,
}: Props) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">Stu 25</p>
            <h1 className="text-lg font-semibold text-white">CRM + Daily Calendar</h1>
            <p className="text-xs text-zinc-400">
              {demo ? 'Demo Mode · fictional sample data' : `Last sync ${lastSyncLabel}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onDisconnect}
            className="min-h-11 shrink-0 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-200"
          >
            {demo ? 'Exit Demo' : 'Disconnect / Clear Token'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || demo}
            className="min-h-11 rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950 disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
              autoRefresh
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-zinc-700 text-zinc-200'
            }`}
          >
            Auto-refresh (3m) {autoRefresh ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={onToggleHideTest}
            className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
              hideTest
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                : 'border-zinc-700 text-zinc-200'
            }`}
          >
            Hide Test Rows {hideTest ? 'On' : 'Off'}
          </button>
          <a
            href={BASEROW_APP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center rounded-xl border border-sky-400/40 bg-sky-500/10 px-3 text-sm font-semibold text-sky-200"
          >
            Open Baserow
          </a>
        </div>
      </div>
    </header>
  )
}
