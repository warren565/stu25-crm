import { useEffect, useRef, useState } from 'react'
import { BASEROW_APP_URL } from '../types'
import { BrandMark } from './BrandMark'
import { NotificationBell } from './NotificationBell'
import type { ComponentProps } from 'react'

export const STU25_SITE_URL = 'https://warren565.github.io/stu25/'

function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.contentEditable = 'true'
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.left = '0'
  ta.style.width = '1px'
  ta.style.height = '1px'
  ta.style.padding = '0'
  ta.style.border = 'none'
  ta.style.outline = 'none'
  ta.style.boxShadow = 'none'
  ta.style.background = 'transparent'
  ta.style.fontSize = '16px'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  const selection = window.getSelection()
  const saved = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
  ta.focus()
  ta.select()
  const range = document.createRange()
  range.selectNodeContents(ta)
  if (selection) {
    selection.removeAllRanges()
    selection.addRange(range)
  }
  ta.setSelectionRange(0, text.length)
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(ta)
  if (selection) {
    selection.removeAllRanges()
    if (saved) selection.addRange(saved)
  }
  return ok
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to execCommand (iOS Safari / Home Screen web app quirks)
  }
  return fallbackCopy(text)
}

function HomeCopyButton({ compact = false }: { compact?: boolean } = {}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | null>(null)
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current)
  }, [])
  const onClick = async () => {
    const ok = await copyText(STU25_SITE_URL)
    setState(ok ? 'copied' : 'failed')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 2000)
  }
  const label = `Copy Stu 25 website URL (${STU25_SITE_URL})`
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => void onClick()}
        title={label}
        aria-label={label}
        data-testid="home-copy-site-url"
        className={`inline-flex ${compact ? 'h-9 w-9 rounded-lg' : 'h-11 w-11 rounded-xl'} items-center justify-center border transition-colors ${
          state === 'copied'
            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
            : state === 'failed'
              ? 'border-rose-400/60 bg-rose-500/15 text-rose-200'
              : 'border-zinc-700 text-zinc-200 hover:border-emerald-400/50 hover:text-emerald-200'
        }`}
      >
        {state === 'copied' ? (
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <path d="M5 12.5 10 17.5 19 7" />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
          </svg>
        )}
      </button>
      {state !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          data-testid="home-copy-toast"
          className={`absolute right-0 top-full z-40 mt-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold shadow-lg ${
            state === 'copied'
              ? 'border-emerald-400/60 bg-emerald-950 text-emerald-200'
              : 'border-rose-400/60 bg-rose-950 text-rose-200'
          }`}
        >
          {state === 'copied' ? `✓ Copied! ${STU25_SITE_URL}` : 'Copy failed — long-press to copy the URL'}
        </div>
      )}
    </div>
  )
}


type Props = {
  demo: boolean
  lastSyncLabel: string
  loading: boolean
  hideTest: boolean
  silentRefresh?: boolean
  onRefresh: () => void
  onToggleHideTest: () => void
  onDisconnect: () => void
  /** Link / service request bell (top-right). */
  bell?: Omit<ComponentProps<typeof NotificationBell>, 'variant'>
}

export function Header({
  demo,
  lastSyncLabel,
  loading,
  hideTest,
  silentRefresh = false,
  onRefresh,
  onToggleHideTest,
  onDisconnect,
  bell,
}: Props) {
  const disconnectLabel = demo ? 'Exit Demo' : 'Disconnect / Clear Token'
  const syncLine = demo ? 'Demo Mode · fictional sample data' : `Last sync ${lastSyncLabel}`
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur" data-testid="crm-header">
      {/* Mobile (< 640px): 3 compact rows — brand + actions, one-line sync stamp, one-row button bar. */}
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-1.5 px-3 py-2 sm:hidden" data-testid="crm-header-mobile">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <BrandMark className="h-8 w-8 shrink-0 drop-shadow-[0_2px_10px_rgba(16,185,129,0.25)]" />
            <div className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap" data-testid="mobile-brand-line">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-400">Stu 25</span>
              <h1 className="whitespace-nowrap text-[13px] font-semibold text-white min-[360px]:text-[14px]">CRM + Daily Calendar</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onDisconnect}
              title={disconnectLabel}
              aria-label={disconnectLabel}
              data-testid="mobile-disconnect"
              className="inline-flex h-9 min-w-9 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-zinc-700 px-2 text-xs font-semibold text-zinc-200"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                <circle cx="8" cy="15" r="4" />
                <path d="m10.8 12.2 8.2-8.2" />
                <path d="m16 7 2.5 2.5" />
                <path d="m14 9 2 2" />
              </svg>
              <span className="hidden min-[430px]:inline">{demo ? 'Exit' : 'Disconnect'}</span>
            </button>
            <HomeCopyButton compact />
            {bell ? <NotificationBell {...bell} variant="mobile" /> : null}
          </div>
        </div>

        <p
          className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[11px] leading-4 text-zinc-400"
          data-testid="mobile-sync-line"
        >
          {silentRefresh ? (
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
          ) : null}
          <span className="truncate">{syncLine}</span>
          {silentRefresh ? (
            <span
              data-testid="silent-refresh-indicator-mobile"
              title="Live data silently refreshes every 10 seconds while this tab is visible"
              className="shrink-0 font-semibold text-emerald-300/80"
            >
              · 10s
            </span>
          ) : null}
        </p>

        <div className="grid grid-cols-3 gap-1.5" data-testid="mobile-action-bar">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || demo}
            className="inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={onToggleHideTest}
            className={`inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              hideTest ? 'border-amber-400/50 bg-amber-400/15 text-amber-200' : 'border-zinc-700 text-zinc-200'
            }`}
          >
            Hide Test {hideTest ? 'On' : 'Off'}
          </button>
          <a
            href={BASEROW_APP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-200"
          >
            Baserow ↗
          </a>
        </div>
      </div>

      {/* Desktop / tablet (>= 640px): original layout. */}
      <div className="mx-auto hidden w-full max-w-6xl flex-col gap-3 px-4 py-3 sm:flex" data-testid="crm-header-desktop">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <BrandMark className="mt-0.5 h-10 w-10 shrink-0 drop-shadow-[0_2px_10px_rgba(16,185,129,0.25)] sm:h-11 sm:w-11" />
            <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-400">Stu 25</p>
            <h1 className="text-lg font-semibold text-white">CRM + Daily Calendar</h1>
            <p className="text-xs text-zinc-400">{syncLine}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-start gap-2">
            <button
              type="button"
              onClick={onDisconnect}
              className="min-h-11 shrink-0 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-200"
            >
              {disconnectLabel}
            </button>
            <HomeCopyButton />
            {bell ? <NotificationBell {...bell} variant="desktop" /> : null}
          </div>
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
          {silentRefresh ? (
            <span
              data-testid="silent-refresh-indicator"
              title="Live data silently refreshes every 10 seconds while this tab is visible (paused while you edit a field)"
              aria-label="Auto-refresh every 10 seconds is active"
              className="inline-flex min-h-11 items-center gap-1 px-1 text-[11px] font-semibold text-emerald-300/80"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
              10s
            </span>
          ) : null}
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
