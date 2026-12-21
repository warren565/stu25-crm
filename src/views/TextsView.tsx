import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  TEXT_STATE_EVENT,
  countUnreadTexts,
  fetchTexts,
  formatBubbleTime,
  formatPhone,
  formatTextTime,
  groupThreads,
  isUnreadText,
  patchTextStatus,
  readTextState,
  threadTitle,
  writeTextState,
  type TextItem,
  type TextLocalState,
  type TextThread,
} from '../lib/texts'

type Props = {
  token: string
  demo?: boolean
}

function BubbleText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g)
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed [overflow-wrap:anywhere]">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="underline">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </div>
  )
}

function Bubble({ msg, unread }: { msg: TextItem; unread: boolean }) {
  const mine = msg.direction === 'outbound'
  return (
    <div className={'flex ' + (mine ? 'justify-end' : 'justify-start')}>
      <div className={'flex max-w-[85%] flex-col ' + (mine ? 'items-end' : 'items-start')}>
        <div
          className={
            'rounded-2xl px-3.5 py-2 ' +
            (mine
              ? 'rounded-br-md bg-emerald-500 text-zinc-950'
              : 'rounded-bl-md border bg-zinc-800 text-zinc-100 ' + (unread ? 'border-sky-400/70' : 'border-zinc-700'))
          }
        >
          <BubbleText text={msg.body || (mine ? '(empty text)' : '(no text)')} />
        </div>
        <p className="mt-1 px-1 text-[11px] text-zinc-500">
          {mine ? 'You · ' : ''}
          {formatBubbleTime(msg.sentAt)}
          {mine && msg.source && msg.source !== 'google_voice' ? ' · ' + msg.source : ''}
          {unread ? ' · Unread' : ''}
        </p>
      </div>
    </div>
  )
}

