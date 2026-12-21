import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  EMAIL_STATE_EVENT,
  buildContactEmailIndex,
  counterpartyEmails,
  createOutboxRow,
  displaySender,
  effectiveNetwork,
  fetchEmails,
  formatEmailTime,
  formatFullTime,
  isReadEmail,
  messageCount,
  outboxInfo,
  parseThread,
  patchEmailRow,
  previewText,
  readEmailState,
  replySubject,
  saveEmailContact,
  writeEmailState,
  type EmailItem,
  type EmailLocalState,
  type EmailNetwork,
  type ThreadMessage,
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
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

type Decorated = { item: EmailItem; network: EmailNetwork; matched: string; read: boolean }

function splitAddresses(s: string): string[] {
  return s
    .split(/[,;]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function addressEmail(s: string): string {
  const m = /<([^>]+)>/.exec(s)
  const e = (m ? m[1] : s).trim().toLowerCase()
  return e.includes('@') ? e : ''
}

function outboxLabel(status: string): string {
  const s = status.toLowerCase()
  if (s === 'outbox_sent' || s === 'sent') return 'Sent'
  if (s === 'outbox_failed' || s === 'failed') return 'Send failed'
  return 'Queued to send'
}

/** Turn bare URLs into links, keeping line breaks (rendered with whitespace-pre-wrap). */
function BodyText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g)
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-zinc-100 [overflow-wrap:anywhere]">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="text-emerald-300 underline">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </div>
  )
}

