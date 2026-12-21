import type { TabId } from '../types'

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'callbacks', label: 'Callbacks' },
  { id: 'recordings', label: 'Calls' },
  { id: 'signwell', label: 'SignWell' },
  { id: 'leads', label: 'Leads' },
]

type Props = {
  active: TabId
  onChange: (tab: TabId) => void
  /** Real (non-Test) row counts per tab. */
  counts?: Partial<Record<TabId, number>>
}

function CountBadge({ count, active }: { count: number | undefined; active: boolean }) {
  if (count == null) return null
  return (
    <span
      className={
        'ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ' +
        (active ? 'bg-zinc-950/15 text-inherit' : 'bg-zinc-800 text-zinc-300')
      }
    >
      {count}
    </span>
  )
}

export function TabBar({ active, onChange, counts }: Props) {
  return (
    <>
      <nav className="mx-auto hidden w-full max-w-6xl gap-2 overflow-x-auto px-4 py-3 md:flex">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ${
              active === tab.id ? 'bg-white text-zinc-950' : 'bg-zinc-900 text-zinc-300'
            }`}
          >
            {tab.label}
            <CountBadge count={counts?.[tab.id]} active={active === tab.id} />
          </button>
        ))}
      </nav>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-4 gap-1 px-2 py-2">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              className={`min-h-12 rounded-xl px-1 text-[11px] font-semibold ${
                active === tab.id ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-900 text-zinc-300'
              }`}
            >
              {tab.label}
            <CountBadge count={counts?.[tab.id]} active={active === tab.id} />
            </button>
          ))}
        </div>
      </nav>
    </>
  )
}
