import { useEffect, useRef } from 'react'
import type { TabId } from '../types'

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'callbacks', label: 'Callbacks' },
  { id: 'recordings', label: 'Calls' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'email', label: 'Email' },
  { id: 'texts', label: 'Texts' },
  { id: 'signwell', label: 'SignWell' },
  { id: 'customers', label: 'Customers' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'payments', label: 'Payments' },
  { id: 'leads', label: 'Leads' },
  { id: 'contacts', label: 'Contacts' },
]

type Props = {
  active: TabId
  onChange: (tab: TabId) => void
  /** Real (non-Test) row counts per tab. */
  counts?: Partial<Record<TabId, number>>
  /** SignWell agreements still waiting on a signature (follows the Hide Test Rows toggle). */
  signwellPending?: number
  /** Unread emails (Email tab badge). */
  emailUnread?: number
  /** Unread Google Voice texts (Texts tab badge). */
  textsUnread?: number
  /** Invoices needing attention (Sent/Overdue or customers Due Within 7 Days). */
  invoicesAttention?: number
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

const BILLS_TAB = { id: 'bills' as TabId, label: 'Bills & Budget', short: 'Bills' }

function PendingBadge({ count, active }: { count: number | undefined; active: boolean }) {
  if (!count) return null
  return (
    <span
      title={count + ' pending signature'}
      aria-label={count + ' pending signature'}
      className={
        'ml-1 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ' +
        (active ? 'bg-amber-500 text-zinc-950 ring-1 ring-zinc-950/30' : 'bg-amber-400 text-zinc-950')
      }
    >
      {count}
    </span>
  )
}

export function TabBar({ active, onChange, counts, signwellPending, emailUnread, textsUnread, invoicesAttention }: Props) {
  const billsActive = active === BILLS_TAB.id
  const mobileRef = useRef<HTMLDivElement | null>(null)

  // Keep the active tab visible in the horizontally scrollable mobile pill bar.
  useEffect(() => {
    const el = mobileRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    el?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [active])

  return (
    <>
      <nav className="mx-auto hidden w-full max-w-6xl flex-wrap gap-2 px-4 py-3 md:flex">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ' + (
              active === tab.id ? 'bg-white text-zinc-950' : 'bg-zinc-900 text-zinc-300'
            )}
          >
            {tab.label}
            <CountBadge count={counts?.[tab.id]} active={active === tab.id} />
            {tab.id === 'signwell' ? <PendingBadge count={signwellPending} active={active === tab.id} /> : null}
            {tab.id === 'email' ? <PendingBadge count={emailUnread} active={active === tab.id} /> : null}
            {tab.id === 'texts' ? <PendingBadge count={textsUnread} active={active === tab.id} /> : null}
            {tab.id === 'invoices' ? <PendingBadge count={invoicesAttention} active={active === tab.id} /> : null}
          </button>
        ))}
        {/* Bills & Budget sits right after Leads on desktop. */}
        <button
          type="button"
          onClick={() => onChange(BILLS_TAB.id)}
          className={'ml-auto min-h-11 shrink-0 rounded-xl border px-4 text-sm font-semibold ' + (
            billsActive
              ? 'border-amber-300 bg-amber-400 text-zinc-950'
              : 'border-amber-400/50 bg-amber-400/10 text-amber-200'
          )}
        >
          {BILLS_TAB.label}
        </button>
      </nav>

      {/* iPhone: one horizontally scrollable row of full-size pills, so no tab is squished or clipped. */}
      <nav
        aria-label="CRM sections"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <div
          ref={mobileRef}
          className="flex gap-2 overflow-x-auto px-3 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-active={active === tab.id ? 'true' : undefined}
              onClick={() => onChange(tab.id)}
              className={'inline-flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold ' + (
                active === tab.id ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-900 text-zinc-300'
              )}
            >
              {tab.label}
              <CountBadge count={counts?.[tab.id]} active={active === tab.id} />
              {tab.id === 'signwell' ? <PendingBadge count={signwellPending} active={active === tab.id} /> : null}
            {tab.id === 'email' ? <PendingBadge count={emailUnread} active={active === tab.id} /> : null}
            {tab.id === 'texts' ? <PendingBadge count={textsUnread} active={active === tab.id} /> : null}
            {tab.id === 'invoices' ? <PendingBadge count={invoicesAttention} active={active === tab.id} /> : null}
            </button>
          ))}
          {/* Bills sits at the end of the scrollable row, right after Leads (and Contacts once added). */}
          <button
            type="button"
            data-active={billsActive ? 'true' : undefined}
            onClick={() => onChange(BILLS_TAB.id)}
            className={'inline-flex min-h-12 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold ' + (
              billsActive
                ? 'border-amber-300 bg-amber-400 text-zinc-950'
                : 'border-amber-400/50 bg-amber-400/10 text-amber-200'
            )}
          >
            {BILLS_TAB.short}
          </button>
        </div>
      </nav>
    </>
  )
}
