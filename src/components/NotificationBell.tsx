import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { requestText, canText } from '../lib/textCompose'
import { formatDur } from '../lib/engagedCalls'
import { formatPhoneDisplay } from '../views/RecordingsView'
import { REQUEST_LABEL, type LinkNotification, type RequestKind } from '../lib/linkNotifications'

type Props = {
  notifications: LinkNotification[]
  handled: Record<string, number>
  loading: boolean
  error: string
  demo: boolean
  lastChecked: Date | null
  onRefresh: () => void
  onMarkHandled: (id: string) => void
  onUndoHandled: (id: string) => void
  onMarkAllHandled: () => void
  /** Which header copy this bell lives in (mobile / desktop) so tests can target one. */
  variant: 'mobile' | 'desktop'
}

const KIND_TONE: Record<RequestKind, string> = {
  link: 'border-amber-300/60 bg-amber-400/15 text-amber-100',
  service: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  callback: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  email: 'border-violet-400/50 bg-violet-500/15 text-violet-200',
  text: 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200',
}

function timeLabel(ms: number | null): string {
  if (ms == null) return '—'
  return formatTimestamp(new Date(ms).toISOString())
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  )
}

function AgentBadge({ agent }: { agent: LinkNotification['agent'] }) {
  if (!agent) return null
  const tone = agent === 'War' ? 'border-amber-400/50 bg-amber-500/15 text-amber-200' : 'border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-200'
  return (
    <span data-testid="notif-agent" className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ' + tone}>
      {agent}
    </span>
  )
}

