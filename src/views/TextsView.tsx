import { LiveIndicator } from '../components/LiveIndicator'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CRM_FROM_NUMBER,
  MANUAL_CRM_REPLY_NOTE,
  TEXT_STATE_EVENT,
  TEXTS_TABLE_ID,
  buildDemoTexts,
  countUnreadTexts,
  createOutboundText,
  fetchTexts,
  formatBubbleTime,
  formatPhone,
  formatTextTime,
  groupThreads,
  isUnreadText,
  newCrmMessageId,
  normalizePhone,
  patchTextStatus,
  readTextState,
  sendBadge,
  threadTitle,
  writeTextState,
  type TextItem,
  type TextLocalState,
  type TextThread,
} from '../lib/texts'
import type { TextTarget } from '../lib/textCompose'
import { isMediaPlaceholder, mediaPreview, type TextMedia } from '../lib/textMedia'
import { EditableName } from '../components/EditableName'
import {
  STARRED_TEXTS_EVENT,
  STARRED_TEXTS_KEY,
  readStarredTexts,
  writeStarredTexts,
} from '../lib/starredTexts'
import { TestBadge } from '../components/ui'
import { isCampaignSmsRow, isThreadOptedOut, isThreadPaused } from '../lib/autoReplies'
import {
  contactBusinessCleared,
  normalizePhone as contactPhoneKey,
  type ContactMap,
} from '../lib/contacts'

type Props = {
  token: string
  demo?: boolean
  /** Set when a Text button elsewhere in the CRM asked to open a conversation. */
  openTarget?: TextTarget | null
  onTargetHandled?: () => void
  /** Texts owned by App (unified Contacts source of truth). Falls back to internal loading when absent. */
  items?: TextItem[]
  onItemsChange?: (update: (prev: TextItem[]) => TextItem[]) => void
  /** Saved contacts (stu25_contacts_v1): a saved name/business always wins over the text rows. */
  contacts?: ContactMap
  /** Phone keys (last 10 digits) that are Test contacts. */
  testPhones?: Set<string>
  /** Inline edit of the thread's Contact Name / Business Name (cascades to every CRM table). */
  onEditContact?: (phone: string, patch: { name?: string; business?: string }) => void
  /** Called after a text is queued so App can start the fast outbox poll. */
  onQueued?: () => void
  /** Bumped by App to trigger a silent reload (visibility / fast outbox polling). */
  refreshNonce?: number
  /** Last successful live sync from App (for the Live · Updated stamp). */
  lastUpdated?: Date | null
}

type DraftThread = { phone: string; contactName: string; businessName: string }

function BubbleText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/g)
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed [overflow-wrap:anywhere]">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" className="underline [overflow-wrap:anywhere] break-all">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </div>
  )
}

/** Inline MMS image(s) inside a message bubble. Tap to open the full-size viewer. */
function BubbleMedia({ media, onOpen }: { media: TextMedia[]; onOpen: (m: TextMedia) => void }) {
  const [failed, setFailed] = useState<Record<number, boolean>>({})
  if (!media.length) return null
  return (
    <div className={'grid gap-1.5 ' + (media.length > 1 ? 'grid-cols-2' : 'grid-cols-1')} data-testid="mms-media">
      {media.map((m, i) =>
        failed[i] ? (
          <a
            key={m.full + i}
            href={m.full}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-16 items-center justify-center rounded-xl border border-zinc-600 bg-zinc-900 px-3 text-xs text-sky-300 underline"
          >
            📷 Open photo
          </a>
        ) : (
          <button
            key={m.full + i}
            type="button"
            onClick={() => onOpen(m)}
            aria-label="Open photo full size"
            className="block overflow-hidden rounded-xl bg-zinc-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <img
              src={m.src}
              alt={m.name ? 'Photo: ' + m.name : 'Photo sent by text'}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailed((f) => ({ ...f, [i]: true }))}
              className="max-h-80 w-full max-w-[18rem] cursor-zoom-in object-contain"
            />
          </button>
        ),
      )}
    </div>
  )
}

type TextsFilter = 'all' | 'unread' | 'favorites'

