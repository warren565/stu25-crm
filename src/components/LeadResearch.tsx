import { useEffect, useRef } from 'react'
import {
  formatRating,
  googleReviewsHref,
  researchCity,
  yelpReviewsHref,
  type ResearchLead,
} from '../lib/websiteResearch'

const SEVERITY_TONE: Record<string, string> = {
  critical: 'border-rose-400/60 bg-rose-500/20 text-rose-100',
  high: 'border-orange-400/60 bg-orange-500/20 text-orange-100',
  medium: 'border-amber-400/50 bg-amber-400/15 text-amber-100',
}

const ACTIVITY_TONE: Record<string, string> = {
  high: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100',
  medium: 'border-sky-400/50 bg-sky-500/15 text-sky-100',
  low: 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200',
}

export function SeverityPill({ severity }: { severity: string }) {
  const tone = SEVERITY_TONE[severity.toLowerCase()] ?? 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200'
  return (
    <span
      data-testid="issue-severity"
      data-severity={severity}
      className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ' + tone}
    >
      {severity}
    </span>
  )
}

export function ActivityPill({ tier, score }: { tier: string; score?: number }) {
  const tone = ACTIVITY_TONE[tier.toLowerCase()] ?? 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200'
  return (
    <span
      data-testid="social-activity-tier"
      className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ' + tone}
    >
      Social: {tier}
      {typeof score === 'number' ? ' (' + score + ')' : ''}
    </span>
  )
}

/** Small badge for lead cards: "Website issue · Critical". */
export function IssueBadge({ item }: { item: ResearchLead }) {
  if (!item.r) return null
  const sev = (item.s || '').toLowerCase()
  const tone = SEVERITY_TONE[sev] ?? 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200'
  return (
    <span
      data-testid="website-issue-badge"
      className={'inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide ' + tone}
      title={item.i || 'Verified website issue'}
    >
      ⚠ Website issue{item.s ? ' · ' + item.s : ''}
    </span>
  )
}

const linkBtn =
  'inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold '

