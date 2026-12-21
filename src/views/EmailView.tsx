import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  EMAIL_STATE_EVENT,
  buildContactEmailIndex,
  counterpartyEmails,
  displaySender,
  effectiveNetwork,
  fetchEmails,
  formatEmailTime,
  isReadEmail,
  patchEmailRow,
  readEmailState,
  saveEmailContact,
  writeEmailState,
  type EmailItem,
  type EmailLocalState,
  type EmailNetwork,
} from '../lib/emails'
import { CONTACTS_EVENT } from '../lib/contacts'
import type { CrmData } from '../types'

type Props = {
  token: string
  data: CrmData
  demo?: boolean
  onUnreadChange?: (count: number) => void
}

type Lane = 'in' | 'out' | 'all'

const PAGE = 25

export function EmailView({ token, data, demo, onUnreadChange }: Props) {
  const [items, setItems] = useState<EmailItem[]>([])
  const [tableId, setTableId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState(false)
  const [lane, setLane] = useState<Lane>('in')
  const [query, setQuery] = useState('')
  const [showRead, setShowRead] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE)
  const [state, setState] = useState<EmailLocalState>(readEmailState)
  const [contactsVersion, setContactsVersion] = useState(0)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (demo || !token) {
      setLoading(false)
      setItems([])
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetchEmails(token)
      setTableId(res.tableId)
      setMissing(!res.tableId)
      setItems(res.items)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load emails.')
    } finally {
      setLoading(false)
    }
  }, [token, demo])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const refresh = () => {
      setState(readEmailState())
      setContactsVersion((v) => v + 1)
    }
    window.addEventListener(EMAIL_STATE_EVENT, refresh)
    window.addEventListener(CONTACTS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(EMAIL_STATE_EVENT, refresh)
      window.removeEventListener(CONTACTS_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const index = useMemo(() => buildContactEmailIndex(data), [data, contactsVersion])

  const decorated = useMemo(
    () =>
      items.map((item) => {
        const net = effectiveNetwork(item, state, index)
        return { item, network: net.network, matched: net.matched, read: isReadEmail(item, state) }
      }),
    [items, state, index],
  )

  const unreadTotal = useMemo(() => decorated.filter((d) => !d.read).length, [decorated])
  useEffect(() => {
    onUnreadChange?.(unreadTotal)
  }, [unreadTotal, onUnreadChange])

  const laneCounts = useMemo(() => {
    const active = decorated.filter((d) => !d.read)
    return {
      in: active.filter((d) => d.network === 'In-Network').length,
      out: active.filter((d) => d.network === 'Out-of-Network').length,
      all: active.length,
      readIn: decorated.filter((d) => d.read && d.network === 'In-Network').length,
      readOut: decorated.filter((d) => d.read && d.network === 'Out-of-Network').length,
      readAll: decorated.filter((d) => d.read).length,
    }
  }, [decorated])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return decorated.filter((d) => {
      if (lane === 'in' && d.network !== 'In-Network') return false
      if (lane === 'out' && d.network !== 'Out-of-Network') return false
      if (d.read !== showRead) return false
      if (!q) return true
      const hay = [d.item.subject, d.item.fromName, d.item.fromEmail, d.item.toEmail, d.item.snippet, d.matched]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [decorated, lane, query, showRead])

  useEffect(() => {
    setVisibleCount(PAGE)
  }, [lane, query, showRead])

  const readInLane = lane === 'in' ? laneCounts.readIn : lane === 'out' ? laneCounts.readOut : laneCounts.readAll

  function update(next: EmailLocalState) {
    setState(next)
    writeEmailState(next)
  }

  async function setStatus(item: EmailItem, status: 'read' | 'unread') {
    update({ ...state, status: { ...state.status, [item.threadId]: status } })
    if (!tableId || demo) return
    try {
      await patchEmailRow(token, tableId, item.id, { Status: status })
      setNotice('')
    } catch {
      setNotice('Saved on this device. Baserow could not be updated, so other devices may not see it yet.')
    }
  }

  async function moveToInNetwork(item: EmailItem) {
    const sender = displaySender(item)
    const email = counterpartyEmails(item)[0] ?? sender.email
    update({ ...state, network: { ...state.network, [item.threadId]: 'In-Network' as EmailNetwork } })
    if (email) saveEmailContact(email, sender.name, item.matchedEntity)
    setContactsVersion((v) => v + 1)
    if (!tableId || demo) return
    try {
      await patchEmailRow(token, tableId, item.id, {
        Network: 'In-Network',
        ...(item.matchedEntity ? {} : { Matched_Entity: sender.name }),
      })
      setNotice('')
    } catch {
      setNotice('Moved on this device and saved in Contacts. Baserow could not be updated yet.')
    }
  }

  const pill = (id: Lane, label: string, count: number) => (
    <button
      key={id}
      type="button"
      onClick={() => {
        setLane(id)
        setShowRead(false)
      }}
      aria-pressed={lane === id}
      className={
        'inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold ' +
        (lane === id ? 'border-emerald-400 bg-emerald-500 text-zinc-950' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
      }
    >
      {label} ({count})
    </button>
  )

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Email</h2>
          <p className="text-xs text-zinc-400">
            warren@stu25.com · {unreadTotal} unread · In-Network = clients, leads &amp; contacts
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-11 shrink-0 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
        >
          Refresh
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pill('in', 'In-Network', laneCounts.in)}
        {pill('out', 'Out-of-Network', laneCounts.out)}
        {pill('all', 'All', laneCounts.all)}
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search sender, subject, business…"
        aria-label="Search emails"
        className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm"
      />

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-zinc-400">
          {showRead ? 'Showing read emails' : 'Unread inbox'} · {list.length}
        </p>
        <button
          type="button"
          onClick={() => setShowRead((v) => !v)}
          className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200"
        >
          {showRead ? 'Hide read' : 'Show read (' + readInLane + ')'}
        </button>
      </div>

      {notice ? (
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">{notice}</div>
      ) : null}
      {error ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">{error}</div>
      ) : null}
      {loading ? <p className="py-10 text-center text-sm text-zinc-400">Loading emails from Baserow…</p> : null}
      {demo ? (
        <p className="py-10 text-center text-sm text-zinc-400">Email is not shown in Demo Mode.</p>
      ) : null}
      {!loading && missing ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          The private Emails table has not been set up in Baserow yet.
        </p>
      ) : null}

      {!loading && !missing && !demo && list.length === 0 ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          {showRead
            ? 'No read emails here yet.'
            : lane === 'in'
              ? 'No unread In-Network emails. 🎉'
              : 'All caught up. 🎉'}
        </p>
      ) : null}

      <ul className="space-y-3">
        {list.slice(0, visibleCount).map(({ item, network, matched, read }) => {
          const sender = displaySender(item)
          return (
            <li
              key={item.id}
              className={
                'rounded-2xl border p-3 ' +
                (read ? 'border-zinc-800 bg-zinc-900/40 opacity-80' : 'border-zinc-700 bg-zinc-900')
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={'truncate text-sm ' + (read ? 'font-medium text-zinc-300' : 'font-bold text-white')}>
                    {item.direction === 'outbound' ? <span className="text-zinc-500">To: </span> : null}
                    {sender.name}
                  </p>
                  <p className="truncate text-xs text-zinc-400">{sender.email}</p>
                </div>
                <span className="shrink-0 text-[11px] text-zinc-400">{formatEmailTime(item.receivedAt)}</span>
              </div>
              <p className={'mt-2 break-words text-sm ' + (read ? 'text-zinc-300' : 'font-semibold text-zinc-100')}>
                {item.subject}
              </p>
              {item.snippet ? <p className="mt-1 line-clamp-2 break-words text-xs text-zinc-400">{item.snippet}</p> : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {network === 'In-Network' ? (
                  <span className="inline-flex rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                    {matched ? '★ ' + matched : 'In-Network'}
                  </span>
                ) : (
                  <span className="inline-flex rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                    Out-of-Network
                  </span>
                )}
                {item.direction === 'outbound' ? (
                  <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">
                    Sent
                  </span>
                ) : null}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200">
                  <input
                    type="checkbox"
                    checked={read}
                    onChange={(e) => void setStatus(item, e.target.checked ? 'read' : 'unread')}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  Read
                </label>
                {read ? (
                  <button
                    type="button"
                    onClick={() => void setStatus(item, 'unread')}
                    className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200"
                  >
                    Mark unread
                  </button>
                ) : null}
                {network === 'Out-of-Network' ? (
                  <button
                    type="button"
                    onClick={() => void moveToInNetwork(item)}
                    className="min-h-10 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300"
                  >
                    + Move to In-Network
                  </button>
                ) : null}
                <a
                  href={item.gmailUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-auto inline-flex min-h-10 items-center rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200"
                >
                  Open in Gmail
                </a>
              </div>
            </li>
          )
        })}
      </ul>

      {list.length > visibleCount ? (
        <button
          type="button"
          onClick={() => setVisibleCount((v) => v + PAGE)}
          className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-900 text-sm font-semibold text-zinc-200"
        >
          Load more ({list.length - visibleCount} left)
        </button>
      ) : null}
    </section>
  )
}
