import { useCallback, useMemo, useState } from 'react'
import { field, hasInstagram, hasWebsite as rowHasWebsite, leadInstagram, leadWebsite, matchesQuery } from '../lib/fields'
import { instagramHref, websiteHref } from '../lib/links'
import type { BaserowRow } from '../types'
import { EditableName } from '../components/EditableName'
import {
  displayBusiness,
  type BusinessEditHandler,
  type BusinessOverrides,
} from '../components/BusinessName'
import type { ContactMap } from '../lib/contacts'
import { CallButton, TextButton, Card, EmptyState, SearchField, SelectField, StatusBadge, ToggleChip } from '../components/ui'
import { isBadLead, leadPhoneKey, type BadLeadState } from '../lib/badLeads'
import {
  findResearch,
  matchesLeadSearch,
  phone10,
  useWebsiteResearch,
  type ResearchLead,
} from '../lib/websiteResearch'
import { IssueBadge, ReviewsCrossRef, WebsiteIssueBox, WebsiteIssueIconButton, WebsiteIssuesModal } from '../components/LeadResearch'
import {
  buildCalledPhoneIndex,
  buildLeadRecordingsIndex,
  leadRecordingLabel,
  leadRecordings,
  type LeadRecording,
  calledDateLabel,
  leadOutcomeInfo,
  type CalledLeadState,
  type LeadOutcome,
  type LeadOutcomeInfo,
  type ManualOutcome,
  EMPTY_CALLED_LEADS,
} from '../lib/calledLeads'

type Props = {
  leads: BaserowRow[]
  contacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead mirror (localStorage stu25_bad_leads_v1) + Baserow War_Status "Bad Lead". */
  badLeads?: BadLeadState
  onMarkBadLead?: (row: BaserowRow) => void
  onRestoreBadLead?: (row: BaserowRow) => void
  /** Call Recordings / Bookings / Callbacks used to detect leads already called by phone. */
  recordings?: BaserowRow[]
  bookings?: BaserowRow[]
  callbacks?: BaserowRow[]
  /** Manual Mark Called / Unmark made on this device. */
  calledLeads?: CalledLeadState
  /** Manual Mark Answered / Voicemail / Not Answered / Return to Queue. */
  onSetLeadOutcome?: (row: BaserowRow, outcome: ManualOutcome) => void
  /** Outcome tab to open on (e.g. when jumping from the Overview Leads Calling Review). */
  initialCallFilter?: CallFilter
}

export type CallFilter = 'to_call' | 'answered' | 'voicemail' | 'not_answered' | 'all'

const PAGE_SIZE = 25

export type ResearchScope = 'all' | 'issues' | 'critical' | 'high_social'

/** Synthetic Baserow-shaped row for a researched business that is not in the Baserow Leads table. */
function researchOnlyRow(item: ResearchLead, index: number): BaserowRow {
  return {
    id: -(index + 1),
    business_name: item.n,
    phone: item.p ? '(' + item.p.slice(0, 3) + ') ' + item.p.slice(3, 6) + '-' + item.p.slice(6) : '',
    phone_e164: item.p ? '+1' + item.p : '',
    category: item.c ?? '',
    website_url: item.w ?? '',
    instagram: item.ig ?? '',
    facebook: item.fb ?? '',
  }
}

function isResearchOnly(row: BaserowRow): boolean {
  return row.id < 0
}