/** Exact website / database issue found by the Dec 23, 2026 website audit. */
export function WebsiteIssueBox({ item, prominent = false }: { item: ResearchLead; prominent?: boolean }) {
  if (!item.r) return null
  return (
    <div
      data-testid="website-issue-box"
      className={
        'mt-3 rounded-2xl border p-3 ' +
        (prominent ? 'border-rose-400/50 bg-rose-500/10' : 'border-zinc-700/80 bg-zinc-950/60')
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-zinc-300">Website / Database Issue</span>
        {item.s ? <SeverityPill severity={item.s} /> : null}
        {item.at ? <ActivityPill tier={item.at} score={item.as} /> : null}
      </div>
      {item.i ? <p className="mt-2 text-sm font-semibold text-white">{item.i}</p> : null}
      {item.t ? <p className="mt-1 text-sm text-zinc-200">{item.t}</p> : null}
      {item.e ? (
        <p className="mt-1 break-words text-xs text-zinc-400">
          <span className="font-semibold text-zinc-300">Evidence: </span>
          {item.e}
        </p>
      ) : null}
      {item.w || item.ig || item.fb ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {item.w ? (
            <a
              href={item.w}
              target="_blank"
              rel="noreferrer"
              className={linkBtn + 'border-zinc-700 text-zinc-100'}
              title={item.w}
            >
              Audited site{item.d ? ': ' + item.d : ''}
            </a>
          ) : null}
          {item.ig ? (
            <a href={item.ig} target="_blank" rel="noreferrer" className={linkBtn + 'border-pink-400/40 bg-pink-500/10 text-pink-100'}>
              Instagram
            </a>
          ) : null}
          {item.fb ? (
            <a href={item.fb} target="_blank" rel="noreferrer" className={linkBtn + 'border-blue-400/40 bg-blue-500/10 text-blue-100'}>
              Facebook
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Google + Yelp review cross-reference row with one-tap links. */
export function ReviewsCrossRef({
  name,
  item,
  city,
}: {
  name: string
  item: ResearchLead | null
  city?: string
}) {
  const c = city || researchCity(item)
  const gHref = googleReviewsHref(name, c)
  const yHref = yelpReviewsHref(name, c, item?.yu)
  const gRating = item?.gr
  const gCount = item?.gc
  const googleText =
    gRating != null
      ? 'Google ★ ' + formatRating(gRating) + (gCount != null ? ' (' + gCount.toLocaleString() + ')' : '')
      : gCount != null
        ? 'Google · ' + gCount.toLocaleString() + '+ reviews'
        : 'Google Reviews'
  const yelpText = item?.yu ? 'Yelp page' : 'Yelp Reviews'
  return (
    <div className="mt-3" data-testid="reviews-crossref">
      <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Reviews Cross-Reference</p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <a
          href={gHref}
          target="_blank"
          rel="noreferrer"
          data-testid="google-reviews-link"
          data-has-rating={gRating != null || gCount != null ? 'yes' : 'no'}
          title={'Open ' + name + ' on Google Maps / Google Reviews'}
          className={linkBtn + 'gap-1 border-sky-400/40 bg-sky-500/10 text-sky-100'}
        >
          {googleText} <span aria-hidden="true">↗</span>
        </a>
        <a
          href={yHref}
          target="_blank"
          rel="noreferrer"
          data-testid="yelp-reviews-link"
          title={item?.yu ? 'Open ' + name + ' on Yelp' : 'Search ' + name + ' on Yelp (' + c + ', NV)'}
          className={linkBtn + 'gap-1 border-red-400/40 bg-red-500/10 text-red-100'}
        >
          {yelpText} <span aria-hidden="true">↗</span>
        </a>
        {item?.yl && !item.yu ? (
          <span className="inline-flex min-h-11 items-center text-xs text-zinc-400" title="The business website links to its Yelp profile">
            Yelp profile linked on site
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** Bold exclamation-mark glyph used inside the red circle button and the modal header. */
function ExclamationGlyph({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M10.7 3.2a1.3 1.3 0 0 1 2.6 0l-.5 11.2a.8.8 0 0 1-1.6 0L10.7 3.2Z" />
      <circle cx="12" cy="19" r="1.7" />
    </svg>
  )
}

/** Prominent red "!" button shown next to the business name when the audit found active website issues. */
export function WebsiteIssueIconButton({
  name,
  onClick,
  pulse = false,
}: {
  name: string
  onClick: () => void
  /** Searching: add a soft pulsing ring so the button stands out and is easy to tap. */
  pulse?: boolean
}) {
  return (
    <button
      type="button"
      data-testid="website-issue-icon"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      aria-label={'View website issues for ' + name}
      aria-haspopup="dialog"
      title="Active website issue — tap to view"
      className={
        'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-md shadow-red-900/40 ring-2 ring-red-400/60 transition hover:bg-red-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-red-300 active:scale-95 ' +
        (pulse ? 'animate-pulse ring-4 ring-red-400/50' : '')
      }
    >
      <ExclamationGlyph className="h-6 w-6" />
    </button>
  )
}

/** Popup listing a company's exact website issues from the website audit. Closes on backdrop, X, or Escape. */
export function WebsiteIssuesModal({
  name,
  phone,
  item,
  onClose,
}: {
  name: string
  phone: string
  item: ResearchLead
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose])
  const titleId = 'website-issues-title'
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 md:items-center"
      data-testid="website-issues-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="website-issues-modal"
        className="max-h-[88svh] w-full max-w-lg overflow-y-auto rounded-3xl border border-red-500/40 bg-zinc-900 p-5 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-600 text-white" aria-hidden="true">
              <ExclamationGlyph className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-red-300">Active Website Issues</p>
              <h2 id={titleId} className="break-words text-lg font-semibold text-white" data-testid="website-issues-company">
                {name}
              </h2>
              <p className="text-sm text-zinc-400" data-testid="website-issues-phone">
                {phone || (item.p ? '(' + item.p.slice(0, 3) + ') ' + item.p.slice(3, 6) + '-' + item.p.slice(6) : 'No phone on file')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {item.s ? <SeverityPill severity={item.s} /> : null}
                {item.at ? <ActivityPill tier={item.at} score={item.as} /> : null}
              </div>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close website issues"
            data-testid="website-issues-close"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-zinc-700 text-xl font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            ×
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-rose-400/50 bg-rose-500/10 p-3" data-testid="website-issues-problem">
          <p className="text-xs font-bold uppercase tracking-wide text-zinc-300">Website Problem / Database Issue</p>
          {item.i ? <p className="mt-2 text-sm font-semibold text-white">{item.i}</p> : null}
          {item.t ? <p className="mt-1 text-sm text-zinc-200">{item.t}</p> : null}
          {!item.i && !item.t ? <p className="mt-2 text-sm text-zinc-300">Verified website issue found in the audit.</p> : null}
        </div>

        {item.e ? (
          <div className="mt-3 rounded-2xl border border-zinc-700/80 bg-zinc-950/60 p-3" data-testid="website-issues-evidence">
            <p className="text-xs font-bold uppercase tracking-wide text-zinc-300">Audit Evidence</p>
            <p className="mt-1 break-words text-sm text-zinc-200">{item.e}</p>
          </div>
        ) : null}

        {item.w || item.ig || item.fb ? (
          <div className="mt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Website &amp; Social</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {item.w ? (
                <a
                  href={item.w}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="website-issues-site-link"
                  className={linkBtn + 'border-zinc-700 text-zinc-100'}
                  title={item.w}
                >
                  Audited website{item.d ? ': ' + item.d : ''} ↗
                </a>
              ) : null}
              {item.ig ? (
                <a href={item.ig} target="_blank" rel="noreferrer" className={linkBtn + 'border-pink-400/40 bg-pink-500/10 text-pink-100'}>
                  Instagram ↗
                </a>
              ) : null}
              {item.fb ? (
                <a href={item.fb} target="_blank" rel="noreferrer" className={linkBtn + 'border-blue-400/40 bg-blue-500/10 text-blue-100'}>
                  Facebook ↗
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        <ReviewsCrossRef name={name} item={item} />
      </div>
    </div>
  )
}
