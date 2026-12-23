import { useEffect, useRef, useState } from 'react'
import { CRM_FROM_NUMBER, formatPhone } from '../lib/texts'

/**
 * WAR-119: always-available manual reply composer for Calls -> Auto Replies threads.
 * Stays enabled while the thread is Auto-Replying; sending a manual reply never pauses auto-replies.
 */
export function ManualReplyComposer({
  phone,
  threadKey,
  status,
  optedOut,
  demo,
  onSend,
}: {
  phone: string
  threadKey: string
  status: 'active' | 'paused' | 'opted_out'
  optedOut: boolean
  demo: boolean
  onSend?: (body: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setDraft('')
    setFeedback(null)
  }, [threadKey])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 140) + 'px'
  }, [draft])

  async function submit() {
    const body = draft.trim()
    if (!body || busy || !onSend) return
    setBusy(true)
    setFeedback(null)
    let ok = false
    try {
      ok = await onSend(body)
    } catch (e) {
      setFeedback({ kind: 'err', text: e instanceof Error ? e.message : 'Could not queue this text.' })
    }
    setBusy(false)
    if (ok) {
      setDraft('')
      setFeedback({
        kind: 'ok',
        text: demo
          ? 'Demo Mode: manual reply added on this screen only (not sent).'
          : 'Manual reply queued from ' + CRM_FROM_NUMBER + '. Auto-replies stay ' + (status === 'active' ? 'on' : 'as they were') + ' for this thread.',
      })
    } else if (!feedback) {
      setFeedback({ kind: 'err', text: 'Could not queue this text.' })
    }
  }

  return (
    <div
      data-testid="auto-reply-manual-composer"
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 border-t border-zinc-800 bg-zinc-900/95 px-3 py-2.5 backdrop-blur md:bottom-0"
    >
      {optedOut ? (
        <p data-testid="manual-composer-optout-note" className="mb-1.5 px-1 text-[11px] text-amber-200/90">
          This lead opted out with STOP. Auto-replies will not text them; only send a manual reply if they asked to be contacted again.
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          data-testid="auto-reply-manual-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 768px)').matches) {
              e.preventDefault()
              void submit()
            }
          }}
          rows={1}
          placeholder={'Reply manually to ' + formatPhone(phone) + '…'}
          aria-label="Manual reply text"
          className="max-h-[140px] min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-[16px] leading-snug text-zinc-100 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-emerald-400/40"
        />
        <button
          type="button"
          data-testid="auto-reply-manual-send"
          onClick={() => void submit()}
          disabled={!draft.trim() || busy || !onSend}
          aria-label="Send manual reply"
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-emerald-400 bg-emerald-500 px-4 text-sm font-bold text-zinc-950 disabled:opacity-40"
        >
          {busy ? 'Sending…' : 'Send'}
        </button>
      </div>
      <p className="mt-1 px-1 text-[11px] text-zinc-500">
        Sends from {CRM_FROM_NUMBER}
        {status === 'active' ? ' · Auto-Replying stays on unless you click Stop Auto-Replies' : ''}
        {demo ? ' · Demo Mode: not sent' : ''}
      </p>
      {feedback ? (
        <p
          role="status"
          data-testid="auto-reply-manual-feedback"
          className={'mt-1 px-1 text-[11px] font-medium ' + (feedback.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300')}
        >
          {feedback.text}
        </p>
      ) : null}
    </div>
  )
}