function LeadOutcomeBadge({
  outcome,
  date,
  agent,
  recall = false,
}: {
  outcome: LeadOutcome
  date: string
  agent: string
  /** Resubmitted from Campaigns for a re-call: callable again, shown with a "Re-call" pill. */
  recall?: boolean
}) {
  const title = agent ? 'Called by ' + agent : undefined
  if (recall) {
    return (
      <span
        data-testid="lead-recall-badge"
        data-outcome="recall"
        className="inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border border-sky-300/70 bg-sky-500/20 px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide text-sky-100"
        title="Resubmitted from Campaigns — back in To Call to be called again"
      >
        ↩ Re-call
      </span>
    )
  }
  if (outcome === 'answered') {
    return (
      <span
        data-testid="called-badge"
        data-outcome="answered"
        className="inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide text-emerald-200"
        title={title}
      >
        ✓ Answered{date ? <span className="ml-1 normal-case tracking-normal text-emerald-300/90">· {date}</span> : null}
      </span>
    )
  }
  if (outcome === 'voicemail') {
    return (
      <span
        data-testid="recall-badge"
        data-outcome="voicemail"
        className="inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide text-amber-200/90"
        title={title}
      >
        Voicemail · Recall{date ? <span className="ml-1 normal-case tracking-normal text-amber-200/70">· {date}</span> : null}
      </span>
    )
  }
  if (outcome === 'not_answered') {
    return (
      <span
        data-testid="recall-badge"
        data-outcome="not_answered"
        className="inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border border-slate-400/40 bg-slate-500/15 px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide text-slate-200"
        title={title}
      >
        Not Answered · Recall{date ? <span className="ml-1 normal-case tracking-normal text-slate-300/80">· {date}</span> : null}
      </span>
    )
  }
  return (
    <span
      data-testid="not-called-badge"
      data-outcome="never"
      className="inline-flex rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-200"
    >
      Not Called
    </span>
  )
}

function LeadOutcomeButtons({ outcome, onPick }: { outcome: LeadOutcome; onPick: (next: ManualOutcome) => void }) {
  const base = 'inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-semibold '
  return (
    <>
      {outcome !== 'answered' ? (
        <button
          type="button"
          data-testid="mark-answered-button"
          onClick={() => onPick('answered')}
          className={base + 'border-emerald-400/50 bg-emerald-500/10 text-emerald-200'}
          title="A person answered — move this lead to Answered"
        >
          ✓ Mark Answered
        </button>
      ) : null}
      {outcome !== 'voicemail' ? (
        <button
          type="button"
          data-testid="mark-voicemail-button"
          onClick={() => onPick('voicemail')}
          className={base + 'border-amber-400/40 bg-amber-400/10 text-amber-200'}
          title="Went to voicemail — put back in To Call to be re-called"
        >
          Mark Voicemail
        </button>
      ) : null}
      {outcome !== 'not_answered' ? (
        <button
          type="button"
          data-testid="mark-not-answered-button"
          onClick={() => onPick('not_answered')}
          className={base + 'border-slate-400/40 bg-slate-500/15 text-slate-200'}
          title="No answer / IVR — put back in To Call to be re-called"
        >
          Mark Not Answered
        </button>
      ) : null}
      {outcome !== 'never' ? (
        <button
          type="button"
          data-testid="return-to-queue-button"
          onClick={() => onPick('queue')}
          className={base + 'border-zinc-700 text-zinc-100'}
          title="Clear the outcome and return this lead to To Call as Not Called"
        >
          Return to Queue
        </button>
      ) : null}
    </>
  )
}

function LeadRecordingsList({ recordings }: { recordings: LeadRecording[] }) {
  if (recordings.length === 0) return null
  return (
    <div className="mt-3 flex flex-wrap gap-2" data-testid="lead-recordings" aria-label="Call recordings for this lead">
      {recordings.length > 1 ? (
        <span className="inline-flex min-h-11 items-center text-xs font-semibold uppercase tracking-wide text-zinc-400">
          {recordings.length} recordings
        </span>
      ) : null}
      {recordings.map((rec) => (
        <a
          key={rec.id}
          href={rec.href}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="lead-play-recording"
          data-recording-id={rec.id}
          title={
            [rec.agent, rec.direction, calledDateLabel(rec.date)].filter(Boolean).join(' · ') +
            (rec.matchedBy === 'name' ? ' · matched by business name' : '')
          }
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
        >
          {leadRecordingLabel(rec, recordings.length)}
        </a>
      ))}
    </div>
  )
}

function leadName(row: BaserowRow): string {
  return field(row, 'Business_Name', 'business_name', 'Name', 'name') || 'Unnamed lead'
}