export function TextsView({ token, demo }: Props) {
  const [items, setItems] = useState<TextItem[]>([])
  const [tableId, setTableId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState(false)
  const [query, setQuery] = useState('')
  const [threadQuery, setThreadQuery] = useState('')
  const [state, setState] = useState<TextLocalState>(readTextState)
  const [openPhone, setOpenPhone] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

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
        const res = await fetchTexts(token)
        setTableId(res.tableId)
        setMissing(!res.tableId)
        setItems(res.items)
      } catch (e) {
        if (!silent) setError(e instanceof Error ? e.message : 'Could not load texts.')
      } finally {
        setLoading(false)
      }
    },
    [token, demo],
  )

  useEffect(() => {
    void load()
  }, [load])

  // Keep the Texts tab in step with the CRM's silent 30s background refresh.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.hidden) return
      const el = document.activeElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      void load(true)
    }, 30000)
    return () => window.clearInterval(t)
  }, [load])

  useEffect(() => {
    const refresh = () => setState(readTextState())
    window.addEventListener(TEXT_STATE_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(TEXT_STATE_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const threads = useMemo(() => groupThreads(items, state), [items, state])
  const unreadTotal = useMemo(() => countUnreadTexts(items, state), [items, state])
  const unreadThreads = useMemo(() => threads.filter((t) => t.unread > 0).length, [threads])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return threads
    const qd = q.replace(/\D/g, '')
    return threads.filter((t) => {
      const hay = [t.contactName, t.businessName, formatPhone(t.phone), ...t.messages.map((m) => m.body)].join(' ').toLowerCase()
      if (hay.includes(q)) return true
      return qd.length >= 3 && t.phone.replace(/\D/g, '').includes(qd)
    })
  }, [threads, query])

  const open = openPhone ? threads.find((t) => t.phone === openPhone) ?? null : null

  const openMessages = useMemo(() => {
    if (!open) return []
    const q = threadQuery.trim().toLowerCase()
    return q ? open.messages.filter((m) => m.body.toLowerCase().includes(q)) : open.messages
  }, [open, threadQuery])

  async function setThreadStatus(thread: TextThread, status: 'Read' | 'Unread') {
    const targets = thread.messages.filter((m) => m.direction === 'inbound' && (status === 'Unread' || isUnreadText(m, state)))
    if (targets.length === 0) return
    const next: TextLocalState = { status: { ...state.status } }
    for (const m of targets) next.status[m.messageId] = status.toLowerCase()
    setState(next)
    writeTextState(next)
    if (!tableId || demo) return
    try {
      await patchTextStatus(token, tableId, targets.map((m) => m.id), status)
      setNotice('')
    } catch {
      setNotice('Saved on this device. Baserow could not be updated, so other devices may not see it yet.')
    }
  }

  function openThread(thread: TextThread) {
    setOpenPhone(thread.phone)
    setThreadQuery('')
    setNotice('')
    window.scrollTo({ top: 0 })
  }

  const searchClass =
    'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm'

  if (open) {
    const title = threadTitle(open)
    return (
      <section className="space-y-3">
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => setOpenPhone(null)}
            className="min-h-11 shrink-0 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            ← Texts
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold text-white">{title}</h2>
            <p className="truncate text-xs text-zinc-400">
              {[open.businessName && open.contactName ? open.contactName : '', formatPhone(open.phone)].filter(Boolean).join(' · ')}
              {' · '}
              {open.messages.length} {open.messages.length === 1 ? 'message' : 'messages'}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            {open.unread > 0 ? (
              <button
                type="button"
                onClick={() => void setThreadStatus(open, 'Read')}
                className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-3 text-sm font-bold text-zinc-950"
              >
                Mark Read
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void setThreadStatus(open, 'Unread')}
                disabled={!open.messages.some((m) => m.direction === 'inbound')}
                className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200 disabled:opacity-40"
              >
                Mark Unread
              </button>
            )}
          </div>
        </div>

        <input
          type="search"
          value={threadQuery}
          onChange={(e) => setThreadQuery(e.target.value)}
          placeholder="Search this conversation…"
          aria-label="Search this conversation"
          className={searchClass}
        />

        {notice ? <p className="text-xs text-amber-200">{notice}</p> : null}

        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3">
          {openMessages.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-400">No messages match your search.</p>
          ) : (
            openMessages.map((m) => <Bubble key={m.id} msg={m} unread={isUnreadText(m, state)} />)
          )}
        </div>
        <p className="text-center text-[11px] text-zinc-500">
          Texts to and from (323) 559-3526 · reply from Google Voice for now
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-white">Texts</h2>
          <p className="text-xs text-zinc-400">
            Google Voice (323) 559-3526 · {unreadTotal} unread
            {unreadThreads ? ' in ' + unreadThreads + (unreadThreads === 1 ? ' conversation' : ' conversations') : ''}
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

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search name, business, phone, message…"
        aria-label="Search texts"
        className={searchClass}
      />

      {notice ? <p className="text-xs text-amber-200">{notice}</p> : null}
      {error ? (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</div>
      ) : null}

      {loading ? (
        <p className="py-8 text-center text-sm text-zinc-400">Loading texts…</p>
      ) : missing || threads.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-10 text-center">
          <p className="text-base font-semibold text-zinc-100">No text messages yet</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
            {demo
              ? 'Demo Mode does not show real texts.'
              : missing
                ? 'The private Text Messages table is not set up in Baserow yet. Texts will appear here once it is.'
                : 'Texts sent to or from your Google Voice (323) 559-3526 will show up here as conversations.'}
          </p>
        </div>
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">No conversations match your search.</p>
      ) : (
        <ul className="space-y-2">
          {list.map((t) => {
            const title = threadTitle(t)
            const preview = (t.last.direction === 'outbound' ? 'You: ' : '') + (t.last.body || '(no text)').replace(/\s+/g, ' ')
            return (
              <li key={t.phone}>
                <button
                  type="button"
                  onClick={() => openThread(t)}
                  className={
                    'flex w-full items-start gap-3 rounded-2xl border p-3 text-left ' +
                    (t.unread ? 'border-sky-400/50 bg-sky-500/5' : 'border-zinc-800 bg-zinc-900')
                  }
                >
                  <span className="mt-2 flex w-2.5 shrink-0 justify-center">
                    {t.unread ? <span aria-label={t.unread + ' unread'} className="h-2.5 w-2.5 rounded-full bg-sky-400" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={'truncate text-[15px] ' + (t.unread ? 'font-bold text-white' : 'font-semibold text-zinc-100')}>
                        {title}
                      </span>
                      <span className="shrink-0 text-[11px] text-zinc-500">{formatTextTime(t.last.sentAt)}</span>
                    </span>
                    {title !== formatPhone(t.phone) ? (
                      <span className="block truncate text-xs text-zinc-400">
                        {[t.businessName && t.contactName ? t.contactName : '', formatPhone(t.phone)].filter(Boolean).join(' · ')}
                      </span>
                    ) : null}
                    <span className={'mt-0.5 block truncate text-sm ' + (t.unread ? 'text-zinc-200' : 'text-zinc-400')}>{preview}</span>
                  </span>
                  {t.unread ? (
                    <span className="mt-1 inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-sky-400 px-1.5 text-[10px] font-bold text-zinc-950">
                      {t.unread}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