/** Star favorite toggle for a text thread (gold filled ★ when favorited). */
function StarButton({
  starred,
  label,
  onToggle,
  showText = false,
}: {
  starred: boolean
  label: string
  onToggle: () => void
  showText?: boolean
}) {
  return (
    <button
      type="button"
      data-testid="text-star"
      aria-pressed={starred}
      aria-label={(starred ? 'Remove ' : 'Add ') + label + (starred ? ' from favorites' : ' to favorites')}
      title={starred ? 'Remove from favorites' : 'Add to favorites'}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onToggle()
      }}
      className={
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ' +
        (starred
          ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
          : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-amber-400/40 hover:text-amber-200')
      }
    >
      <span aria-hidden="true" className={'text-[22px] leading-none ' + (starred ? 'text-amber-400' : '')}>
        {starred ? '★' : '☆'}
      </span>
      {showText ? <span className="hidden text-xs font-semibold sm:inline">{starred ? 'Starred' : 'Star'}</span> : null}
    </button>
  )
}

/** Full-size photo viewer with Open / Download links. Closes on backdrop tap, ✕ or Escape. */
function MediaLightbox({ media, onClose }: { media: TextMedia; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo"
      data-testid="mms-lightbox"
      className="fixed inset-0 z-[80] flex flex-col bg-black/90 p-3 sm:p-6"
      onClick={onClose}
    >
      <div className="flex items-center justify-end gap-2 pb-3" onClick={(e) => e.stopPropagation()}>
        <a
          href={media.full}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center rounded-full border border-zinc-600 bg-zinc-900 px-4 text-sm font-semibold text-zinc-100 hover:bg-zinc-800"
        >
          Open original
        </a>
        <a
          href={media.full}
          download={media.name || undefined}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center rounded-full border border-zinc-600 bg-zinc-900 px-4 text-sm font-semibold text-zinc-100 hover:bg-zinc-800"
        >
          Download
        </a>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-zinc-600 bg-zinc-900 text-lg text-zinc-100 hover:bg-zinc-800"
        >
          ✕
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <img
          src={media.full.startsWith('https://drive.google.com/') ? media.src : media.full}
          alt={media.name ? 'Photo: ' + media.name : 'Photo sent by text'}
          referrerPolicy="no-referrer"
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
      </div>
    </div>
  )
}