function MessageBlock({ msg, index, total }: { msg: ThreadMessage; index: number; total: number }) {
  const mine = msg.direction === 'outbound'
  return (
    <article
      className={
        'rounded-2xl border p-3 ' + (mine ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-zinc-700 bg-zinc-900')
      }
    >
      <div className="mb-2 border-b border-zinc-800 pb-2 text-xs text-zinc-400">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 break-words font-semibold text-zinc-100 [overflow-wrap:anywhere]">
            {mine ? <span className="text-emerald-300">You · </span> : null}
            {msg.from || (mine ? 'Warren Thompson <warren@stu25.com>' : 'Unknown sender')}
          </p>
          {total > 1 ? (
            <span className="shrink-0 text-[11px] text-zinc-500">
              {index + 1}/{total}
            </span>
          ) : null}
        </div>
        {msg.to ? <p className="break-words [overflow-wrap:anywhere]">To: {msg.to}</p> : null}
        {msg.cc ? <p className="break-words [overflow-wrap:anywhere]">Cc: {msg.cc}</p> : null}
        {msg.date ? <p>{formatFullTime(msg.date)}</p> : null}
        {msg.attachments ? <p className="mt-1 break-words text-zinc-300">📎 {msg.attachments}</p> : null}
      </div>
      <BodyText text={msg.body || '(This message has no text.)'} />
    </article>
  )
}

function SentBubble({ row }: { row: EmailItem }) {
  return (
    <article className="ml-6 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3">
      <div className="mb-2 flex items-start justify-between gap-2 text-xs text-zinc-400">
        <p className="min-w-0 break-words font-semibold text-emerald-200 [overflow-wrap:anywhere]">
          You → {row.toEmail}
        </p>
        <span className="shrink-0 rounded-full border border-emerald-400/50 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
          {outboxLabel(row.status)}
        </span>
      </div>
      <p className="mb-1 text-[11px] text-zinc-500">{formatFullTime(row.receivedAt)}</p>
      <BodyText text={row.snippet} />
    </article>
  )
}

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
  const [openId, setOpenId] = useState<number | null>(null)
  const [composeOpen, setComposeOpen] = useState(false)

  const load = useCallback(
    async (silent = false) => {
      if (demo || !token) {
        setLoading(false)
        setItems([])
        return
      }
      if (!silent) setLoading(true)
      setError('')
      try {
        const res = await fetchEmails(token)
        setTableId(res.tableId)
        setMissing(!res.tableId)
        setItems(res.items)
      } catch (e) {
        if (!silent) setError(e instanceof Error ? e.message : 'Could not load emails.')
      } finally {
        setLoading(false)
      }
    },
    [token, demo],
  )

  useEffect(() => {
    void load()
  }, [load])

  // Keep the Email tab in step with the CRM's silent 30s background refresh.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.hidden) return
      const el = document.activeElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      void load(true)
    }, 30000)
    return () => window.clearInterval(t)
  }, [load])

  // Refresh right away when App asks (returning to the app, fast outbox poll).
  useEffect(() => {
    const onSilent = () => {
      if (document.hidden) return
      void load(true)
    }
    window.addEventListener('stu25-silent-refresh', onSilent)
    return () => window.removeEventListener('stu25-silent-refresh', onSilent)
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

  // Rows written by Reply / Compose in the CRM are kept out of the inbox list.
  const outboxRows = useMemo(() => items.filter((i) => outboxInfo(i.threadId) !== null), [items])
  const inboxRows = useMemo(() => items.filter((i) => outboxInfo(i.threadId) === null), [items])

  const repliesByThread = useMemo(() => {
    const map = new Map<string, EmailItem[]>()
    for (const r of outboxRows) {
      const info = outboxInfo(r.threadId)
      if (!info || !info.parentThreadId) continue
      const arr = map.get(info.parentThreadId) ?? []
      arr.push(r)
      map.set(info.parentThreadId, arr)
    }
    for (const arr of map.values()) arr.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
    return map
  }, [outboxRows])

  const newComposed = useMemo(
    () => outboxRows.filter((r) => outboxInfo(r.threadId)?.isNew).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [outboxRows],
  )

  const decorated = useMemo<Decorated[]>(
    () =>
      inboxRows.map((item) => {
        const net = effectiveNetwork(item, state, index)
        return { item, network: net.network, matched: net.matched, read: isReadEmail(item, state) }
      }),
    [inboxRows, state, index],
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

  function openThread(d: Decorated) {
    setOpenId(d.item.id)
    if (!d.read) void setStatus(d.item, 'read')
  }

  const open = openId != null ? decorated.find((d) => d.item.id === openId) ?? null : null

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
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-white">Email</h2>
          <p className="text-xs text-zinc-400">
            warren@stu25.com · {unreadTotal} unread · In-Network = clients, leads &amp; contacts
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            disabled={demo || !tableId}
            className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-3 text-sm font-bold text-zinc-950 disabled:opacity-50"
          >
            + Compose
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            Refresh
          </button>
        </div>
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
      {demo ? <p className="py-10 text-center text-sm text-zinc-400">Email is not shown in Demo Mode.</p> : null}
      {!loading && missing ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          The private Emails table has not been set up in Baserow yet.
        </p>
      ) : null}

      {newComposed.length ? (
        <details className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-zinc-300">
            New emails from the CRM ({newComposed.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {newComposed.map((r) => (
              <li key={r.id}>
                <p className="break-words text-xs text-zinc-400 [overflow-wrap:anywhere]">
                  To: {r.toEmail} · {r.subject}
                </p>
                <div className="mt-1">
                  <SentBubble row={r} />
                </div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {!loading && !missing && !demo && list.length === 0 ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          {showRead ? 'No read emails here yet.' : lane === 'in' ? 'No unread In-Network emails. 🎉' : 'All caught up. 🎉'}
        </p>
      ) : null}

      <ul className="space-y-3">
        {list.slice(0, visibleCount).map((d) => {
          const { item, network, matched, read } = d
          const sender = displaySender(item)
          const preview = previewText(item)
          const count = messageCount(item)
          const queued = repliesByThread.get(item.threadId)?.length ?? 0
          return (
            <li
              key={item.id}
              className={
                'rounded-2xl border p-3 ' + (read ? 'border-zinc-800 bg-zinc-900/40 opacity-80' : 'border-zinc-700 bg-zinc-900')
              }
            >
              <button
                type="button"
                onClick={() => openThread(d)}
                className="block w-full text-left"
                aria-label={'Open email: ' + item.subject}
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
                {preview ? <p className="mt-1 line-clamp-2 break-words text-xs text-zinc-400">{preview}</p> : null}
              </button>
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
                {count > 1 ? (
                  <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">
                    {count} messages
                  </span>
                ) : null}
                {queued ? (
                  <span className="inline-flex rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    {queued} CRM {queued === 1 ? 'reply' : 'replies'}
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
                <button
                  type="button"
                  onClick={() => openThread(d)}
                  className="ml-auto inline-flex min-h-10 items-center rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300"
                >
                  Open &amp; Reply
                </button>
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

      {open ? (
        <EmailReader
          key={open.item.id}
          d={open}
          replies={repliesByThread.get(open.item.threadId) ?? []}
          canWrite={!!tableId && !demo}
          onClose={() => setOpenId(null)}
          onSetStatus={(s) => void setStatus(open.item, s)}
          onMove={() => void moveToInNetwork(open.item)}
          onSend={async (to, subject, body, lastMessageId) => {
            if (!tableId) throw new Error('Emails table not found.')
            const row = await createOutboxRow(token, tableId, {
              threadId: 'reply:' + open.item.threadId + ':' + (lastMessageId || open.item.threadId),
              toEmail: to,
              subject,
              body,
              network: open.network,
              matchedEntity: open.matched || open.item.matchedEntity,
            })
            setItems((prev) => [...prev.filter((p) => p.id !== row.id), row])
          }}
        />
      ) : null}

      {composeOpen ? (
        <ComposeSheet
          canWrite={!!tableId && !demo}
          onClose={() => setComposeOpen(false)}
          onSend={async (to, subject, body) => {
            if (!tableId) throw new Error('Emails table not found.')
            const probe: EmailItem = {
              id: -1,
              threadId: 'compose',
              subject,
              fromName: '',
              fromEmail: 'warren@stu25.com',
              toEmail: to,
              snippet: '',
              receivedAt: '',
              direction: 'outbound',
              network: 'Out-of-Network',
              matchedEntity: '',
              status: 'read',
              gmailUrl: '',
            }
            const net = effectiveNetwork(probe, state, index)
            const row = await createOutboxRow(token, tableId, {
              threadId: 'outbox-' + Date.now() + '-new',
              toEmail: to,
              subject,
              body,
              network: net.network,
              matchedEntity: net.matched,
            })
            setItems((prev) => [...prev.filter((p) => p.id !== row.id), row])
          }}
        />
      ) : null}
    </section>
  )
}

function useLockScroll(active: boolean) {
  useEffect(() => {
    if (!active) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [active])
}

function EmailReader({
  d,
  replies,
  canWrite,
  onClose,
  onSetStatus,
  onMove,
  onSend,
}: {
  d: Decorated
  replies: EmailItem[]
  canWrite: boolean
  onClose: () => void
  onSetStatus: (s: 'read' | 'unread') => void
  onMove: () => void
  onSend: (to: string, subject: string, body: string, lastMessageId: string) => Promise<void>
}) {
  const { item, network, matched, read } = d
  useLockScroll(true)
  const messages = useMemo<ThreadMessage[]>(() => {
    const parsed = parseThread(item.snippet)
    if (parsed) return parsed
    return [
      {
        id: item.threadId,
        direction: item.direction,
        date: item.receivedAt,
        from: item.fromName ? item.fromName + ' <' + item.fromEmail + '>' : item.fromEmail,
        to: item.toEmail,
        cc: '',
        attachments: '',
        body: item.snippet,
      },
    ]
  }, [item])

  const last = messages[messages.length - 1]
  const defaultTo = useMemo(() => {
    // Reply to the other party: the sender of the last inbound message, else the recipient.
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.direction === 'inbound') {
        const e = addressEmail(m.from)
        if (e && !e.endsWith('@stu25.com')) return e
      }
    }
    const cp = counterpartyEmails(item)[0]
    if (cp) return cp
    const to = splitAddresses(last?.to || item.toEmail).map(addressEmail).find((e) => e && !e.endsWith('@stu25.com'))
    return to || ''
  }, [messages, item, last])

  const [replyTo, setReplyTo] = useState(defaultTo)
  const [reply, setReply] = useState('')
  const [phase, setPhase] = useState<'idle' | 'sending' | 'queued'>('idle')
  const [err, setErr] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function send() {
    const to = replyTo.trim()
    if (!EMAIL_RE.test(to)) {
      setErr('Enter a valid recipient email.')
      return
    }
    if (!reply.trim()) {
      setErr('Write your reply first.')
      return
    }
    setErr('')
    setPhase('sending')
    try {
      await onSend(to, replySubject(item.subject), reply.replace(/\r\n/g, '\n').trim(), last?.id || item.threadId)
      setPhase('queued')
      setReply('')
    } catch (e) {
      setPhase('idle')
      setErr(e instanceof Error ? e.message : 'Could not queue this reply.')
    }
  }

  const sender = displaySender(item)

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/70 sm:items-start sm:p-6" role="dialog" aria-modal="true">
      <div className="flex h-full w-full flex-col bg-zinc-950 sm:h-auto sm:max-h-[calc(100vh-3rem)] sm:max-w-3xl sm:rounded-2xl sm:border sm:border-zinc-700">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            ‹ Back
          </button>
          <span className="truncate text-xs text-zinc-400">warren@stu25.com</span>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
          <h3 className="break-words text-lg font-bold text-white [overflow-wrap:anywhere]">{item.subject}</h3>
          <div className="space-y-0.5 text-xs text-zinc-400">
            <p className="break-words [overflow-wrap:anywhere]">
              <span className="text-zinc-500">From: </span>
              {item.fromName ? item.fromName + ' ' : ''}
              &lt;{item.fromEmail || sender.email}&gt;
            </p>
            <p className="break-words [overflow-wrap:anywhere]">
              <span className="text-zinc-500">To: </span>
              {item.toEmail || '—'}
            </p>
            <p>
              <span className="text-zinc-500">Date: </span>
              {formatFullTime(item.receivedAt)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {network === 'In-Network' ? (
              <span className="inline-flex rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                {matched ? '★ ' + matched : 'In-Network'}
              </span>
            ) : (
              <span className="inline-flex rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                Out-of-Network
              </span>
            )}
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200">
              <input
                type="checkbox"
                checked={read}
                onChange={(e) => onSetStatus(e.target.checked ? 'read' : 'unread')}
                className="h-4 w-4 accent-emerald-500"
              />
              Read
            </label>
            {network === 'Out-of-Network' ? (
              <button
                type="button"
                onClick={onMove}
                className="min-h-10 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300"
              >
                + Move to In-Network
              </button>
            ) : null}
          </div>

          {messages.map((m, i) => (
            <MessageBlock key={(m.id || 'm') + i} msg={m} index={i} total={messages.length} />
          ))}

          {replies.map((r) => (
            <SentBubble key={r.id} row={r} />
          ))}

          <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-3">
            <p className="mb-2 text-sm font-bold text-white">Reply</p>
            <label className="mb-2 block text-xs text-zinc-400">
              To
              <input
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                inputMode="email"
                autoCapitalize="off"
                className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-[16px] text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-400/40"
              />
            </label>
            <p className="mb-2 break-words text-xs text-zinc-500 [overflow-wrap:anywhere]">Subject: {replySubject(item.subject)}</p>
            <textarea
              value={reply}
              onChange={(e) => {
                setReply(e.target.value)
                if (phase === 'queued') setPhase('idle')
              }}
              rows={6}
              placeholder="Write your reply…"
              aria-label="Reply message"
              className="w-full resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-[16px] leading-relaxed text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-400/40"
            />
            {err ? <p className="mt-2 text-xs text-rose-300">{err}</p> : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void send()}
                disabled={!canWrite || phase === 'sending'}
                className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-4 text-sm font-bold text-zinc-950 disabled:opacity-50"
              >
                {phase === 'sending' ? 'Sending via warren@stu25.com...' : 'Send Reply'}
              </button>
              {phase === 'queued' ? (
                <span className="text-sm font-semibold text-emerald-300">✓ Queued to send from warren@stu25.com</span>
              ) : null}
            </div>
            <p className="mt-2 text-[11px] text-zinc-500">
              Your Stu 25 signature (Warren Thompson / Head of Operations / Stu 25) is added when it sends.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

function ComposeSheet({
  canWrite,
  onClose,
  onSend,
}: {
  canWrite: boolean
  onClose: () => void
  onSend: (to: string, subject: string, body: string) => Promise<void>
}) {
  useLockScroll(true)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [phase, setPhase] = useState<'idle' | 'sending' | 'queued'>('idle')
  const [err, setErr] = useState('')

  async function send() {
    const rcpts = splitAddresses(to)
    if (!rcpts.length || !rcpts.every((r) => EMAIL_RE.test(addressEmail(r)))) {
      setErr('Enter a valid recipient email.')
      return
    }
    if (!body.trim()) {
      setErr('Write your message first.')
      return
    }
    setErr('')
    setPhase('sending')
    try {
      await onSend(rcpts.map(addressEmail).join(', '), subject.trim() || '(no subject)', body.replace(/\r\n/g, '\n').trim())
      setPhase('queued')
    } catch (e) {
      setPhase('idle')
      setErr(e instanceof Error ? e.message : 'Could not queue this email.')
    }
  }

  const input =
    'mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-[16px] text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-400/40'

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/70 sm:items-start sm:p-6" role="dialog" aria-modal="true">
      <div className="flex h-full w-full flex-col bg-zinc-950 sm:h-auto sm:max-h-[calc(100vh-3rem)] sm:max-w-2xl sm:rounded-2xl sm:border sm:border-zinc-700">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h3 className="text-base font-bold text-white">New email</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            Close
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
          <p className="text-xs text-zinc-400">From: Warren Thompson &lt;warren@stu25.com&gt;</p>
          <label className="block text-xs text-zinc-400">
            To
            <input type="text" value={to} onChange={(e) => setTo(e.target.value)} inputMode="email" autoCapitalize="off" placeholder="name@example.com" className={input} />
          </label>
          <label className="block text-xs text-zinc-400">
            Subject
            <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} className={input} />
          </label>
          <label className="block text-xs text-zinc-400">
            Message
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={10}
              placeholder="Write your message…"
              className="mt-1 w-full resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-[16px] leading-relaxed text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-400/40"
            />
          </label>
          {err ? <p className="text-xs text-rose-300">{err}</p> : null}
          {phase === 'queued' ? (
            <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-200">
              ✓ Queued to send from warren@stu25.com
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {phase !== 'queued' ? (
              <button
                type="button"
                onClick={() => void send()}
                disabled={!canWrite || phase === 'sending'}
                className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-4 text-sm font-bold text-zinc-950 disabled:opacity-50"
              >
                {phase === 'sending' ? 'Sending via warren@stu25.com...' : 'Send Email'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-semibold text-zinc-200"
              >
                Done
              </button>
            )}
          </div>
          <p className="text-[11px] text-zinc-500">
            Your Stu 25 signature (Warren Thompson / Head of Operations / Stu 25) is added when it sends.
          </p>
        </div>
      </div>
    </div>
  )
}
