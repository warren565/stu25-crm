import { useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import {
  extractAutoAgent,
  isCampaignSmsRow,
  type AutoAgent,
  type AutoReplyStatus,
  type AutoReplyThread,
} from '../lib/autoReplies'
import { formatPhone, sendBadge, type TextItem } from '../lib/texts'
import { SearchField } from './ui'
import { ManualReplyComposer } from './ManualReplyComposer'

type Props = {
  threads: AutoReplyThread[]
  onSetPaused?: (row: TextItem, paused: boolean) => Promise<void>
  onRefresh?: () => void
  demo?: boolean
  /** WAR-119: queue a manual text reply in this thread (never pauses auto-replies). */
  onSendManual?: (thread: AutoReplyThread, body: string) => Promise<boolean>
}

type FilterMode = 'all' | 'active' | 'paused' | 'Kelly' | 'War'

function AgentBadge({ agent }: { agent: AutoAgent }) {
  const styles =
    agent === 'Kelly'
      ? 'border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200'
      : 'border-sky-400/40 bg-sky-500/15 text-sky-200'
  return (
    <span className={'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide ' + styles}>
      {agent}
    </span>
  )
}

function ThreadStatusBadge({ status }: { status: AutoReplyStatus }) {
  if (status === 'active') {
    return (
      <span
        data-testid="auto-reply-status-badge"
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200"
      >
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
        </span>
        Auto-Replying
      </span>
    )
  }
  if (status === 'opted_out') {
    return (
      <span
        data-testid="auto-reply-status-badge"
        className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200"
      >
        Opted Out
      </span>
    )
  }
  return (
    <span
      data-testid="auto-reply-status-badge"
      className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200"
    >
      Stopped
    </span>
  )
}

function deliveryLabel(msg: TextItem): { label: string; tone: 'pending' | 'sent' | 'failed' } | null {
  if (msg.direction !== 'outbound') return null
  const raw = (msg.status || '').toLowerCase()
  if (raw === 'outbox_pending') return { label: 'Outbox_Pending', tone: 'pending' }
  return sendBadge(msg)
}

export function AutoRepliesPanel({ threads, onSetPaused, onRefresh, demo = false, onSendManual }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterMode>('all')
  // null means no explicit mobile selection (desktop falls back to first visible thread)
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null)
  const [busyPhone, setBusyPhone] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ phone: string; kind: 'ok' | 'err'; text: string } | null>(null)

  const counts = useMemo(() => {
    let active = 0
    let paused = 0
    let optedOut = 0
    for (const t of threads) {
      if (t.status === 'active') active += 1
      else if (t.status === 'paused') paused += 1
      else optedOut += 1
    }
    return { active, paused, optedOut }
  }, [threads])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return threads.filter((t) => {
      if (filter === 'active' && t.status !== 'active') return false
      if (filter === 'paused' && t.status !== 'paused') return false
      if ((filter === 'Kelly' || filter === 'War') && t.agent !== filter) return false
      if (!q) return true
      const hay = [
        t.displayName,
        t.businessName,
        t.contactName,
        t.phone,
        formatPhone(t.phone),
        t.agent,
        t.last.body,
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [threads, filter, query])

  const explicitThread = useMemo(
    () => (selectedPhone ? filtered.find((t) => t.phone === selectedPhone) ?? null : null),
    [filtered, selectedPhone],
  )
  // Desktop shows first thread by default when none is explicitly tapped; mobile shows list until tapped.
  const activeThread = explicitThread ?? filtered[0] ?? null
  const mobileThreadOpen = Boolean(explicitThread)

  async function handleTogglePause(thread: AutoReplyThread, nextPaused: boolean) {
    if (!onSetPaused || busyPhone) return
    setBusyPhone(thread.phone)
    setFeedback(null)
    try {
      await onSetPaused(thread.latestRow, nextPaused)
      setFeedback({
        phone: thread.phone,
        kind: 'ok',
        text: nextPaused
          ? 'Auto-replies stopped for ' + thread.displayName + (demo ? ' (demo preview).' : ' and synced to Baserow.')
          : 'Auto-replies resumed for ' + thread.displayName + (demo ? ' (demo preview).' : ' and synced to Baserow.'),
      })
    } catch (err) {
      setFeedback({
        phone: thread.phone,
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update auto-reply status in Baserow.',
      })
    } finally {
      setBusyPhone(null)
    }
  }

  if (threads.length === 0) {
    return (
      <div
        data-testid="auto-replies-empty"
        className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-5 py-12 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-xl">
          💬
        </div>
        <h3 className="mt-3 text-base font-semibold text-white">No autonomous SMS threads yet</h3>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-zinc-400">
          Once War or Kelly&apos;s campaign leads text back on <span className="font-medium text-zinc-200">the 323 Google Voice line</span>, their
          live autonomous conversations and one-tap <span className="font-medium text-zinc-200">Stop Auto-Replies</span> controls will
          appear right here.
        </p>
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            className="mt-5 inline-flex min-h-11 items-center rounded-xl border border-zinc-700 bg-zinc-800 px-4 text-sm font-semibold text-zinc-100 hover:bg-zinc-700"
          >
            Refresh threads
          </button>
        ) : null}
      </div>
    )
  }

  return (
    <div className="space-y-4" data-testid="auto-replies-panel">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Auto Replies{' '}
            <span className="text-base font-medium text-zinc-400">
              ({counts.active} auto-replying{counts.paused > 0 ? ' · ' + counts.paused + ' stopped' : ''}
              {counts.optedOut > 0 ? ' · ' + counts.optedOut + ' opted out' : ''})
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Live autonomous SMS threads for War &amp; Kelly campaign leads on the 323 Google Voice line.
          </p>
        </div>
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex min-h-10 items-center rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Refresh
          </button>
        ) : null}
      </div>

      {/* Search + Filter Pills (hidden on mobile while viewing an open thread) */}
      <div className={mobileThreadOpen ? 'hidden space-y-3 md:block' : 'space-y-3'}>
        <SearchField value={query} onChange={setQuery} placeholder="Search business, phone, bot, or message..." />
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All (' + threads.length + ')' },
              { id: 'active', label: 'Auto-Replying (' + counts.active + ')' },
              { id: 'paused', label: 'Stopped (' + counts.paused + ')' },
              { id: 'Kelly', label: 'Kelly' },
              { id: 'War', label: 'War' },
            ] as { id: FilterMode; label: string }[]
          ).map((pill) => {
            const on = filter === pill.id
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(pill.id)}
                className={
                  'min-h-9 rounded-xl border px-3 text-xs font-semibold transition-colors ' +
                  (on
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700')
                }
              >
                {pill.label}
              </button>
            )
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-8 text-center text-sm text-zinc-400">
          No autonomous SMS threads match that filter.
        </div>
      ) : (
        <div className="md:grid md:grid-cols-[340px_1fr] md:items-start md:gap-4">
          {/* Thread List */}
          <div
            data-testid="auto-replies-list"
            className={
              (mobileThreadOpen ? 'hidden md:block' : 'block') +
              ' space-y-2 md:max-h-[72vh] md:overflow-y-auto md:pr-1'
            }
          >
            {filtered.map((thread) => {
              const selected = activeThread?.phone === thread.phone
              return (
                <button
                  key={thread.phone}
                  type="button"
                  data-testid={'auto-reply-thread-' + thread.phone.replace(/\D/g, '')}
                  onClick={() => {
                    setSelectedPhone(thread.phone)
                    setFeedback(null)
                  }}
                  className={
                    'w-full rounded-2xl border p-3.5 text-left transition-colors ' +
                    (selected
                      ? 'border-emerald-400/60 bg-zinc-800/90 shadow-sm'
                      : 'border-zinc-800 bg-zinc-900/90 hover:border-zinc-700 hover:bg-zinc-900')
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{thread.displayName}</p>
                      <p className="text-xs text-zinc-400">{formatPhone(thread.phone)}</p>
                    </div>
                    <AgentBadge agent={thread.agent} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <ThreadStatusBadge status={thread.status} />
                    <span className="text-[11px] text-zinc-500">{formatTimestamp(thread.last.sentAt)}</span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-5 text-zinc-300">
                    {thread.last.direction === 'outbound' ? (
                      <span className="font-semibold text-zinc-400">
                        {isCampaignSmsRow(thread.last) ? thread.agent + ' (Auto): ' : 'You: '}
                      </span>
                    ) : null}
                    {thread.last.body || '(no text)'}
                  </p>
                </button>
              )
            })}
          </div>

          {/* Conversation Detail View */}
          {activeThread ? (
            <div
              data-testid="auto-reply-detail"
              className={
                (mobileThreadOpen ? 'flex' : 'hidden md:flex') +
                ' flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/95'
              }
            >
              {/* Sticky Thread Header with Stop / Resume Button */}
              <div className="border-b border-zinc-800 bg-zinc-900 px-4 py-3.5">
                <div className="flex items-center justify-between gap-2 md:hidden">
                  <button
                    type="button"
                    data-testid="auto-reply-back-btn"
                    onClick={() => setSelectedPhone(null)}
                    className="mb-2 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3 text-xs font-semibold text-zinc-100"
                  >
                    ← Back to threads
                  </button>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-semibold text-white">{activeThread.displayName}</h3>
                      <AgentBadge agent={activeThread.agent} />
                      <ThreadStatusBadge status={activeThread.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {formatPhone(activeThread.phone)} · {activeThread.messages.length} message
                      {activeThread.messages.length === 1 ? '' : 's'}
                      {activeThread.autoReplyCount > 0
                        ? ' · ' + activeThread.autoReplyCount + ' auto-' + (activeThread.autoReplyCount === 1 ? 'reply' : 'replies')
                        : ' · awaiting first bot reply'}
                    </p>
                  </div>

                  {/* Prominent Stop / Resume Auto-Replies Button */}
                  <div className="shrink-0">
                    {activeThread.optedOut ? (
                      <span className="inline-flex min-h-11 items-center rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 text-xs font-semibold text-amber-200">
                        Lead Opted Out (STOP)
                      </span>
                    ) : activeThread.paused ? (
                      <button
                        type="button"
                        data-testid="resume-auto-replies-btn"
                        disabled={busyPhone === activeThread.phone || !onSetPaused}
                        onClick={() => void handleTogglePause(activeThread, false)}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-4 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50 sm:w-auto"
                      >
                        <span aria-hidden="true">▶</span>
                        {busyPhone === activeThread.phone ? 'Resuming…' : 'Resume Auto-Replies'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="stop-auto-replies-btn"
                        disabled={busyPhone === activeThread.phone || !onSetPaused}
                        onClick={() => void handleTogglePause(activeThread, true)}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-500/60 bg-rose-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-rose-500 disabled:opacity-50 sm:w-auto"
                      >
                        <span aria-hidden="true">■</span>
                        {busyPhone === activeThread.phone ? 'Stopping…' : 'Stop Auto-Replies'}
                      </button>
                    )}
                  </div>
                </div>

                {feedback && feedback.phone === activeThread.phone ? (
                  <p
                    role="status"
                    className={
                      'mt-2.5 rounded-xl border px-3 py-2 text-xs font-medium ' +
                      (feedback.kind === 'ok'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-200')
                    }
                  >
                    {feedback.text}
                  </p>
                ) : null}
              </div>

              {/* Chronological SMS Bubbles */}
              <div className="max-h-[60vh] space-y-3 overflow-y-auto px-4 py-4">
                {activeThread.messages.map((msg) => {
                  const isOut = msg.direction === 'outbound'
                  const isAuto = isOut && isCampaignSmsRow(msg)
                  const msgAgent = extractAutoAgent(msg.rawNotes ?? msg.notes ?? '') ?? activeThread.agent
                  const delivery = deliveryLabel(msg)

                  const bubbleClass = !isOut
                    ? 'border-zinc-700/80 bg-zinc-800/90 text-zinc-100'
                    : isAuto
                      ? msgAgent === 'Kelly'
                        ? 'border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-50'
                        : 'border-sky-400/35 bg-sky-500/15 text-sky-50'
                      : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-50'

                  return (
                    <div key={msg.id + '-' + msg.messageId} className={'flex flex-col ' + (isOut ? 'items-end' : 'items-start')}>
                      <div className="mb-1 flex items-center gap-2 px-1 text-[11px] text-zinc-400">
                        <span className="font-semibold text-zinc-300">
                          {!isOut ? 'Lead' : isAuto ? msgAgent + ' (Auto)' : 'Manual'}
                        </span>
                        <span>{formatTimestamp(msg.sentAt)}</span>
                        {delivery ? (
                          <span
                            className={
                              'rounded-full px-1.5 py-0.25 text-[10px] font-semibold ' +
                              (delivery.tone === 'sent'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : delivery.tone === 'pending'
                                  ? 'bg-amber-500/15 text-amber-200'
                                  : 'bg-rose-500/20 text-rose-200')
                            }
                          >
                            {delivery.label}
                          </span>
                        ) : null}
                      </div>
                      <div className={'max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap ' + bubbleClass}>
                        {msg.body || '(empty message)'}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* WAR-119: always-available manual reply composer (stays enabled while Auto-Replying) */}
              <ManualReplyComposer
                phone={activeThread.phone}
                threadKey={activeThread.phone}
                status={activeThread.status}
                optedOut={activeThread.optedOut}
                demo={demo}
                onSend={onSendManual ? (body) => onSendManual(activeThread, body) : undefined}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
