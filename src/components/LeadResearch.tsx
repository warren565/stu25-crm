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