function Bubble({
  msg,
  unread,
  sending,
  onOpenMedia,
}: {
  msg: TextItem
  unread: boolean
  sending: boolean
  onOpenMedia: (m: TextMedia) => void
}) {
  const mine = msg.direction === 'outbound'
  const badge = sendBadge(msg, sending)
  const failed = badge?.tone === 'failed'
  return (
    <div className={'flex ' + (mine ? 'justify-end' : 'justify-start')}>
      <div className={'flex max-w-[85%] flex-col ' + (mine ? 'items-end' : 'items-start')}>
        <div
          className={
            'rounded-2xl px-3.5 py-2 ' +
            (mine
              ? failed
                ? 'rounded-br-md border border-rose-400/60 bg-rose-500/20 text-rose-100'
                : 'rounded-br-md bg-emerald-500 text-zinc-950 ' + (badge?.tone === 'pending' ? 'opacity-80' : '')
              : 'rounded-bl-md border bg-zinc-800 text-zinc-100 ' + (unread ? 'border-sky-400/70' : 'border-zinc-700'))
          }
        >
          {msg.media && msg.media.length ? (
            <div className={msg.body && !isMediaPlaceholder(msg.body) ? 'mb-1.5' : ''}>
              <BubbleMedia media={msg.media} onOpen={onOpenMedia} />
            </div>
          ) : null}
          {msg.media && msg.media.length && (!msg.body || isMediaPlaceholder(msg.body)) ? null : (
            <BubbleText
              text={msg.body || (msg.media && msg.media.length ? '' : mine ? '(empty text)' : '(no text)')}
            />
          )}
        </div>
        <p className="mt-1 flex flex-wrap items-center justify-end gap-1 px-1 text-[11px] text-zinc-500">
          <span>
            {mine ? 'You · ' : ''}
            {formatBubbleTime(msg.sentAt)}
            {unread ? ' · Unread' : ''}
          </span>
          {badge ? (
            <span
              data-testid="send-badge"
              className={
                'inline-flex rounded-full border px-1.5 py-px text-[10px] font-semibold ' +
                (badge.tone === 'failed'
                  ? 'border-rose-400/60 bg-rose-500/15 text-rose-300'
                  : badge.tone === 'pending'
                    ? 'border-amber-400/50 bg-amber-400/10 text-amber-200'
                    : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300')
              }
            >
              {badge.tone === 'sent' ? '✓ ' : ''}
              {badge.label}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------------------------
 * Auto-mark opened conversations as Read.
 * Baserow PATCHes for text Status are deduplicated per row id: while a write for a row is in
 * flight, the same Status is never sent again for that row, and a different Status (e.g. an
 * explicit Mark Unread right after an auto Read) waits for the earlier write and goes after it,
 * so the last intentional change always wins in Baserow.
 * ---------------------------------------------------------------------------------------- */
const statusWrites = new Map<number, { status: 'Read' | 'Unread'; promise: Promise<void> }>()

/** Texts tab: conversations shown per page. */
const PAGE_SIZE = 10

function writeStatuses(token: string, tableId: number, rowIds: number[], status: 'Read' | 'Unread'): Promise<void> {
  const fresh: number[] = []
  const waits: Promise<void>[] = []
  for (const id of rowIds) {
    if (id <= 0) continue
    const cur = statusWrites.get(id)
    if (cur && cur.status === status) {
      waits.push(cur.promise)
      continue
    }
    if (cur) waits.push(cur.promise.catch(() => undefined))
    fresh.push(id)
  }
  if (fresh.length) {
    const prior = Promise.all(waits).then(() => undefined)
    const promise = prior.then(() => patchTextStatus(token, tableId, fresh, status))
    const entry = { status, promise }
    for (const id of fresh) statusWrites.set(id, entry)
    const clear = () => {
      for (const id of fresh) if (statusWrites.get(id) === entry) statusWrites.delete(id)
    }
    promise.then(clear, clear)
    waits.push(promise)
  }
  return Promise.all(waits).then(() => undefined)
}

const inputClass =
  'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-[16px] text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm'

/** iMessage-style input bar pinned above the mobile tab bar. */
function ReplyBar({
  phone,
  disabled,
  onSend,
  focusKey,
  initial = '',
}: {
  phone: string
  disabled: boolean
  onSend: (body: string) => Promise<boolean>
  focusKey: string | number
  initial?: string
}) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // Focus the reply box when a conversation opens (desktop; iPhone opens the keyboard only on tap).
    const t = window.setTimeout(() => {
      try {
        el.focus({ preventScroll: true })
      } catch {
        el.focus()
      }
    }, 60)
    return () => window.clearTimeout(t)
  }, [focusKey])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 140) + 'px'
  }, [draft])

  async function submit() {
    const body = draft.trim()
    if (!body || busy || disabled) return
    setBusy(true)
    const ok = await onSend(body)
    setBusy(false)
    if (ok) setDraft('')
    ref.current?.focus({ preventScroll: true })
  }

  return (
    <div
      data-testid="text-reply-bar"
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 -mx-1 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-2 shadow-lg shadow-black/40 backdrop-blur md:bottom-2"
    >
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 768px)').matches) {
              e.preventDefault()
              void submit()
            }
          }}
          rows={1}
          placeholder={'Text ' + formatPhone(phone) + '…'}
          aria-label="Text message"
          className="max-h-[140px] min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-[16px] leading-snug text-zinc-100 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-emerald-400/40"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!draft.trim() || busy || disabled}
          aria-label="Send text"
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-500 px-4 text-sm font-bold text-zinc-950 disabled:opacity-40"
        >
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
      <p className="mt-1 px-1 text-[11px] text-zinc-500">Sends from {CRM_FROM_NUMBER}</p>
    </div>
  )
}

function NewTextForm({
  onCancel,
  onStart,
}: {
  onCancel: () => void
  onStart: (draft: DraftThread, body: string) => Promise<boolean>
}) {
  const [phone, setPhone] = useState('')
  const [contactName, setContactName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [body, setBody] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const phoneRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    phoneRef.current?.focus({ preventScroll: true })
  }, [])

  async function send() {
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 10) {
      setErr('Enter a valid phone number (10 digits).')
      return
    }
    if (!body.trim()) {
      setErr('Write your message first.')
      return
    }
    setErr('')
    setBusy(true)
    const ok = await onStart(
      { phone: normalizePhone(phone), contactName: contactName.trim(), businessName: businessName.trim() },
      body.trim(),
    )
    setBusy(false)
    if (!ok) setErr('Could not queue this text. Please try again.')
  }

  return (
    <section className="space-y-3" data-testid="new-text-form">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 shrink-0 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
        >
          ← Texts
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-white">New Text</h2>
          <p className="text-xs text-zinc-400">Sends from {CRM_FROM_NUMBER}</p>
        </div>
      </div>
      <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-3">
        <label className="block text-xs text-zinc-400">
          Phone number
          <input
            ref={phoneRef}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(702) 555-0142"
            className={'mt-1 ' + inputClass}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-zinc-400">
            Contact name (optional)
            <input type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} className={'mt-1 ' + inputClass} />
          </label>
          <label className="block text-xs text-zinc-400">
            Business name (optional)
            <input type="text" value={businessName} onChange={(e) => setBusinessName(e.target.value)} className={'mt-1 ' + inputClass} />
          </label>
        </div>
        <label className="block text-xs text-zinc-400">
          Message
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            placeholder="Write your text…"
            aria-label="New text message"
            className="mt-1 w-full resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-[16px] leading-relaxed text-zinc-100 outline-none focus:ring-2 focus:ring-emerald-400/40"
          />
        </label>
        {err ? <p className="text-xs text-rose-300">{err}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy}
            className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-4 text-sm font-bold text-zinc-950 disabled:opacity-50"
          >
            {busy ? 'Sending…' : 'Send'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm font-semibold text-zinc-200"
          >
            Cancel
          </button>
        </div>
      </div>
    </section>
  )
}