export function LeadsView({
  leads: allLeads,
  contacts = {},
  businessOverrides = {},
  onEditBusiness,
  badLeads,
  onMarkBadLead,
  onRestoreBadLead,
  recordings = [],
  bookings = [],
  callbacks = [],
  calledLeads = EMPTY_CALLED_LEADS,
  onSetLeadOutcome,
  initialCallFilter,
}: Props) {
  // Website-issue research scope: All / Website Issues (1,150) / Critical / High Social.
  const [scope, setScope] = useState<ResearchScope>('all')
  const { index: research, error: researchError } = useWebsiteResearch()

  // Researched website-issue businesses missing from Baserow Leads are added as research-only rows,
  // so all 1,150 are searchable and browsable here.
  const mergedLeads = useMemo(() => {
    if (!research) return allLeads
    const phones = new Set<string>()
    for (const row of allLeads) {
      const p = phone10(field(row, 'phone_e164', 'Phone', 'phone'))
      if (p.length === 10) phones.add(p)
    }
    const extra: BaserowRow[] = []
    research.list.forEach((item, i) => {
      if (!item.r) return
      const p = phone10(item.p)
      if (p.length === 10 && phones.has(p)) return
      extra.push(researchOnlyRow(item, i))
    })
    return extra.length ? [...allLeads, ...extra] : allLeads
  }, [allLeads, research])
  const researchFor = (row: BaserowRow): ResearchLead | null => findResearch(research, field(row, 'phone_e164', 'Phone', 'phone'), leadName(row))
  const [showBad, setShowBad] = useState(false)
  const isBad = (row: BaserowRow) => (badLeads ? isBadLead(row, badLeads) : false)
  const badCount = mergedLeads.filter(isBad).length
  // Default view hides Bad Leads; "Show Bad Leads" brings them back with Restore.
  const leads = useMemo(() => (showBad ? mergedLeads : mergedLeads.filter((row) => !isBad(row))), [mergedLeads, badLeads, showBad])
  const activeCount = mergedLeads.length - badCount
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [hasWebsite, setHasWebsite] = useState(false)
  const [hasIg, setHasIg] = useState(false)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<BaserowRow | null>(null)
  // Red "!" website-issue popup: the lead whose exact website issues are shown.
  const [issueLead, setIssueLead] = useState<BaserowRow | null>(null)
  const closeIssueModal = useCallback(() => setIssueLead(null), [])
  // Outcome category. Default "To Call" = never called + Voicemail + Not Answered (to be re-called).
  const [callFilter, setCallFilter] = useState<CallFilter>(initialCallFilter ?? 'to_call')

  const calledIndex = useMemo(
    () => buildCalledPhoneIndex(recordings, bookings, callbacks),
    [recordings, bookings, callbacks],
  )
  const outcomeInfo = useMemo(() => {
    const map = new Map<number, LeadOutcomeInfo>()
    for (const row of mergedLeads) map.set(row.id, leadOutcomeInfo(row, calledIndex, calledLeads))
    return map
  }, [mergedLeads, calledIndex, calledLeads])
  const outcomeOf = (row: BaserowRow): LeadOutcome => outcomeInfo.get(row.id)?.outcome ?? 'never'
  // Playable recordings for each lead (phone match, then business-name fallback), newest first.
  const recordingsByLead = useMemo(() => {
    const index = buildLeadRecordingsIndex(recordings)
    const phones = new Set(mergedLeads.map(leadPhoneKey).filter(Boolean))
    const map = new Map<number, LeadRecording[]>()
    for (const row of mergedLeads) map.set(row.id, leadRecordings(row, index, phones))
    return map
  }, [mergedLeads, recordings])

  const categories = useMemo(() => {
    return [...new Set(leads.map((row) => field(row, 'category', 'Category')).filter(Boolean))].sort()
  }, [leads])

  const researchByRow = useMemo(() => {
    const map = new Map<number, ResearchLead | null>()
    for (const row of leads) map.set(row.id, findResearch(research, field(row, 'phone_e164', 'Phone', 'phone'), leadName(row)))
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, research])

  const scopeCounts = useMemo(() => {
    let issues = 0
    let critical = 0
    let highSocial = 0
    for (const row of leads) {
      const it = researchByRow.get(row.id)
      if (!it?.r) continue
      issues += 1
      if ((it.s || '').toLowerCase() === 'critical') critical += 1
      if ((it.at || '').toLowerCase() === 'high') highSocial += 1
    }
    return { all: leads.length, issues, critical, highSocial }
  }, [leads, researchByRow])

  // Leads matching research scope + search + business category + website/IG filters (before the Called split).
  const baseFiltered = useMemo(() => {
    return leads.filter((row) => {
      const it = researchByRow.get(row.id) ?? null
      if (scope === 'issues' && !it?.r) return false
      if (scope === 'critical' && !(it?.r && (it.s || '').toLowerCase() === 'critical')) return false
      if (scope === 'high_social' && !(it?.r && (it.at || '').toLowerCase() === 'high')) return false
      if (category !== 'all' && field(row, 'category', 'Category') !== category) return false
      if (hasWebsite && !rowHasWebsite(row)) return false
      if (hasIg && !hasInstagram(row)) return false
      if (!query.trim()) return true
      const phones = [field(row, 'Phone', 'phone'), field(row, 'phone_e164'), it?.p ?? '']
      const texts = [
        field(row, 'category', 'Category'),
        field(row, 'Website', 'website'),
        leadWebsite(row),
        field(row, 'IG_Handle', 'Instagram', 'instagram'),
        it?.d ?? '',
        it?.w ?? '',
        it?.c ?? '',
        it?.i ?? '',
        it?.t ?? '',
        it?.e ?? '',
      ]
      if (matchesLeadSearch(query, { name: leadName(row), phones, texts })) return true
      // Keep the previous plain substring behaviour for anything else.
      return matchesQuery([leadName(row), ...phones, ...texts], query)
    })
  }, [category, hasIg, hasWebsite, leads, query, researchByRow, scope])

  const searching = query.trim().length > 0

  const bucketCounts = useMemo(() => {
    const c = { never: 0, answered: 0, voicemail: 0, not_answered: 0 }
    for (const row of baseFiltered) c[outcomeOf(row)] += 1
    return { ...c, to_call: c.never + c.voicemail + c.not_answered, all: baseFiltered.length }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFiltered, outcomeInfo])

  const filtered = useMemo(() => {
    if (callFilter === 'all' || searching) return baseFiltered
    if (callFilter === 'to_call') return baseFiltered.filter((row) => outcomeOf(row) !== 'answered')
    return baseFiltered.filter((row) => outcomeOf(row) === callFilter)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFiltered, callFilter, outcomeInfo, searching])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">Las Vegas Leads</h2>
        <p className="text-sm text-zinc-400">
          {filtered.length} matching · <span data-testid="active-leads-count">{activeCount} active</span>
          {badCount > 0 ? ' · ' + badCount + ' bad lead' + (badCount === 1 ? '' : 's') : ''}
        </p>
      </div>
      <div
        role="tablist"
        aria-label="Lead call outcome"
        data-testid="lead-call-tabs"
        className="grid grid-cols-6 gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-1.5"
      >
        {(
          [
            ['to_call', 'To Call', bucketCounts.to_call, 'col-span-3'],
            ['answered', 'Answered', bucketCounts.answered, 'col-span-3'],
            ['voicemail', 'Voicemail', bucketCounts.voicemail, 'col-span-2'],
            ['not_answered', 'Not Answered', bucketCounts.not_answered, 'col-span-2'],
            ['all', 'All Leads', bucketCounts.all, 'col-span-2'],
          ] as [CallFilter, string, number, string][]
        ).map(([key, label, count, span]) => {
          const active = callFilter === key
          const tone =
            key === 'answered'
              ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
              : key === 'voicemail'
                ? 'border-amber-400/60 bg-amber-400/15 text-amber-100'
                : key === 'not_answered'
                  ? 'border-slate-400/60 bg-slate-500/25 text-slate-100'
                  : key === 'to_call'
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                    : 'border-zinc-400/60 bg-zinc-700/60 text-white'
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={'lead-call-tab-' + key}
              onClick={() => {
                setCallFilter(key)
                setPage(1)
              }}
              className={
                span +
                ' flex min-h-12 min-w-0 flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition ' +
                (active ? tone : 'border-transparent text-zinc-400 hover:text-zinc-200')
              }
            >
              <span className="truncate text-xs font-semibold sm:text-sm">{label}</span>
              <span className="text-base font-bold leading-tight sm:text-lg" data-testid={'lead-call-count-' + key}>
                {count.toLocaleString()}
              </span>
            </button>
          )
        })}
      </div>
      <p className="-mt-2 text-xs text-zinc-500" data-testid="lead-call-hint">
        To Call = never called + Voicemail + Not Answered (put back to be re-called). Answered = a person picked up.
      </p>
      <SearchField
        value={query}
        onChange={(value) => {
          setQuery(value)
          setPage(1)
        }}
        placeholder="Search business name or phone number..."
      />
      {searching ? (
        <p className="-mt-2 text-xs text-zinc-500" data-testid="lead-search-hint">
          Searching all leads (any call outcome) by business name, phone number, website, category or website issue.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Website-issue research" data-testid="lead-research-chips">
        {(
          [
            ['all', 'All', scopeCounts.all],
            ['issues', 'Website Issues', scopeCounts.issues],
            ['critical', 'Critical', scopeCounts.critical],
            ['high_social', 'High Social', scopeCounts.highSocial],
          ] as [ResearchScope, string, number][]
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={scope === key}
            data-testid={'lead-scope-' + key}
            onClick={() => {
              setScope(key)
              // Research scopes browse every researched business, whatever its call outcome.
              if (key !== 'all') setCallFilter('all')
              setPage(1)
            }}
            className={
              'min-h-11 rounded-xl border px-3 text-sm font-semibold ' +
              (scope === key
                ? key === 'critical'
                  ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                  : 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300')
            }
          >
            {label} ({count.toLocaleString()})
          </button>
        ))}
      </div>
      {researchError ? (
        <p className="text-xs text-amber-300">Website-issue research could not load ({researchError}).</p>
      ) : null}
      <SelectField
        label="Category"
        value={category}
        onChange={(value) => {
          setCategory(value)
          setPage(1)
        }}
      >
        <option value="all">All categories</option>
        {categories.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </SelectField>
      <div className="flex flex-wrap gap-2">
        <ToggleChip
          active={hasWebsite}
          onClick={() => {
            setHasWebsite((value) => !value)
            setPage(1)
          }}
        >
          Has Website
        </ToggleChip>
        <ToggleChip
          active={hasIg}
          onClick={() => {
            setHasIg((value) => !value)
            setPage(1)
          }}
        >
          Has IG
        </ToggleChip>
        {badCount > 0 || showBad ? (
          <button
            type="button"
            aria-pressed={showBad}
            data-testid="show-bad-leads"
            onClick={() => {
              setShowBad((value) => !value)
              setPage(1)
            }}
            className={
              'min-h-11 rounded-xl border px-3 text-sm font-semibold ' +
              (showBad ? 'border-rose-400/50 bg-rose-500/15 text-rose-200' : 'border-zinc-700 text-zinc-200')
            }
          >
            {showBad ? 'Hide Bad Leads' : 'Show Bad Leads'} ({badCount})
          </button>
        ) : null}
      </div>

      {pageRows.length === 0 ? (
        <EmptyState
          title={
            baseFiltered.length > 0 && callFilter === 'answered'
              ? 'No answered leads yet'
              : baseFiltered.length > 0 && callFilter === 'voicemail'
                ? 'No voicemail leads'
                : baseFiltered.length > 0 && callFilter === 'not_answered'
                  ? 'No not-answered leads'
                  : 'No leads match'
          }
          detail={
            baseFiltered.length > 0 && callFilter !== 'all' && callFilter !== 'to_call'
              ? 'Leads land here automatically from campaign call outcomes, or when you set the outcome on a lead.'
              : 'Adjust search or filters.'
          }
        />
      ) : (
        <div className="space-y-3">
          {pageRows.map((row) => {
            const website = websiteHref(leadWebsite(row))
            const instagram = instagramHref(leadInstagram(row))
            const bad = isBad(row)
            const info = outcomeInfo.get(row.id)
            const outcome = info?.outcome ?? 'never'
            const outcomeDate = calledDateLabel(info?.date ?? '')
            const item = researchByRow.get(row.id) ?? null
            const researchOnly = isResearchOnly(row)
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-start gap-2">
                    <div className="min-w-0 text-base font-semibold text-white">
                      {onEditBusiness ? (
                        <EditableName
                          value={displayBusiness('leads', row, contacts, businessOverrides)}
                          emptyLabel="Add business name"
                          allowEmpty
                          label="Edit business name"
                          onSave={(next) => onEditBusiness('leads', row, next)}
                        />
                      ) : (
                        leadName(row)
                      )}
                    </div>
                    {item?.r ? (
                      <WebsiteIssueIconButton
                        name={leadName(row)}
                        pulse={searching}
                        onClick={() => setIssueLead(row)}
                      />
                    ) : null}
                    </div>
                    <button type="button" onClick={() => setSelected(row)} className="block text-left">
                      <p className="text-sm text-zinc-400">{field(row, 'category', 'Category') || 'Uncategorized'}</p>
                      <span className="text-xs text-zinc-500 underline underline-offset-2">Details</span>
                    </button>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {bad ? (
                      <span className="inline-flex rounded-full border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-200">
                        Bad Lead
                      </span>
                    ) : null}
                    {item?.r ? <IssueBadge item={item} /> : null}
                    {researchOnly ? (
                      <span className="inline-flex rounded-full border border-violet-400/50 bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-violet-200">
                        Research only
                      </span>
                    ) : (
                      <LeadOutcomeBadge outcome={outcome} date={outcomeDate} agent={info?.agent ?? ''} recall={Boolean(info?.recall)} />
                    )}
                    {field(row, 'Status', 'status') ? <StatusBadge value={field(row, 'Status', 'status')} /> : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
                  <TextButton
                    phone={field(row, 'Phone', 'phone')}
                    businessName={displayBusiness('leads', row, contacts, businessOverrides)}
                  />
                  {website ? (
                    <a
                      href={website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                    >
                      Website
                    </a>
                  ) : null}
                  {instagram ? (
                    <a
                      href={instagram}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                    >
                      Instagram
                    </a>
                  ) : null}
                </div>
                {item?.r && searching && (item.i || item.t) ? (
                  <button
                    type="button"
                    data-testid="website-issue-preview"
                    onClick={() => setIssueLead(row)}
                    className="mt-3 flex w-full items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-left text-xs text-red-100"
                    title="Active website issue — tap to view"
                  >
                    <span className="shrink-0 font-bold text-red-400" aria-hidden="true">!</span>
                    <span className="truncate">{item.i || item.t}</span>
                    <span className="ml-auto shrink-0 text-red-300 underline underline-offset-2">View</span>
                  </button>
                ) : null}
                <ReviewsCrossRef name={leadName(row)} item={item} />
                <LeadRecordingsList recordings={recordingsByLead.get(row.id) ?? []} />
                {!researchOnly && (onMarkBadLead || onRestoreBadLead || onSetLeadOutcome) ? (
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    {onSetLeadOutcome ? (
                      <LeadOutcomeButtons outcome={outcome} onPick={(next) => onSetLeadOutcome(row, next)} />
                    ) : null}
                    {bad ? (
                      onRestoreBadLead ? (
                        <button
                          type="button"
                          onClick={() => onRestoreBadLead(row)}
                          className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                        >
                          Restore
                        </button>
                      ) : null
                    ) : onMarkBadLead ? (
                      <button
                        type="button"
                        data-testid="bad-lead-button"
                        onClick={() => onMarkBadLead(row)}
                        className="inline-flex min-h-11 items-center rounded-xl border border-rose-400/50 bg-rose-500/10 px-3 text-sm font-semibold text-rose-200"
                        title="Mark as Bad Lead (hidden from active leads; bots skip it)"
                      >
                        ✕ Bad Lead
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => setPage((value) => Math.max(1, value - 1))}
          className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
        >
          Previous
        </button>
        <p className="text-sm text-zinc-400">
          Page {currentPage} of {pageCount}
        </p>
        <button
          type="button"
          disabled={currentPage >= pageCount}
          onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
          className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
        >
          Next
        </button>
      </div>

      {(() => {
        if (!issueLead) return null
        const item = researchFor(issueLead)
        if (!item?.r) return null
        return (
          <WebsiteIssuesModal
            name={leadName(issueLead)}
            phone={field(issueLead, 'Phone', 'phone', 'phone_e164')}
            item={item}
            onClose={closeIssueModal}
          />
        )
      })()}

      {selected ? (
        <div className="fixed inset-0 z-40 flex items-end bg-black/70 p-3 md:items-center md:justify-center">
          <div className="max-h-[85svh] w-full max-w-lg overflow-y-auto rounded-3xl border border-zinc-700 bg-zinc-900 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold text-white">
                  {onEditBusiness ? (
                    <EditableName
                      value={displayBusiness('leads', selected, contacts, businessOverrides)}
                      emptyLabel="Add business name"
                      allowEmpty
                      label="Edit business name"
                      onSave={(next) => onEditBusiness('leads', selected, next)}
                    />
                  ) : (
                    leadName(selected)
                  )}
                </div>
                <p className="text-sm text-zinc-400">{field(selected, 'category', 'Category')}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-11 rounded-xl border border-zinc-700 px-3 text-sm font-semibold"
              >
                Close
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-zinc-500">Call outcome</dt>
                <dd className="text-zinc-100" data-testid="detail-called">
                  {(() => {
                    const info = outcomeInfo.get(selected.id)
                    const o = info?.outcome ?? 'never'
                    if (o === 'never') return info?.reason === 'manual' ? 'Not Called (returned to queue)' : 'Not Called'
                    const label = o === 'answered' ? 'Answered' : o === 'voicemail' ? 'Voicemail · Recall' : 'Not Answered · Recall'
                    const bits = [calledDateLabel(info?.date ?? ''), info?.agent ? 'by ' + info.agent : ''].filter(Boolean)
                    return label + (bits.length ? ' · ' + bits.join(' · ') : '')
                  })()}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Status / Priority</dt>
                <dd className="text-zinc-100">
                  {field(selected, 'Status', 'status') || '—'} · {field(selected, 'Priority', 'priority') || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Phone</dt>
                <dd className="text-zinc-100">{field(selected, 'Phone', 'phone') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Website</dt>
                <dd className="break-all text-zinc-100">{leadWebsite(selected) || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Instagram</dt>
                <dd className="text-zinc-100">
                  {leadInstagram(selected) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Relatable hook</dt>
                <dd className="text-zinc-100">{field(selected, 'Relatable_Hook', 'relatable_hook') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Probing hook</dt>
                <dd className="text-zinc-100">{field(selected, 'Probing_Hook', 'probing_hook') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Notes / audit</dt>
                <dd className="whitespace-pre-wrap text-zinc-100">{field(selected, 'Notes', 'notes') || '—'}</dd>
              </div>
            </dl>
            {(() => {
              const item = researchFor(selected)
              return (
                <>
                  {item?.r ? <WebsiteIssueBox item={item} prominent /> : null}
                  <ReviewsCrossRef name={leadName(selected)} item={item} />
                </>
              )
            })()}
            <LeadRecordingsList recordings={recordingsByLead.get(selected.id) ?? []} />
            <div className="mt-4">
              <div className="flex flex-wrap gap-2">
                <CallButton phone={field(selected, 'Phone', 'phone')} />
                <TextButton
                  phone={field(selected, 'Phone', 'phone')}
                  businessName={displayBusiness('leads', selected, contacts, businessOverrides)}
                />
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