function NotificationCard({
  n,
  isHandled,
  onMarkHandled,
  onUndoHandled,
  onClose,
  expanded,
  onToggleDetails,
}: {
  n: LinkNotification
  isHandled: boolean
  onMarkHandled: (id: string) => void
  onUndoHandled: (id: string) => void
  onClose: () => void
  /** Inline audio / call details expanded inside this card. */
  expanded: boolean
  onToggleDetails: (id: string) => void
}) {
  const btn = 'inline-flex min-h-9 items-center justify-center rounded-lg border px-2.5 text-xs font-semibold'
  return (
    <article
      data-testid="notif-card"
      data-notif-id={n.id}
      data-handled={isHandled ? 'true' : 'false'}
      className={'rounded-xl border p-3 ' + (isHandled ? 'border-zinc-800 bg-zinc-900/40 opacity-80' : 'border-amber-400/30 bg-zinc-900/80')}
    >
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <h3 className="min-w-0 break-words text-sm font-semibold text-white" data-testid="notif-business">
          {n.business}
        </h3>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          <AgentBadge agent={n.agent} />
          {n.source === 'sms' ? (
            <span className="inline-flex rounded-full border border-zinc-600 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">Text reply</span>
          ) : null}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
        <span data-testid="notif-kind" className={'inline-flex rounded-full border px-2 py-0.5 font-semibold ' + KIND_TONE[n.kind]}>
          {REQUEST_LABEL[n.kind]}
        </span>
        <span data-testid="notif-time">{timeLabel(n.timeMs)}</span>
        {n.seconds != null ? <span data-testid="notif-duration">· {formatDur(n.seconds)}</span> : null}
      </div>
      {n.quote ? (
        <p className="mt-2 break-words rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 text-xs text-zinc-200" data-testid="notif-quote">
          “{n.quote}”
        </p>
      ) : null}
      <p className="mt-1 text-[11px] text-zinc-500" data-testid="notif-detected">
        {n.detectedBy}
        {n.phone ? ' · ' + formatPhoneDisplay(n.phone) : ''}
      </p>
      {n.problem ? (
        <p className="mt-2 break-words rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100" data-testid="notif-problem">
          <span className="font-semibold">{n.problemSource || 'Diagnosed issue'}:</span> {n.problem}
        </p>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5" data-testid="notif-actions">
        {canText(n.phone) ? (
          <button
            type="button"
            data-testid="notif-text-link"
            onClick={() => {
              requestText({ phone: n.phone, contactName: n.contactName, businessName: n.business })
              onClose()
            }}
            className={btn + ' border-emerald-400/50 bg-emerald-500/15 text-emerald-200'}
          >
            Text Link
          </button>
        ) : null}
        {n.source === 'call' ? (
          <button
            type="button"
            data-testid="notif-listen"
            aria-expanded={expanded}
            onClick={() => onToggleDetails(n.id)}
            className={btn + (expanded ? ' border-sky-300 bg-sky-500/25 text-sky-100' : ' border-sky-400/50 bg-sky-500/10 text-sky-200')}
          >
            {expanded ? 'Hide Player' : n.audioKind === 'drive' || n.audioKind === 'audio' ? 'Listen / Call Details' : 'Call Details'}
          </button>
        ) : null}
        {n.phone ? (
          <a href={'tel:' + n.phone.replace(/[^\d+]/g, '')} data-testid="notif-call" className={btn + ' border-zinc-600 text-zinc-200'}>
            Call
          </a>
        ) : null}
        {isHandled ? (
          <button type="button" data-testid="notif-undo" onClick={() => onUndoHandled(n.id)} className={btn + ' border-zinc-600 text-zinc-300'}>
            Undo
          </button>
        ) : (
          <button type="button" data-testid="notif-mark-handled" onClick={() => onMarkHandled(n.id)} className={btn + ' border-amber-300/50 bg-amber-400/10 text-amber-100'}>
            Mark Handled
          </button>
        )}
      </div>
      {expanded ? <InlineCallDetails n={n} onCollapse={() => onToggleDetails(n.id)} /> : null}
    </article>
  )
}


/** Inline call details + audio player, rendered inside the notification card (no navigation). */
function InlineCallDetails({ n, onCollapse }: { n: LinkNotification; onCollapse: () => void }) {
  const turns = n.transcript
    ? n.transcript
        .split(/\s*\|\s*/)
        .map((t) => t.trim())
        .filter(Boolean)
    : []
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-sky-400/30 bg-zinc-950/70 p-2.5" data-testid="notif-inline-details" data-notif-id={n.id}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-sky-200">Call recording &amp; details</p>
        <button
          type="button"
          onClick={onCollapse}
          data-testid="notif-collapse"
          className="inline-flex min-h-8 items-center rounded-lg border border-zinc-600 px-2.5 text-xs font-semibold text-zinc-200"
        >
          Collapse
        </button>
      </div>
      {n.audioKind === 'drive' ? (
        <div data-testid="notif-drive-player">
          <iframe
            src={n.audioSrc}
            title={'Recording: ' + n.business}
            allow="autoplay"
            data-testid="notif-drive-iframe"
            className="h-[120px] w-full max-w-full rounded-xl border border-zinc-700 bg-zinc-950"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <a
              href={n.driveUrl || n.audioSrc}
              target="_blank"
              rel="noreferrer"
              data-testid="notif-open-drive"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-200"
            >
              <span aria-hidden="true">{'▶'}</span> Open in Drive
            </a>
            <span className="text-[11px] text-zinc-500">If the player asks you to sign in, use Open in Drive (Stu 25 Google account).</span>
          </div>
        </div>
      ) : n.audioKind === 'audio' ? (
        <div data-testid="notif-audio-player">
          <audio controls preload="metadata" src={n.audioSrc} className="w-full max-w-full" data-testid="notif-audio" />
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-zinc-700 px-2.5 py-2 text-xs text-zinc-400" data-testid="notif-no-audio">
          {n.audioKind === 'pending' ? 'Recording saved — waiting for the Google Drive upload to finish.' : 'No recording uploaded for this call yet.'}
        </p>
      )}
      {turns.length > 0 ? (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 text-xs" data-testid="notif-transcript">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Transcript</p>
          {turns.map((t, i) => {
            const callee = /^(callee|caller|customer|prospect)\s*:/i.test(t)
            return (
              <p key={i} className={'break-words py-0.5 ' + (callee ? 'text-amber-100' : 'text-zinc-300')}>
                {t}
              </p>
            )
          })}
        </div>
      ) : n.summary ? (
        <p className="break-words rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 text-xs text-zinc-300" data-testid="notif-summary">
          {n.summary}
        </p>
      ) : (
        <p className="text-[11px] text-zinc-500">No transcript saved for this call.</p>
      )}
    </div>
  )
}

export function NotificationBell({
  notifications,
  handled,
  loading,
  error,
  demo,
  lastChecked,
  onRefresh,
  onMarkHandled,
  onUndoHandled,
  onMarkAllHandled,
  variant,
}: Props) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'unread' | 'handled'>('unread')
  // Only one card's inline player is open at a time; opening another unmounts (stops) the previous one.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const toggleDetails = (id: string) => setExpandedId((cur) => (cur === id ? null : id))
  const rootRef = useRef<HTMLDivElement | null>(null)

  const unread = useMemo(() => notifications.filter((n) => !handled[n.id]), [notifications, handled])
  const done = useMemo(() => notifications.filter((n) => Boolean(handled[n.id])), [notifications, handled])
  const count = unread.length
  const list = view === 'unread' ? unread : done

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onDown = (e: MouseEvent | TouchEvent) => {
      const root = rootRef.current
      const panel = document.querySelector('[data-testid="notif-panel"][data-variant="' + variant + '"]')
      if (!(e.target instanceof Node)) return
      if (root && root.contains(e.target)) return
      if (panel && panel.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open, variant])

  const label = count > 0 ? `Notifications: ${count} unread link / service request${count === 1 ? '' : 's'}` : 'Notifications: all caught up'

  return (
    <div ref={rootRef} className="relative shrink-0" data-testid={'notif-bell-root-' + variant}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="notif-bell"
        data-unread={count}
        data-glow={count > 0 ? 'true' : 'false'}
        className={
          'relative inline-flex items-center justify-center border transition-colors ' +
          (variant === 'mobile' ? 'h-9 w-9 rounded-lg ' : 'h-11 w-11 rounded-xl ') +
          (count > 0
            ? 'stu25-bell-glow border-amber-300/70 bg-amber-400/15 text-amber-200'
            : 'border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100')
        }
      >
        <BellIcon className={'h-5 w-5 ' + (count > 0 ? 'stu25-bell-shine' : '')} />
        {count > 0 ? (
          <span
            data-testid="notif-bell-count"
            className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-zinc-950"
          >
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-40 bg-black/50 sm:bg-transparent" aria-hidden="true" onClick={() => setOpen(false)} data-testid="notif-backdrop" />
          <div
            role="dialog"
            aria-label="Link and service request notifications"
            data-testid="notif-panel"
            data-variant={variant}
            className="fixed inset-x-2 top-[6.5rem] z-50 flex max-h-[calc(100svh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-[75vh] sm:w-[26rem]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">Link &amp; Service Requests</p>
                <p className="truncate text-[11px] text-zinc-400" data-testid="notif-panel-sub">
                  {count} unread · {done.length} handled
                  {demo ? ' · Demo Mode' : lastChecked ? ' · checked ' + lastChecked.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close notifications" data-testid="notif-close" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-700 text-zinc-300">
                ✕
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 px-3 py-2" data-testid="notif-toolbar">
              <button
                type="button"
                onClick={() => setView('unread')}
                aria-pressed={view === 'unread'}
                data-testid="notif-filter-unread"
                className={'min-h-8 rounded-full border px-3 text-xs font-semibold ' + (view === 'unread' ? 'border-amber-300/60 bg-amber-400/15 text-amber-100' : 'border-zinc-700 text-zinc-300')}
              >
                Unread ({count})
              </button>
              <button
                type="button"
                onClick={() => setView('handled')}
                aria-pressed={view === 'handled'}
                data-testid="notif-filter-handled"
                className={'min-h-8 rounded-full border px-3 text-xs font-semibold ' + (view === 'handled' ? 'border-amber-300/60 bg-amber-400/15 text-amber-100' : 'border-zinc-700 text-zinc-300')}
              >
                Handled ({done.length})
              </button>
              <span className="flex-1" />
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading || demo}
                data-testid="notif-refresh"
                className="min-h-8 rounded-lg border border-zinc-700 px-2.5 text-xs font-semibold text-zinc-200 disabled:opacity-50"
              >
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
              {count > 0 ? (
                <button type="button" onClick={onMarkAllHandled} data-testid="notif-mark-all" className="min-h-8 rounded-lg border border-amber-300/50 px-2.5 text-xs font-semibold text-amber-100">
                  Mark all handled
                </button>
              ) : null}
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" data-testid="notif-list">
              {error ? <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 text-xs text-amber-100">{error}</p> : null}
              {list.length === 0 ? (
                <p className="py-8 text-center text-sm text-zinc-400" data-testid="notif-empty">
                  {view === 'unread' ? 'All caught up — no new link or service requests.' : 'Nothing marked handled yet.'}
                </p>
              ) : (
                list.map((n) => (
                  <NotificationCard
                    key={n.id}
                    n={n}
                    isHandled={Boolean(handled[n.id])}
                    onMarkHandled={onMarkHandled}
                    onUndoHandled={onUndoHandled}
                    onClose={() => setOpen(false)}
                    expanded={expandedId === n.id}
                    onToggleDetails={toggleDetails}
                  />
                ))
              )}
            </div>
            {!demo ? <p className="border-t border-zinc-800 px-3 py-1.5 text-[10px] text-zinc-500">Auto-checks Baserow every 30 seconds for new campaign requests.</p> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}
