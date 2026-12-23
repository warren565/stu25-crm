import { useEffect, useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { matchesQuery } from '../lib/fields'
import { useWebsiteResearch } from '../lib/websiteResearch'
import { buildEngagedCalls, formatDur, type EngagedAgent, type EngagedCall } from '../lib/engagedCalls'
import { formatPhoneDisplay } from './RecordingsView'
import { CallButton, EmptyState, SearchField, TextButton } from '../components/ui'
import type { BaserowRow } from '../types'
import type { EngagedFocus } from '../lib/linkNotifications'

type Props = {
  recordings: BaserowRow[]
  leads: BaserowRow[]
  excludeTest?: boolean
  demo?: boolean
  lastUpdated?: Date | null
  onRefresh?: () => void
  /** Notification bell jump: filter to this call and open its review (audio + transcript). */
  focus?: EngagedFocus | null
}

export const ENGAGED_POLL_SEC = 20

type AudioMode = 'ready' | 'all'
type SortMode = 'newest' | 'longest'

function timeLabel(ms: number | null): string {
  if (ms == null) return '—'
  return formatTimestamp(new Date(ms).toISOString())
}

function clockLabel(d: Date | null): string {
  if (!d) return 'waiting…'
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
}

function websiteHref(url: string): string {
  return /^https?:\/\//i.test(url) ? url : 'https://' + url
}

function AgentBadge({ agent }: { agent: EngagedAgent }) {
  const tone = agent === 'War' ? 'border-amber-400/50 bg-amber-500/15 text-amber-200' : 'border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-200'
  return (
    <span data-testid="engaged-agent" className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ' + tone}>
      {agent}
    </span>
  )
}

function AudioBadge({ call }: { call: EngagedCall }) {
  if (call.audio === 'ready') {
    return (
      <span className="inline-flex rounded-full border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
        Audio ready
      </span>
    )
  }
  if (call.audio === 'uploading') {
    return (
      <span className="inline-flex rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
        Audio uploading to Drive…
      </span>
    )
  }
  return (
    <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">
      No audio yet
    </span>
  )
}

function AudioPlayer({ call }: { call: EngagedCall }) {
  const [showEmbed, setShowEmbed] = useState(true)
  const src = call.source
  if (src.kind === 'drive') {
    return (
      <div className="mt-3" data-testid="engaged-drive-player">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={src.open}
            target="_blank"
            rel="noreferrer"
            data-testid="engaged-play-drive"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
          >
            <span aria-hidden="true">{'▶'}</span>
            Play in Drive
          </a>
          <button
            type="button"
            aria-expanded={showEmbed}
            onClick={() => setShowEmbed((v) => !v)}
            data-testid="engaged-embed-toggle"
            className="inline-flex min-h-11 items-center rounded-xl border border-zinc-600 bg-zinc-800 px-3 text-sm font-semibold text-zinc-100"
          >
            {showEmbed ? 'Hide embedded player' : 'Show embedded player'}
          </button>
        </div>
        {showEmbed ? (
          <>
            <iframe
              src={src.src}
              title={'Recording: ' + call.business}
              loading="lazy"
              allow="autoplay"
              className="mt-2 h-[120px] w-full max-w-xl rounded-xl border border-zinc-700 bg-zinc-950"
            />
            <p className="mt-1 text-xs text-zinc-500">
              These Drive recordings are private to the Stu 25 Google account. If the embedded player asks you to sign in or allow cookies, use Play in Drive.
            </p>
          </>
        ) : null}
      </div>
    )
  }
  if (src.kind === 'audio') {
    return (
      <div className="mt-3" data-testid="engaged-audio-player">
        <audio controls preload="metadata" src={src.src} className="w-full max-w-xl" />
        <p className="mt-1 text-xs text-zinc-500">
          <a href={src.open} target="_blank" rel="noreferrer" className="text-sky-300/90 underline underline-offset-2">
            Open recording
          </a>
        </p>
      </div>
    )
  }
  return (
    <p className="mt-3 rounded-xl border border-dashed border-zinc-700 px-3 py-2 text-sm text-zinc-400" data-testid="engaged-no-audio">
      {src.kind === 'local' ? 'Recording saved — waiting for the Google Drive upload to finish.' : 'No recording uploaded for this call yet.'}
    </p>
  )
}

function EngagedCard({ call, demo, defaultOpen = false }: { call: EngagedCall; demo: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => {
    if (defaultOpen) setOpen(true)
  }, [defaultOpen])
  const phoneLabel = formatPhoneDisplay(call.phone)
  const smsHref = 'sms:' + call.phone.replace(/[^\d+]/g, '')
  return (
    <article className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid="engaged-card" data-agent={call.agent} data-recording-id={call.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-white">{call.business}</h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            {timeLabel(call.timeMs)}
            {call.category ? ' · ' + call.category : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <AgentBadge agent={call.agent} />
          <span className="inline-flex rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200" data-testid="engaged-duration">
            {formatDur(call.seconds)}
          </span>
          <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">{call.outcome}</span>
          <AudioBadge call={call} />
          {call.isTest ? (
            <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-400">Test</span>
          ) : null}
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2" data-testid="engaged-problem">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
          Diagnosed business problem{call.problemSource ? ' · ' + call.problemSource : ''}
          {call.severity ? ' · ' + call.severity : ''}
        </p>
        <p className="mt-0.5 text-sm leading-5 text-amber-50">{call.problem || 'No specific issue logged yet'}</p>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2" data-testid="engaged-contact">
        <div className="flex min-w-0 gap-2">
          <dt className="shrink-0 text-zinc-500">Phone</dt>
          <dd className="min-w-0 break-words text-zinc-100">{phoneLabel || '—'}</dd>
        </div>
        <div className="flex min-w-0 gap-2">
          <dt className="shrink-0 text-zinc-500">Email</dt>
          <dd className="min-w-0 break-all text-zinc-100">
            {call.email ? (
              <a href={'mailto:' + call.email} className="text-sky-300 underline underline-offset-2">
                {call.email}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className="flex min-w-0 gap-2">
          <dt className="shrink-0 text-zinc-500">Website</dt>
          <dd className="min-w-0 break-all text-zinc-100">
            {call.website ? (
              <a href={websiteHref(call.website)} target="_blank" rel="noreferrer" className="text-sky-300 underline underline-offset-2">
                {call.website.replace(/^https?:\/\//i, '')}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        {call.instagram ? (
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-zinc-500">Instagram</dt>
            <dd className="min-w-0 break-all text-zinc-100">{call.instagram}</dd>
          </div>
        ) : null}
        {call.address ? (
          <div className="flex min-w-0 gap-2 sm:col-span-2">
            <dt className="shrink-0 text-zinc-500">Address</dt>
            <dd className="min-w-0 break-words text-zinc-100">{call.address}</dd>
          </div>
        ) : null}
      </dl>

      <AudioPlayer call={call} />

      <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="engaged-actions">
        <CallButton phone={call.phone} />
        {demo ? (
          call.phone ? (
            <a
              href={smsHref}
              data-testid="engaged-sms-fallback"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
            >
              Text
            </a>
          ) : null
        ) : (
          <TextButton phone={call.phone} businessName={call.business} />
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          data-testid="engaged-review-toggle"
          className="inline-flex min-h-11 items-center rounded-xl border border-zinc-600 bg-zinc-800 px-3 text-sm font-semibold text-zinc-100"
        >
          {open ? 'Hide review' : 'View Lead / Review'}
        </button>
      </div>

      {open ? (
        <div className="mt-3 space-y-3 rounded-xl border border-zinc-700 bg-zinc-950/60 p-3 text-sm" data-testid="engaged-review">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Lead notes</p>
            <p className="mt-0.5 whitespace-pre-wrap leading-5 text-zinc-200">
              {call.lead ? call.leadNotes || 'No notes on the lead record.' : 'No matching Las Vegas Leads record found for this call.'}
            </p>
          </div>
          {call.lead ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
              {call.lead['War_Status'] ? <span>War status: {String(call.lead['War_Status'])}</span> : null}
              {call.lead['Kelly_Status'] ? <span>Kelly status: {String(call.lead['Kelly_Status'])}</span> : null}
            </div>
          ) : null}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Transcript / call summary</p>
            {call.transcript ? (
              <div className="mt-1 space-y-1 leading-5 text-zinc-200">
                {call.transcript.split(/\s*\|\s*/).map((line, i) => (
                  <p key={i} className="break-words">
                    {line}
                  </p>
                ))}
              </div>
            ) : (
              <p className="mt-0.5 leading-5 text-zinc-300">{call.summary || 'No transcript saved for this call.'}</p>
            )}
          </div>
        </div>
      ) : null}
    </article>
  )
}

export function EngagedCallsSection({ recordings, leads, excludeTest = true, demo = false, lastUpdated = null, onRefresh, focus = null }: Props) {
  const { index: research } = useWebsiteResearch()
  const [agent, setAgent] = useState<'all' | EngagedAgent>('all')
  const [audioMode, setAudioMode] = useState<AudioMode>('ready')
  const [sort, setSort] = useState<SortMode>('newest')
  const [query, setQuery] = useState('')
  const [showOther, setShowOther] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(() => lastUpdated ?? new Date())
  const [refreshing, setRefreshing] = useState(false)
  const [focusId, setFocusId] = useState<number | null>(null)
  useEffect(() => {
    if (!focus) return
    setAudioMode('all')
    setAgent('all')
    setQuery(focus.business || '')
    setFocusId(focus.recordingRowId)
    window.setTimeout(() => {
      const el = focus.recordingRowId != null ? document.querySelector('[data-recording-id="' + focus.recordingRowId + '"]') : null
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 250)
  }, [focus])

  useEffect(() => {
    if (lastUpdated) setCheckedAt(lastUpdated)
  }, [lastUpdated])

  // Real-time: re-check Baserow (Call Recordings 1398839 + Las Vegas Leads 1398836) every 20s while open.
  useEffect(() => {
    if (demo) {
      setCheckedAt(new Date())
      const id = window.setInterval(() => setCheckedAt(new Date()), ENGAGED_POLL_SEC * 1000)
      return () => window.clearInterval(id)
    }
    if (!onRefresh) return
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      onRefresh()
      setCheckedAt(new Date())
    }, ENGAGED_POLL_SEC * 1000)
    return () => window.clearInterval(id)
  }, [demo, onRefresh])

  function manualRefresh() {
    setRefreshing(true)
    if (!demo && onRefresh) onRefresh()
    window.setTimeout(() => {
      setCheckedAt(new Date())
      setRefreshing(false)
    }, 600)
  }

  const conversations = useMemo(
    () => buildEngagedCalls({ recordings, leads, research, excludeTest }),
    [recordings, leads, research, excludeTest],
  )
  const focusedMissing =
    focusId != null &&
    !buildEngagedCalls({ recordings, leads, research, excludeTest, includeNonConversations: true }).some((c) => c.id === focusId)
  const withOthers = useMemo(
    () =>
      showOther || focusedMissing
        ? buildEngagedCalls({ recordings, leads, research, excludeTest, includeNonConversations: true, includeRowId: focusId })
        : conversations,
    [showOther, focusedMissing, focusId, conversations, recordings, leads, research, excludeTest],
  )

  const readyCount = withOthers.filter((c) => c.audio === 'ready').length
  const byAudio = audioMode === 'ready' ? withOthers.filter((c) => c.audio === 'ready') : withOthers
  const agentCounts = {
    all: byAudio.length,
    War: byAudio.filter((c) => c.agent === 'War').length,
    Kelly: byAudio.filter((c) => c.agent === 'Kelly').length,
  }
  const shown = byAudio
    .filter((c) => agent === 'all' || c.agent === agent)
    .filter((c) => matchesQuery([c.business, c.phone, formatPhoneDisplay(c.phone), c.problem, c.category, c.email, c.website], query))
    .sort((a, b) => {
      if (sort === 'longest') return b.seconds - a.seconds || b.id - a.id
      return (b.timeMs ?? 0) - (a.timeMs ?? 0) || b.id - a.id
    })

  const pill = (active: boolean) =>
    'inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold ' +
    (active ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100' : 'border-zinc-700 bg-zinc-900 text-zinc-300')

  return (
    <div className="space-y-3" data-testid="engaged-calls-section">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-white">45s+ Conversations — War &amp; Kelly</h3>
          <p className="text-sm text-zinc-400">
            Calls where a prospect talked with War or Kelly for longer than 45 seconds. Play the Drive audio right here, review the business and its problem, then call or text.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="engaged-live-status"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300"
          >
            <span className={'h-1.5 w-1.5 rounded-full bg-emerald-400' + (demo ? '' : ' animate-pulse')} aria-hidden="true" />
            {demo ? 'Demo' : 'Live'} · auto-updating every {ENGAGED_POLL_SEC}s · Last checked {clockLabel(checkedAt)}
          </span>
          <button
            type="button"
            onClick={manualRefresh}
            data-testid="engaged-refresh"
            className="inline-flex min-h-9 items-center rounded-lg border border-zinc-600 bg-zinc-800 px-3 text-xs font-semibold text-zinc-100"
          >
            {refreshing ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-2" data-testid="engaged-filters">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by agent">
          {(['all', 'War', 'Kelly'] as const).map((a) => (
            <button key={a} type="button" onClick={() => setAgent(a)} aria-pressed={agent === a} data-testid={'engaged-agent-' + a} className={pill(agent === a)}>
              {a === 'all' ? 'All' : a} ({agentCounts[a]})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Audio filter">
          <button type="button" onClick={() => setAudioMode('ready')} aria-pressed={audioMode === 'ready'} data-testid="engaged-audio-ready" className={pill(audioMode === 'ready')}>
            Audio Ready ({readyCount})
          </button>
          <button type="button" onClick={() => setAudioMode('all')} aria-pressed={audioMode === 'all'} data-testid="engaged-audio-all" className={pill(audioMode === 'all')}>
            All 45s+ ({withOthers.length})
          </button>
        </div>
        <label className="flex min-h-9 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950/70 px-2 text-xs font-semibold text-zinc-300">
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            aria-label="Sort 45s+ conversations"
            data-testid="engaged-sort"
            className="h-8 cursor-pointer bg-transparent text-xs font-semibold text-zinc-100 outline-none [color-scheme:dark]"
          >
            <option value="newest">Newest first</option>
            <option value="longest">Longest first</option>
          </select>
        </label>
        <label className="flex min-h-9 cursor-pointer items-center gap-1.5 px-1 text-xs text-zinc-400">
          <input type="checkbox" checked={showOther} onChange={(e) => setShowOther(e.target.checked)} data-testid="engaged-show-other" className="h-4 w-4 accent-emerald-500" />
          Include voicemail / phone-menu / non-human calls over 45s
        </label>
        <div className="min-w-[12rem] flex-1">
          <SearchField value={query} onChange={setQuery} placeholder="Search business, phone, or issue" />
        </div>
      </div>

      <p className="text-xs text-zinc-500" data-testid="engaged-count">
        Showing {shown.length} call{shown.length === 1 ? '' : 's'}
      </p>

      {shown.length === 0 ? (
        <EmptyState title="No 45s+ conversations match" detail="Try All 45s+, another agent, or clear the search." />
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {shown.map((c) => (
            <EngagedCard key={c.id} call={c} demo={demo} defaultOpen={focusId != null && c.id === focusId} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Count for the sub-nav badge: conversations over 45s (audio ready or not). */
export function countEngagedCalls(recordings: BaserowRow[], leads: BaserowRow[], excludeTest: boolean): number {
  return buildEngagedCalls({ recordings, leads, research: null, excludeTest }).length
}