export function TextsView({
  token,
  demo,
  openTarget,
  onTargetHandled,
  items: controlledItems,
  onItemsChange,
  contacts = {},
  testPhones,
  onEditContact,
  onQueued,
  refreshNonce = 0,
  lastUpdated = null,
}: Props) {
  const [ownItems, setOwnItems] = useState<TextItem[]>(() => (demo ? buildDemoTexts() : []))
  const controlled = controlledItems !== undefined && onItemsChange !== undefined
  const items = controlled ? (controlledItems as TextItem[]) : ownItems
  const setItems = (update: (prev: TextItem[]) => TextItem[]) => {
    if (controlled) (onItemsChange as (u: (prev: TextItem[]) => TextItem[]) => void)(update)
    else setOwnItems(update)
  }
  /** Optimistic / demo outbound rows not yet (or never) returned by Baserow. */
  const [localOut, setLocalOut] = useState<TextItem[]>([])
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({})
  const [tableId, setTableId] = useState<number | null>(demo ? null : TEXTS_TABLE_ID)
  const [loading, setLoading] = useState(!demo)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [threadQuery, setThreadQuery] = useState('')
  const [state, setState] = useState<TextLocalState>(readTextState)
  const [openPhone, setOpenPhone] = useState<string | null>(null)
  const [draftThread, setDraftThread] = useState<DraftThread | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<TextsFilter>('all')
  const [starred, setStarred] = useState<Set<string>>(readStarredTexts)
  const [lightbox, setLightbox] = useState<TextMedia | null>(null)
  const closeLightbox = useCallback(() => setLightbox(null), [])
  const localId = useRef(-1)

  const load = useCallback(
    async (silent = false) => {
      if (demo || !token) {
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      setError('')
      try {
        const res = await fetchTexts(token)
        setTableId(res.tableId)
        setMissing(!res.tableId)
        setItems(() => res.items)
        const ids = new Set(res.items.map((i) => i.messageId))
        setLocalOut((prev) => prev.filter((m) => !ids.has(m.messageId)))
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

  // Silent reload when App asks (returning to the app, fast outbox poll).
  useEffect(() => {
    if (!refreshNonce || controlled) return
    void load(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce])

  // Contacts is the source of truth: overlay the saved contact name / business for each number.
  const applyContactNames = useCallback((m: TextItem): TextItem => {
      const key = contactPhoneKey(m.threadPhone)
      const saved = key ? contacts[key] : undefined
      let contactName = m.contactName
      let businessName = m.businessName
      if (saved) {
        if (saved.name.trim()) contactName = saved.name.trim()
        else if (saved.clearedName) contactName = ''
        if (saved.business.trim()) businessName = saved.business.trim()
      }
      if (key && contactBusinessCleared(key)) businessName = ''
      return contactName === m.contactName && businessName === m.businessName ? m : { ...m, contactName, businessName }
  }, [contacts])

  const namedItems = useMemo(() => items.map(applyContactNames), [items, applyContactNames])

  const allItems = useMemo(() => {
    const ids = new Set(namedItems.map((i) => i.messageId))
    return [...namedItems, ...localOut.filter((m) => !ids.has(m.messageId)).map(applyContactNames)]
  }, [namedItems, localOut])

  const threads = useMemo(() => groupThreads(allItems, state), [allItems, state])
  const unreadTotal = useMemo(() => countUnreadTexts(allItems, state), [allItems, state])
  const unreadThreads = useMemo(() => threads.filter((t) => t.unread > 0).length, [threads])

  // Starred favorites: stay in sync across tabs / other views of this page.
  useEffect(() => {
    const refresh = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== null && e.key !== STARRED_TEXTS_KEY) return
      setStarred(readStarredTexts())
    }
    window.addEventListener(STARRED_TEXTS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(STARRED_TEXTS_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const toggleStar = useCallback((phone: string) => {
    const key = normalizePhone(phone)
    // Compute outside the state updater (StrictMode may run updaters twice).
    const next = new Set(readStarredTexts())
    if (next.has(key)) next.delete(key)
    else next.add(key)
    writeStarredTexts(next)
    setStarred(next)
  }, [])
  const isStarred = useCallback((phone: string) => starred.has(normalizePhone(phone)), [starred])
  const starredCount = useMemo(() => threads.filter((t) => starred.has(normalizePhone(t.phone))).length, [threads, starred])

  // A Text button elsewhere in the CRM: open that number's thread, or a pre-filled new conversation.
  useEffect(() => {
    if (!openTarget) return
    const phone = normalizePhone(openTarget.phone)
    setNewOpen(false)
    setThreadQuery('')
    setNotice('')
    setOpenPhone(phone)
    setDraftThread({ phone, contactName: openTarget.contactName || '', businessName: openTarget.businessName || '' })
    window.scrollTo({ top: 0 })
    onTargetHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTarget?.nonce])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base =
      filter === 'favorites'
        ? threads.filter((t) => starred.has(normalizePhone(t.phone)))
        : filter === 'unread'
          ? threads.filter((t) => t.unread > 0)
          : threads
    if (!q) return base
    const qd = q.replace(/\D/g, '')
    return base.filter((t) => {
      const hay = [t.contactName, t.businessName, formatPhone(t.phone), ...t.messages.map((m) => m.body)].join(' ').toLowerCase()
      if (hay.includes(q)) return true
      return qd.length >= 3 && t.phone.replace(/\D/g, '').includes(qd)
    })
  }, [threads, query, filter, starred])

  // 10 conversations per page; currentPage clamps if the filtered list shrinks.
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageList = list.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const pageStart = list.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0
  const pageEnd = Math.min(list.length, currentPage * PAGE_SIZE)

  const existing = openPhone ? threads.find((t) => t.phone === openPhone) ?? null : null
  const open: TextThread | null = useMemo(() => {
    if (!openPhone) return null
    if (existing) {
      if (draftThread && draftThread.phone === openPhone && (!existing.contactName || !existing.businessName)) {
        return {
          ...existing,
          contactName: existing.contactName || draftThread.contactName,
          businessName: existing.businessName || draftThread.businessName,
        }
      }
      return existing
    }
    if (draftThread && draftThread.phone === openPhone) {
      const placeholder: TextItem = {
        id: 0,
        messageId: 'draft',
        threadPhone: openPhone,
        contactName: draftThread.contactName,
        businessName: draftThread.businessName,
        direction: 'outbound',
        body: '',
        sentAt: '',
        status: '',
        source: '',
        notes: '',
        media: [],
      }
      return { phone: openPhone, contactName: draftThread.contactName, businessName: draftThread.businessName, messages: [], last: placeholder, unread: 0 }
    }
    return null
  }, [openPhone, existing, draftThread])

  const openMessages = useMemo(() => {
    if (!open) return []
    const q = threadQuery.trim().toLowerCase()
    return q ? open.messages.filter((m) => m.body.toLowerCase().includes(q)) : open.messages
  }, [open, threadQuery])

  /** Threads the user explicitly marked Unread while they stay open: auto-read must not undo that. */
  const keptUnread = useRef<Set<string>>(new Set())
  /** Latest read/unread choices, so background-driven auto-read never works from a stale copy. */
  const stateRef = useRef(state)
  stateRef.current = state

  function saveLocalStatus(targets: TextItem[], status: 'read' | 'unread') {
    const base = stateRef.current
    const next: TextLocalState = { status: { ...base.status } }
    for (const m of targets) next.status[m.messageId] = status
    stateRef.current = next
    setState(next)
    writeTextState(next)
  }

  async function setThreadStatus(thread: TextThread, status: 'Read' | 'Unread') {
    const targets = thread.messages.filter((m) => m.direction === 'inbound' && (status === 'Unread' || isUnreadText(m, stateRef.current)))
    if (status === 'Unread') keptUnread.current.add(thread.phone)
    else keptUnread.current.delete(thread.phone)
    if (targets.length === 0) return
    saveLocalStatus(targets, status === 'Read' ? 'read' : 'unread')
    if (!tableId || demo) return
    try {
      await writeStatuses(token, tableId, targets.map((m) => m.id), status)
      setNotice('')
    } catch {
      setNotice('Saved on this device. Baserow could not be updated, so other devices may not see it yet.')
    }
  }

  // Opening a conversation (list tap, or a Text button elsewhere in the CRM) marks its unread
  // texts Read automatically, and so does a new unread text that arrives while it is open on screen.
  // Nothing is auto-marked until a conversation is actually open (the list alone never marks).
  const openRef = useRef(open)
  openRef.current = open
  const autoReadOpenThread = useCallback(() => {
    const thread = openRef.current
    if (!thread || thread.messages.length === 0) return
    if (document.visibilityState !== 'visible') return
    if (keptUnread.current.has(thread.phone)) return
    const targets = thread.messages.filter((m) => isUnreadText(m, stateRef.current))
    if (targets.length === 0) return
    saveLocalStatus(targets, 'read')
    if (!tableId || demo) return
    writeStatuses(token, tableId, targets.map((m) => m.id), 'Read').then(
      () => setNotice(''),
      () => setNotice('Saved on this device. Baserow could not be updated, so other devices may not see it yet.'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, demo, token])

  const openUnreadKey = open ? open.phone + ':' + open.messages.map((m) => m.messageId + '=' + (state.status[m.messageId] ?? m.status)).join('|') : ''
  useEffect(() => {
    autoReadOpenThread()
  }, [openUnreadKey, autoReadOpenThread])

  // If the conversation was open while the browser tab was hidden, mark it Read once it is shown again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') autoReadOpenThread()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [autoReadOpenThread])

  // Leaving a conversation (back to the list, or switching to another one) clears its Mark Unread guard.
  const prevOpenPhone = useRef<string | null>(null)
  useEffect(() => {
    const prev = prevOpenPhone.current
    if (prev && prev !== openPhone) keptUnread.current.delete(prev)
    prevOpenPhone.current = openPhone
  }, [openPhone])

  function openThread(thread: TextThread) {
    setOpenPhone(thread.phone)
    setDraftThread(null)
    setThreadQuery('')
    setNotice('')
    window.scrollTo({ top: 0 })
  }

  function closeThread() {
    setOpenPhone(null)
    setDraftThread(null)
    setNotice('')
  }

  /** Queue an outbound text. Returns true when it was queued (or sent in Demo Mode). */
  async function sendText(target: DraftThread, body: string): Promise<boolean> {
    const messageId = newCrmMessageId()
    const optimistic: TextItem = {
      id: localId.current--,
      messageId,
      threadPhone: normalizePhone(target.phone),
      contactName: target.contactName || '',
      businessName: target.businessName || '',
      direction: 'outbound',
      body,
      sentAt: new Date().toISOString(),
      status: demo ? 'sent' : 'outbox_pending',
      source: 'crm_outbox',
      notes: MANUAL_CRM_REPLY_NOTE,
      media: [],
    }
    setLocalOut((prev) => [...prev, optimistic])
    setNotice('')
    if (demo) return true
    if (!token) {
      setLocalOut((prev) => prev.map((m) => (m.messageId === messageId ? { ...m, status: 'failed' } : m)))
      setNotice('Connect Baserow to send texts from the CRM.')
      return false
    }
    setSendingIds((s) => ({ ...s, [messageId]: true }))
    try {
      const created = await createOutboundText(token, tableId ?? TEXTS_TABLE_ID, {
        threadPhone: optimistic.threadPhone,
        contactName: optimistic.contactName,
        businessName: optimistic.businessName,
        body,
      }, messageId)
      setLocalOut((prev) => prev.map((m) => (m.messageId === messageId ? { ...created, messageId } : m)))
      onQueued?.()
      return true
    } catch (e) {
      setLocalOut((prev) => prev.map((m) => (m.messageId === messageId ? { ...m, status: 'failed' } : m)))
      setNotice(e instanceof Error ? e.message : 'Could not queue this text.')
      return false
    } finally {
      setSendingIds((s) => {
        const next = { ...s }
        delete next[messageId]
        return next
      })
    }
  }

  const searchClass =
    'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm'

  const openAutoState: 'active' | 'paused' | 'opted_out' | null = (() => {
    if (!open || !open.messages.some((m) => isCampaignSmsRow(m))) return null
    if (isThreadOptedOut(open.messages)) return 'opted_out'
    return isThreadPaused(open.messages) ? 'paused' : 'active'
  })()

  if (newOpen) {
    return (
      <NewTextForm
        onCancel={() => setNewOpen(false)}
        onStart={async (draft, body) => {
          const ok = await sendText(draft, body)
          if (ok) {
            setNewOpen(false)
            setOpenPhone(draft.phone)
            setDraftThread(draft)
            setThreadQuery('')
            window.scrollTo({ top: 0 })
          }
          return ok
        }}
      />
    )
  }

  if (open) {
    const title = threadTitle(open)
    const isNew = open.messages.length === 0
    return (
      <section className="space-y-3" data-testid="text-thread">
        <div className="flex flex-wrap items-start gap-2">
          <button
            type="button"
            onClick={closeThread}
            className="min-h-11 shrink-0 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            ← Texts
          </button>
          <div className="min-w-0 flex-1 basis-40" data-testid="text-thread-header">
            {onEditContact ? (
              <>
                <h2 className="text-lg font-bold text-white" data-testid="thread-contact-name">
                  <EditableName
                    value={open.contactName}
                    emptyLabel={open.businessName ? 'Add contact name' : 'Add name'}
                    allowEmpty
                    label={'Edit contact name for ' + formatPhone(open.phone)}
                    onSave={(name) => onEditContact(open.phone, { name })}
                  />
                  {testPhones?.has(contactPhoneKey(open.phone)) ? (
                    <span className="ml-1 align-middle">
                      <TestBadge />
                    </span>
                  ) : null}
                </h2>
                <p className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-zinc-400" data-testid="thread-business-name">
                  <span className="text-zinc-500">Business:</span>
                  <EditableName
                    value={open.businessName}
                    emptyLabel="Add business name"
                    allowEmpty
                    label={'Edit business name for ' + formatPhone(open.phone)}
                    onSave={(business) => onEditContact(open.phone, { business })}
                  />
                </p>
                <p className="truncate text-xs text-zinc-400">
                  {formatPhone(open.phone)}
                  {isNew ? ' · New conversation' : ' · ' + open.messages.length + (open.messages.length === 1 ? ' message' : ' messages')}
                </p>
              </>
            ) : (
              <>
                <h2 className="truncate text-lg font-bold text-white">{title}</h2>
                <p className="truncate text-xs text-zinc-400">
                  {[open.businessName && open.contactName ? open.contactName : '', formatPhone(open.phone)].filter(Boolean).join(' · ')}
                  {isNew ? ' · New conversation' : ' · ' + open.messages.length + (open.messages.length === 1 ? ' message' : ' messages')}
                </p>
              </>
            )}
          </div>
          <div className="ml-auto flex shrink-0 gap-1.5 sm:gap-2" data-testid="text-thread-actions">
              <StarButton
                starred={isStarred(open.phone)}
                label={title}
                showText
                onToggle={() => toggleStar(open.phone)}
              />
          {!isNew ? (
            <>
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
            </>
          ) : null}
          </div>
        </div>

        {!isNew && open.messages.length > 3 ? (
          <input
            type="search"
            value={threadQuery}
            onChange={(e) => setThreadQuery(e.target.value)}
            placeholder="Search this conversation…"
            aria-label="Search this conversation"
            className={searchClass}
          />
        ) : null}

        {notice ? <p className="text-xs text-rose-300">{notice}</p> : null}

        <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3">
          {isNew ? (
            <p className="py-6 text-center text-sm text-zinc-400">
              No texts with {formatPhone(open.phone)} yet. Type below to start the conversation.
            </p>
          ) : openMessages.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-400">No messages match your search.</p>
          ) : (
            openMessages.map((m) => (
              <Bubble
                key={m.messageId + ':' + m.id}
                msg={m}
                unread={isUnreadText(m, state)}
                sending={Boolean(sendingIds[m.messageId])}
                onOpenMedia={setLightbox}
              />
            ))
          )}
        </div>

        {/* WAR-119: manual reply is always available, even while Auto-Replying is on. */}
        {openAutoState ? (
          <p
            data-testid="texts-auto-reply-note"
            className={
              'px-1 text-[11px] ' +
              (openAutoState === 'opted_out' ? 'text-amber-200/90' : 'text-zinc-400')
            }
          >
            {openAutoState === 'opted_out'
              ? 'This lead opted out with STOP. Auto-replies will not text them; only send a manual reply if they asked to be contacted again.'
              : openAutoState === 'active'
                ? 'Auto-Replying is on for this thread. You can still reply manually below — auto-replies stay on unless you click Stop Auto-Replies.'
                : 'Auto-replies are stopped for this thread. You can reply manually below.'}
          </p>
        ) : null}
        <ReplyBar
          phone={open.phone}
          disabled={false}
          focusKey={open.phone + ':' + (openTarget?.nonce ?? '')}
          onSend={(body) =>
            sendText({ phone: open.phone, contactName: open.contactName, businessName: open.businessName }, body)
          }
        />
        {demo ? <p className="text-center text-[11px] text-zinc-500">Demo Mode: texts stay on this screen and are not sent.</p> : null}
        {lightbox ? <MediaLightbox media={lightbox} onClose={closeLightbox} /> : null}
      </section>
    )
  }

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-white">Texts</h2>
          {!demo ? (
            <div className="mt-1">
              <LiveIndicator lastUpdated={lastUpdated} />
            </div>
          ) : null}
          <p className="text-xs text-zinc-400">
            Google Voice {CRM_FROM_NUMBER} · {unreadTotal} unread
            {unreadThreads ? ' in ' + unreadThreads + (unreadThreads === 1 ? ' conversation' : ' conversations') : ''}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => {
              setNewOpen(true)
              setNotice('')
              window.scrollTo({ top: 0 })
            }}
            className="min-h-11 rounded-xl border border-emerald-400 bg-emerald-500 px-3 text-sm font-bold text-zinc-950"
          >
            + New Text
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

      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setPage(1)
        }}
        placeholder="Search name, business, phone, message…"
        aria-label="Search texts"
        className={searchClass}
      />

      {!loading && !missing && threads.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter text conversations" data-testid="texts-filters">
          {(
            [
              { id: 'all', label: 'All (' + threads.length + ')' },
              { id: 'unread', label: 'Unread (' + unreadThreads + ')' },
              { id: 'favorites', label: '★ Favorites (' + starredCount + ')' },
            ] as { id: TextsFilter; label: string }[]
          ).map((pill) => {
            const on = filter === pill.id
            const fav = pill.id === 'favorites'
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={on}
                data-testid={'texts-filter-' + pill.id}
                onClick={() => {
                  setFilter(pill.id)
                  setPage(1)
                }}
                className={
                  'min-h-11 rounded-xl border px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ' +
                  (on
                    ? fav
                      ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                      : 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : fav
                      ? 'border-zinc-800 bg-zinc-900 text-amber-200/80 hover:border-amber-400/40'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700')
                }
              >
                {pill.label}
              </button>
            )
          })}
        </div>
      ) : null}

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
            {missing && !demo
              ? 'The private Text Messages table is not set up in Baserow yet. Texts will appear here once it is.'
              : 'Texts sent to or from your Google Voice ' + CRM_FROM_NUMBER + ' will show up here as conversations. Tap + New Text to start one.'}
          </p>
        </div>
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400" data-testid="texts-empty-filter">
          {query.trim()
            ? 'No conversations match your search.'
            : filter === 'favorites'
              ? 'No favorite texts yet. Tap the ☆ star on a conversation to add it here.'
              : filter === 'unread'
                ? 'No unread conversations.'
                : 'No conversations match your search.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {pageList.map((t) => {
            const title = threadTitle(t)
            const preview =
              (t.last.direction === 'outbound' ? 'You: ' : '') +
              (t.last.media && t.last.media.length
                ? mediaPreview(t.last.body, t.last.media.length)
                : (t.last.body || '(no text)').replace(/\s+/g, ' '))
            return (
              <li key={t.phone}>
                <div
                  data-testid="text-thread-row"
                  className={
                    'flex w-full items-stretch gap-1.5 rounded-2xl border ' +
                    (t.unread ? 'border-sky-400/50 bg-sky-500/5' : 'border-zinc-800 bg-zinc-900')
                  }
                >
                <button
                  type="button"
                  onClick={() => openThread(t)}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left"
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
                <div className="flex shrink-0 items-center pr-2">
                  <StarButton starred={isStarred(t.phone)} label={title} onToggle={() => toggleStar(t.phone)} />
                </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!loading && !missing && list.length > 0 ? (
        <nav className="flex items-center justify-between gap-3" aria-label="Texts pages">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => {
              setPage(Math.max(1, currentPage - 1))
              window.scrollTo({ top: 0 })
            }}
            className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
          >
            Previous
          </button>
          <p className="text-center text-sm text-zinc-400">
            Showing {pageStart}–{pageEnd} of {list.length} · Page {currentPage} of {pageCount}
          </p>
          <button
            type="button"
            disabled={currentPage >= pageCount}
            onClick={() => {
              setPage(Math.min(pageCount, currentPage + 1))
              window.scrollTo({ top: 0 })
            }}
            className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      ) : null}
      {demo && threads.length ? (
        <p className="text-center text-[11px] text-zinc-500">Demo Mode shows fictional sample conversations only.</p>
      ) : null}
      {lightbox ? <MediaLightbox media={lightbox} onClose={closeLightbox} /> : null}
    </section>
  )
}
