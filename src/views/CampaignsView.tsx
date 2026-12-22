import { LiveIndicator } from '../components/LiveIndicator'
import { useEffect, useMemo, useState } from 'react'
import { formatDuration, formatTimestamp, pacificDateKey } from '../lib/dates'
import { countTestRows, field, isTestRow } from '../lib/fields'
import {
  buildCampaigns,
  formatCampaignDate,
  newCampaignId,
  normalizeAgent,
  normalizeStatus,
  readCampaignsState,
  writeCampaignsState,
  type Campaign,
  type CampaignAgent,
  type CampaignStatus,
  type CampaignView,
  type CampaignsLocalState,
  CALL_TAGS_KEY,
  bookingPhoneSet,
  callOutcomeText,
  recordedTime,
  effectiveCallBucket,
  readCallTags,
  writeCallTags,
  type CallBucket,
  type CallTag,
  type CallTags,
} from '../lib/campaigns'
import { classifyCallOutcome, type CallOutcome } from '../lib/callOutcome'
import type { BaserowRow } from '../types'
import { contactNameFor, rowPhone, type ContactMap } from '../lib/contacts'
import { BusinessNameLine, type BusinessEditHandler, type BusinessOverrides } from '../components/BusinessName'
import { BadLeadButton } from '../components/BadLeadButton'
import { Card, EmptyState, StatusBadge, TestBadge } from '../components/ui'
import {
  RecordingRowActions,
  callTitle,
  formatPhoneDisplay,
  parseCallNotes,
  recordingSource,
} from './RecordingsView'

type Props = {
  /** Live campaign list from campaigns.json (falls back to the bundled seed). */
  seed?: Campaign[]
  lastUpdated?: Date | null
  live?: boolean
  recordings: BaserowRow[]
  bookings: BaserowRow[]
  hideTest?: boolean
  contacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead: is the lead behind this call marked Bad Lead? */
  isBadLeadCall?: (row: BaserowRow) => boolean
  onMarkBadLeadCall?: (row: BaserowRow) => void
  onRestoreBadLeadCall?: (row: BaserowRow) => void
}

const AGENTS: CampaignAgent[] = ['Kelly', 'War', 'Team']
const STATUSES: CampaignStatus[] = ['Pending', 'Finalizing', 'Planned', 'Completed']

const HOUR_MS = 60 * 60 * 1000

function isLiveStatus(c: CampaignView): boolean {
  return c.status === 'Pending' || c.status === 'Active' || c.status === 'Finalizing'
}

/** Pacific calendar dates (YYYY-MM-DD) a campaign covers: its date window plus the Pacific date of each of its calls. */
function campaignDates(c: CampaignView): string[] {
  const out = new Set<string>()
  if (/^\d{4}-\d{2}-\d{2}$/.test(c.date)) {
    const end = c.endDate && c.endDate > c.date ? c.endDate : c.date
    let d = c.date
    for (let i = 0; i < 62 && d <= end; i += 1) {
      out.add(d)
      const [y, m, dd] = d.split('-').map(Number)
      d = new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10)
    }
  }
  for (const row of c.calls) {
    const t = recordedTime(row)
    if (t != null) out.add(pacificDateKey(new Date(t)))
  }
  return [...out]
}

function campaignMatchesDateFilter(c: CampaignView, mode: '72h' | 'all' | 'date', picked: string): boolean {
  if (mode === 'all') return true
  if (mode === 'date') {
    if (!picked) return true
    return campaignDates(c).includes(picked)
  }
  // Last 72 hours: Pending / Finalizing always visible; otherwise any call within 72h, or a campaign
  // date that falls on one of the Pacific calendar days touched by the last 72 hours.
  if (isLiveStatus(c)) return true
  const now = Date.now()
  const cutoff = now - 72 * HOUR_MS
  if (c.calls.some((row) => {
    const t = recordedTime(row)
    return t != null && t >= cutoff && t <= now + HOUR_MS
  })) return true
  const cutoffDay = pacificDateKey(new Date(cutoff))
  const today = pacificDateKey(new Date(now))
  return campaignDates(c).some((d) => d >= cutoffDay && d <= today)
}

function AgentBadge({ agent }: { agent: string }) {
  const tone =
    agent === 'Kelly'
      ? 'border-fuchsia-400/50 bg-fuchsia-400/15 text-fuchsia-200'
      : agent === 'War'
        ? 'border-sky-400/50 bg-sky-400/15 text-sky-200'
        : 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200'
  return (
    <span className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ' + tone}>
      {agent}
    </span>
  )
}

function CampaignStatusPill({ status }: { status: CampaignStatus }) {
  const pending = status === 'Pending' || status === 'Active'
  const finalizing = status === 'Finalizing'
  const tone = pending
    ? 'border-amber-300/70 bg-amber-400/25 text-amber-100 shadow-[0_0_0_1px_rgba(251,191,36,0.25)]'
    : finalizing
      ? 'border-indigo-300/70 bg-indigo-500/25 text-indigo-100 shadow-[0_0_0_1px_rgba(129,140,248,0.25)]'
      : status === 'Completed'
        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
        : 'border-zinc-500/50 bg-zinc-700/40 text-zinc-200'
  return (
    <span
      data-testid={pending ? 'campaign-status-pending' : finalizing ? 'campaign-status-finalizing' : 'campaign-status'}
      className={
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ' + tone
      }
    >
      {pending ? (
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-300" />
        </span>
      ) : null}
      {finalizing ? (
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="relative inline-flex h-2 w-2 animate-pulse rounded-full bg-indigo-300" />
        </span>
      ) : null}
      {pending ? 'Pending' : status}
    </span>
  )
}

function Kpi({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 px-3 py-3">
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-zinc-950/60 px-2 py-2 text-center">
      <p className="text-base font-bold text-white">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{label}</p>
    </div>
  )
}

const inputClass =
  'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none'

type FormValues = {
  name: string
  agent: CampaignAgent
  status: CampaignStatus
  date: string
  targetCalls: string
  leadsGenerated: string
  bookingsGenerated: string
  summary: string
  notes: string
}

function emptyForm(): FormValues {
  return {
    name: '',
    agent: 'Kelly',
    status: 'Pending',
    date: pacificDateKey(),
    targetCalls: '10',
    leadsGenerated: '0',
    bookingsGenerated: '0',
    summary: '',
    notes: '',
  }
}

function formFrom(c: Campaign): FormValues {
  return {
    name: c.name,
    agent: c.agent,
    status: c.status,
    date: c.date,
    targetCalls: String(c.targetCalls),
    leadsGenerated: String(c.leadsGenerated),
    bookingsGenerated: String(c.bookingsGenerated),
    summary: c.summary,
    notes: c.notes,
  }
}

function CampaignForm({
  title,
  initial,
  showCounts,
  onCancel,
  onSave,
}: {
  title: string
  initial: FormValues
  showCounts: boolean
  onCancel: () => void
  onSave: (values: FormValues) => void
}) {
  const [values, setValues] = useState<FormValues>(initial)
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((v) => ({ ...v, [key]: value }))
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <form
        className="max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (!values.name.trim()) return
          onSave(values)
        }}
      >
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <div className="mt-3 space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Name
            <input
              className={inputClass + ' mt-1'}
              value={values.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Kelly — 10 live script test calls"
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Agent
              <select className={inputClass + ' mt-1'} value={values.agent} onChange={(e) => set('agent', normalizeAgent(e.target.value))}>
                {AGENTS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Status
              <select className={inputClass + ' mt-1'} value={values.status} onChange={(e) => set('status', normalizeStatus(e.target.value))}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Date
              <input type="date" className={inputClass + ' mt-1'} value={values.date} onChange={(e) => set('date', e.target.value)} />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Target calls
              <input
                type="number"
                inputMode="numeric"
                min={0}
                className={inputClass + ' mt-1'}
                value={values.targetCalls}
                onChange={(e) => set('targetCalls', e.target.value)}
              />
            </label>
            {showCounts ? (
              <>
                <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Leads generated
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    className={inputClass + ' mt-1'}
                    value={values.leadsGenerated}
                    onChange={(e) => set('leadsGenerated', e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Bookings
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    className={inputClass + ' mt-1'}
                    value={values.bookingsGenerated}
                    onChange={(e) => set('bookingsGenerated', e.target.value)}
                  />
                </label>
              </>
            ) : null}
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Overall campaign summary
            <textarea
              className={inputClass + ' mt-1 min-h-24 py-2'}
              value={values.summary}
              onChange={(e) => set('summary', e.target.value)}
              placeholder="War's post-campaign takeaway: how the script did, leads, next steps"
            />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Notes
            <textarea
              className={inputClass + ' mt-1 min-h-16 py-2'}
              value={values.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="Delegation notes, target list, script version…"
            />
          </label>
        </div>
        <div className="mt-4 flex gap-2">
          <button type="submit" className="min-h-11 flex-1 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950">
            Save
          </button>
          <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-200">
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

function toInt(value: string): number {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}


const PAGE_SIZE = 25

type CallFilter = 'prospects' | 'interested' | 'all' | CallOutcome

type TaggedCall = { row: BaserowRow; bucket: CallBucket; manual: boolean; outcome: CallOutcome }

function BucketPill({ bucket, manual }: { bucket: CallBucket; manual: boolean }) {
  if (bucket === 'other') return null
  const tone =
    bucket === 'prospect'
      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
      : 'border-amber-400/60 bg-amber-400/15 text-amber-200'
  return (
    <span className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ' + tone}>
      {bucket === 'prospect' ? '★ Prospect' : '◆ Interested'}
      {manual ? ' · you' : ''}
    </span>
  )
}

const OUTCOME_BADGE: Record<CallOutcome, { label: string; tone: string }> = {
  answered: { label: 'Answered', tone: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' },
  voicemail: { label: 'Voicemail', tone: 'border-amber-400/60 bg-amber-400/15 text-amber-200' },
  not_answered: { label: 'Not Answered', tone: 'border-slate-400/50 bg-slate-500/20 text-slate-200' },
}

function OutcomeBadge({ outcome }: { outcome: CallOutcome }) {
  const b = OUTCOME_BADGE[outcome]
  return (
    <span
      data-testid="call-outcome-badge"
      data-outcome={outcome}
      className={'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ' + b.tone}
    >
      {b.label}
    </span>
  )
}

function OutboundCallCard({
  call,
  contacts,
  onTag,
  businessOverrides,
  onEditBusiness,
  isBadLeadCall,
  onMarkBadLeadCall,
  onRestoreBadLeadCall,
}: {
  call: TaggedCall
  contacts: ContactMap
  onTag: (rowId: number, tag: CallTag | null) => void
  businessOverrides: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead: is the lead behind this call marked Bad Lead? */
  isBadLeadCall?: (row: BaserowRow) => boolean
  onMarkBadLeadCall?: (row: BaserowRow) => void
  onRestoreBadLeadCall?: (row: BaserowRow) => void
}) {
  const { row, bucket, manual, outcome } = call
  const source = recordingSource(row)
  const notes = parseCallNotes(field(row, 'Summary', 'summary', 'Notes', 'notes'))
  const status = notes.outcome || field(row, 'Status', 'status')
  const durationRaw = field(row, 'Duration', 'duration', 'Duration_Sec', 'duration_sec')
  const meta = [field(row, 'Agent', 'agent'), 'outbound', durationRaw ? formatDuration(durationRaw) : ''].filter(Boolean)
  const business = field(row, 'Business_Name', 'business_name')
  let title = callTitle(row, notes, contacts)
  const savedName = contactNameFor(contacts, rowPhone(row))
  if (!savedName && !business && !notes.caller) {
    const phone = formatPhoneDisplay(field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone'))
    title = phone ? 'Outbound Call — ' + phone : 'Outbound Call'
  }
  const tagBtn = (active: boolean, tone: string) =>
    'min-h-10 flex-1 rounded-xl border px-2 text-xs font-semibold ' +
    (active ? tone : 'border-zinc-700 bg-zinc-900 text-zinc-300')
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/50 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-white">{title}</p>
          <BusinessNameLine
            table="recordings"
            row={row}
            contacts={contacts}
            overrides={businessOverrides}
            onEdit={onEditBusiness}
          />
          <p className="text-sm capitalize text-zinc-400">{meta.join(' · ')}</p>
          <p className="text-xs text-zinc-500">{formatTimestamp(field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at'))}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <OutcomeBadge outcome={outcome} />
          <BucketPill bucket={bucket} manual={manual} />
          {status ? <StatusBadge value={status} /> : null}
          {isTestRow(row) ? <TestBadge /> : null}
        </div>
      </div>
      {notes.summary ? <p className="mt-2 text-sm leading-6 text-zinc-200">{notes.summary}</p> : null}
      <RecordingRowActions row={row} source={source} />
      <div className="mt-2 flex gap-2" aria-label="Tag this call">
        <button
          type="button"
          aria-pressed={bucket === 'prospect'}
          onClick={() => onTag(row.id, bucket === 'prospect' && manual ? null : bucket === 'prospect' ? 'none' : 'prospect')}
          className={tagBtn(bucket === 'prospect', 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200')}
        >
          ★ Prospect
        </button>
        <button
          type="button"
          aria-pressed={bucket === 'interested'}
          onClick={() => onTag(row.id, bucket === 'interested' && manual ? null : bucket === 'interested' ? 'none' : 'interested')}
          className={tagBtn(bucket === 'interested', 'border-amber-400/60 bg-amber-400/15 text-amber-200')}
        >
          ◆ Interested
        </button>
        {manual ? (
          <button
            type="button"
            onClick={() => onTag(row.id, null)}
            className="min-h-10 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-400"
          >
            Auto
          </button>
        ) : null}
      </div>
      {onMarkBadLeadCall && onRestoreBadLeadCall ? (
        <BadLeadButton
          bad={isBadLeadCall ? isBadLeadCall(row) : false}
          onMark={() => onMarkBadLeadCall(row)}
          onRestore={() => onRestoreBadLeadCall(row)}
          title={title}
        />
      ) : null}
    </div>
  )
}

function HeaderCount({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={'rounded-xl border px-2 py-1.5 text-center ' + tone}>
      <p className="text-base font-bold">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
    </div>
  )
}

function searchText(row: BaserowRow, contacts: ContactMap): string {
  const notes = parseCallNotes(field(row, 'Summary', 'summary', 'Notes', 'notes'))
  const phone = rowPhone(row)
  return [
    field(row, 'Business_Name', 'business_name'),
    contactNameFor(contacts, phone),
    notes.caller,
    phone,
    phone.replace(/\D/g, ''),
    formatPhoneDisplay(phone),
    notes.outcome,
    field(row, 'Status', 'status'),
    callOutcomeText(row),
    notes.summary,
    field(row, 'Summary', 'summary', 'Notes', 'notes'),
    field(row, 'Agent', 'agent'),
  ]
    .join(' ')
    .toLowerCase()
}

function CampaignCard({
  campaign,
  open,
  onToggle,
  onEdit,
  contacts,
  bookingPhones,
  tags,
  onTag,
  businessOverrides,
  onEditBusiness,
  isBadLeadCall,
  onMarkBadLeadCall,
  onRestoreBadLeadCall,
}: {
  campaign: CampaignView
  open: boolean
  onToggle: () => void
  onEdit: () => void
  contacts: ContactMap
  bookingPhones: Set<string>
  tags: CallTags
  onTag: (rowId: number, tag: CallTag | null) => void
  businessOverrides: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead: is the lead behind this call marked Bad Lead? */
  isBadLeadCall?: (row: BaserowRow) => boolean
  onMarkBadLeadCall?: (row: BaserowRow) => void
  onRestoreBadLeadCall?: (row: BaserowRow) => void
}) {
  // Open on All so every call in the campaign (and its recording) is visible right away.
  const [filter, setFilter] = useState<CallFilter>('all')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const target = campaign.targetCalls || campaign.callsMade
  const isPending = campaign.status === 'Pending' || campaign.status === 'Active'
  const isFinalizing = campaign.status === 'Finalizing'

  const tagged = useMemo<TaggedCall[]>(
    () =>
      campaign.calls.map((row) => ({
        row,
        bucket: effectiveCallBucket(row, bookingPhones, tags),
        manual: Boolean(tags[String(row.id)]),
        outcome: classifyCallOutcome(row),
      })),
    [campaign.calls, bookingPhones, tags],
  )
  const counts = useMemo(() => {
    let prospects = 0
    let interested = 0
    let answered = 0
    let voicemail = 0
    let not_answered = 0
    for (const c of tagged) {
      if (c.bucket === 'prospect') prospects += 1
      else if (c.bucket === 'interested') interested += 1
      if (c.outcome === 'answered') answered += 1
      else if (c.outcome === 'voicemail') voicemail += 1
      else not_answered += 1
    }
    return { prospects, interested, answered, voicemail, not_answered, all: tagged.length }
  }, [tagged])

  const q = query.trim().toLowerCase()
  const qDigits = q.replace(/\D/g, '')
  const filtered = useMemo(() => {
    return tagged.filter((c) => {
      if (filter === 'prospects' && c.bucket !== 'prospect') return false
      if (filter === 'interested' && c.bucket !== 'interested') return false
      if ((filter === 'answered' || filter === 'voicemail' || filter === 'not_answered') && c.outcome !== filter) return false
      if (!q) return true
      const text = searchText(c.row, contacts)
      if (text.includes(q)) return true
      return qDigits.length >= 3 && text.replace(/\D/g, '').includes(qDigits)
    })
  }, [tagged, filter, q, qDigits, contacts])

  function pickFilter(next: CallFilter) {
    setFilter(next)
    setVisible(PAGE_SIZE)
  }

  const page = filtered.slice(0, visible)
  const left = filtered.length - page.length
  const filterLabel =
    filter === 'prospects'
      ? 'prospect'
      : filter === 'interested'
        ? 'interested'
        : filter === 'answered'
          ? 'answered'
          : filter === 'voicemail'
            ? 'voicemail'
            : filter === 'not_answered'
              ? 'not answered'
              : ''

  const pill = (id: CallFilter, label: string, count: number, activeTone: string, extra = 'flex-1') => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => pickFilter(id)}
      className={
        'min-h-11 rounded-full border px-2 text-sm font-semibold ' +
        extra +
        ' ' +
        (filter === id ? activeTone : 'border-zinc-700 bg-zinc-900 text-zinc-300')
      }
    >
      {label} ({count})
    </button>
  )

  return (
    <Card>
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-semibold text-white">{campaign.name}</p>
            <p className="text-xs text-zinc-500">
              {formatCampaignDate(campaign.date)}
              {campaign.endDate && campaign.endDate !== campaign.date ? ' – ' + formatCampaignDate(campaign.endDate) : ''}
              {campaign.auto ? ' · Auto-grouped by agent + date' : ''}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <CampaignStatusPill status={campaign.status} />
            <AgentBadge agent={campaign.agent} />
          </div>
        </div>

        {isFinalizing ? (
          <p
            className="mt-3 flex items-center gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/10 px-3 py-2 text-sm leading-6 text-indigo-100"
            data-testid="campaign-finalizing-banner"
          >
            <span className="inline-flex h-2 w-2 shrink-0 animate-pulse rounded-full bg-indigo-300" aria-hidden="true" />
            Calling finished — uploading recordings to Google Drive and finalizing CRM records…
          </p>
        ) : null}

        <div className="mt-3 grid grid-cols-3 gap-2" data-testid="campaign-outcome-counts">
          <HeaderCount label="Answered" value={counts.answered} tone="border-emerald-500/30 bg-emerald-500/10 text-emerald-200" />
          <HeaderCount label="Voicemail" value={counts.voicemail} tone="border-amber-400/30 bg-amber-400/10 text-amber-200" />
          <HeaderCount label="Not Answered" value={counts.not_answered} tone="border-slate-400/30 bg-slate-500/15 text-slate-200" />
          </div>
          <p className="mt-1.5 text-xs text-zinc-400" data-testid="campaign-outcome-line">
            {isPending ? (
              <span className="font-semibold text-amber-200" data-testid="campaign-pending-progress">
                {campaign.callsMade} / {campaign.targetCalls || campaign.callsMade} calls ·{' '}
              </span>
            ) : null}
            {counts.all} call{counts.all === 1 ? '' : 's'} · {counts.answered} Answered · {counts.voicemail} Voicemail ·{' '}
            {counts.not_answered} Not Answered
            {counts.prospects + counts.interested > 0 ? ' · ' + counts.prospects + ' prospects · ' + counts.interested + ' interested' : ''}
          </p>
      </button>

      {open ? (
        <>
          <div className="mt-3 grid grid-cols-4 gap-2">
            <Metric label="Calls / Target" value={campaign.callsMade + ' / ' + target} />
            <Metric label="Playable" value={campaign.playable} />
            <Metric label="Leads" value={campaign.leads} />
            <Metric label="Bookings" value={campaign.bookings} />
          </div>

          <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Overall Campaign Summary</p>
              <button
                type="button"
                onClick={onEdit}
                className="min-h-9 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-200"
              >
                Edit
              </button>
            </div>
            <p className={'mt-1 text-sm leading-6 ' + (campaign.summary ? 'text-zinc-100' : 'text-zinc-500')}>
              {campaign.summary ||
                (campaign.status === 'Completed'
                  ? 'No summary yet. Tap Edit to add the campaign takeaway.'
                  : 'Summary is added when the campaign is completed.')}
            </p>
            {campaign.notes ? <p className="mt-2 text-xs leading-5 text-zinc-400">Notes: {campaign.notes}</p> : null}
          </div>
        </>
      ) : null}

      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
      >
        <span>
          {open ? 'Hide' : 'Show'} calls · {counts.answered} answered · {counts.voicemail} voicemail · {counts.not_answered} not answered
          {campaign.testCalls > 0 ? ' (' + campaign.testCalls + ' test)' : ''}
        </span>
        <span aria-hidden="true">{open ? '\u25b2' : '\u25bc'}</span>
      </button>

      {open ? (
        campaign.calls.length === 0 ? (
          isPending ? (
            <p
              className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-sm leading-6 text-amber-100"
              data-testid="campaign-pending-empty"
            >
              Campaign is pending / in progress — calls and recordings will appear here as they complete.
            </p>
          ) : isFinalizing ? (
            <p
              className="mt-3 rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2.5 text-sm leading-6 text-indigo-100"
              data-testid="campaign-finalizing-empty"
            >
              Calling finished — recordings are being uploaded to Google Drive and synced to the CRM. They will appear here shortly.
            </p>
          ) : (
          <p className="mt-3 text-sm text-zinc-500">
            No outbound recordings matched yet. Calls show up here automatically once they are recorded
            {campaign.agent !== 'Team' ? ' by ' + campaign.agent : ''} on {formatCampaignDate(campaign.date)}.
          </p>
          )
        ) : (
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Filter campaign calls by outcome" data-testid="campaign-outcome-filters">
              {pill('all', 'All', counts.all, 'border-sky-400/60 bg-sky-500/20 text-sky-200', 'whitespace-normal px-1 text-xs leading-tight sm:text-sm')}
              {pill('answered', 'Answered', counts.answered, 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200', 'whitespace-normal px-1 text-xs leading-tight sm:text-sm')}
              {pill('voicemail', 'Voicemail', counts.voicemail, 'border-amber-400/60 bg-amber-400/15 text-amber-200', 'whitespace-normal px-1 text-xs leading-tight sm:text-sm')}
              {pill('not_answered', 'Not Answered', counts.not_answered, 'border-slate-400/60 bg-slate-500/25 text-slate-200', 'whitespace-normal px-1 text-xs leading-tight sm:text-sm')}
            </div>
            {counts.interested > 0 || counts.prospects > 0 || filter === 'interested' || filter === 'prospects' ? (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter campaign calls by interest">
                {counts.prospects > 0 || filter === 'prospects'
                  ? pill('prospects', '★ Prospects', counts.prospects, 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200', 'px-3 text-xs')
                  : null}
                {pill('interested', '◆ Interested', counts.interested, 'border-amber-400/60 bg-amber-400/15 text-amber-200', 'px-3 text-xs')}
              </div>
            ) : null}

            <input
              type="search"
              inputMode="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setVisible(PAGE_SIZE)
              }}
              placeholder={'Search ' + (filter === 'all' ? 'all calls' : filterLabel + ' calls') + ' by name, phone, outcome…'}
              aria-label="Search calls in this campaign"
              className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm"
            />

            {filtered.length === 0 ? (
              q ? (
                <p className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-3 text-sm text-zinc-400">
                  No {filterLabel ? filterLabel + ' ' : ''}calls match “{query.trim()}”.
                  {filter !== 'all' ? (
                    <button type="button" onClick={() => pickFilter('all')} className="ml-1 font-semibold text-sky-300 underline">
                      Search all {counts.all}
                    </button>
                  ) : null}
                </p>
              ) : filter !== 'all' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                  <p className="text-sm text-zinc-400">
                    {filter === 'prospects'
                      ? counts.interested > 0
                        ? 'No prospects yet · ' + counts.interested + ' interested'
                        : 'No prospects or interested calls yet'
                      : filter === 'interested'
                        ? 'No interested calls yet'
                        : 'No ' + filterLabel + ' calls in this campaign'}
                  </p>
                  <div className="flex gap-2">
                    {filter === 'prospects' && counts.interested > 0 ? (
                      <button
                        type="button"
                        onClick={() => pickFilter('interested')}
                        className="min-h-10 rounded-xl border border-amber-400/50 bg-amber-400/10 px-3 text-sm font-semibold text-amber-200"
                      >
                        Interested ({counts.interested})
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => pickFilter('all')}
                      className="min-h-10 rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
                    >
                      View all {counts.all} calls
                    </button>
                  </div>
                </div>
              ) : null
            ) : (
              <>
                <p className="text-xs text-zinc-500">
                  Showing {page.length} of {filtered.length}
                  {filterLabel ? ' ' + filterLabel : ''} call{filtered.length === 1 ? '' : 's'}
                  {q ? ' matching “' + query.trim() + '”' : ''}
                </p>
                {page.map((c) => (
                  <OutboundCallCard key={c.row.id} call={c} contacts={contacts} onTag={onTag} businessOverrides={businessOverrides} onEditBusiness={onEditBusiness} isBadLeadCall={isBadLeadCall} onMarkBadLeadCall={onMarkBadLeadCall} onRestoreBadLeadCall={onRestoreBadLeadCall} />
                ))}
                {left > 0 ? (
                  <button
                    type="button"
                    onClick={() => setVisible((v) => v + PAGE_SIZE)}
                    className="min-h-12 w-full rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200"
                  >
                    Load {Math.min(PAGE_SIZE, left)} more ({left} left)
                  </button>
                ) : null}
                {visible > PAGE_SIZE ? (
                  <button
                    type="button"
                    onClick={() => setVisible(PAGE_SIZE)}
                    className="min-h-10 w-full text-xs font-semibold text-zinc-400 underline"
                  >
                    Show top {PAGE_SIZE}
                  </button>
                ) : null}
              </>
            )}
          </div>
        )
      ) : null}
    </Card>
  )
}

export function CampaignsView({
  recordings,
  bookings,
  hideTest = false,
  seed,
  lastUpdated = null,
  live = true,
  contacts = {},
  businessOverrides = {},
  onEditBusiness,
  isBadLeadCall,
  onMarkBadLeadCall,
  onRestoreBadLeadCall,
}: Props) {
  const [state, setState] = useState<CampaignsLocalState>(readCampaignsState)
  const [tags, setTags] = useState<CallTags>(readCallTags)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<CampaignView | null>(null)
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({})
  const [agentFilter, setAgentFilter] = useState<'all' | CampaignAgent>('all')
  // Date filter: default Last 72 hours; Pending / Finalizing campaigns always stay visible.
  const [dateMode, setDateMode] = useState<'72h' | 'all' | 'date'>('72h')
  const [pickedDate, setPickedDate] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'Pending' | 'Finalizing' | 'Completed'>('all')

  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key === 'stu25_campaigns_v1') setState(readCampaignsState())
      if (e.key === CALL_TAGS_KEY) setTags(readCallTags())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  function save(next: CampaignsLocalState) {
    setState(next)
    writeCampaignsState(next)
  }

  function onTag(rowId: number, tag: CallTag | null) {
    setTags((prev) => {
      const next = { ...prev }
      if (tag === null) delete next[String(rowId)]
      else next[String(rowId)] = tag
      writeCallTags(next)
      return next
    })
  }

  const { campaigns, outbound } = useMemo(
    () => buildCampaigns({ recordings, bookings, hideTest, state, seed }),
    [recordings, bookings, hideTest, state, seed],
  )
  const bookingPhones = useMemo(() => bookingPhoneSet(bookings), [bookings])

  const byAgent = campaigns.filter((c) => agentFilter === 'all' || c.agent === agentFilter)
  const inDate = byAgent.filter((c) => campaignMatchesDateFilter(c, dateMode, pickedDate))
  const shown = inDate.filter((c) => {
    if (statusFilter === 'all') return true
    if (statusFilter === 'Pending') return c.status === 'Pending' || c.status === 'Active'
    return c.status === statusFilter
  })
  const statusCount = (s: 'Pending' | 'Finalizing' | 'Completed') =>
    inDate.filter((c) => (s === 'Pending' ? c.status === 'Pending' || c.status === 'Active' : c.status === s)).length
  // Older campaigns stay collapsed by default; only the newest campaign with calls opens.
  // A Pending campaign (in progress) opens by default so its live calls are visible; otherwise the newest with calls.
  const latestId =
    campaigns.find((c) => c.status === 'Pending' || c.status === 'Active' || c.status === 'Finalizing')?.id ?? campaigns.find((c) => c.callsMade > 0)?.id

  const kpis = {
    total: campaigns.length,
    calls: outbound.length,
    leadsBookings: campaigns.reduce((sum, c) => sum + c.leads + c.bookings, 0),
    playable: outbound.filter((row) => /^https?:\/\//i.test(field(row, 'Recording_URL', 'recording_url').trim())).length,
  }
  const hiddenTest = hideTest ? recordings.filter((r) => /outbound/i.test(field(r, 'Direction', 'direction')) && isTestRow(r)).length : 0
  void countTestRows

  function createCampaign(v: FormValues) {
    const c: Campaign = {
      id: newCampaignId(),
      name: v.name.trim(),
      agent: v.agent,
      status: v.status,
      date: v.date,
      targetCalls: toInt(v.targetCalls),
      leadsGenerated: toInt(v.leadsGenerated),
      bookingsGenerated: toInt(v.bookingsGenerated),
      summary: v.summary.trim(),
      notes: v.notes.trim(),
    }
    save({ ...state, added: [...state.added, c] })
    setCreating(false)
  }

  function editCampaign(target: CampaignView, v: FormValues) {
    const patch: Partial<Campaign> = {
      name: v.name.trim(),
      agent: v.agent,
      status: v.status,
      date: v.date,
      targetCalls: toInt(v.targetCalls),
      leadsGenerated: toInt(v.leadsGenerated),
      bookingsGenerated: toInt(v.bookingsGenerated),
      summary: v.summary.trim(),
      notes: v.notes.trim(),
    }
    if (target.id.startsWith('local:')) {
      save({ ...state, added: state.added.map((c) => (c.id === target.id ? { ...c, ...patch } : c)) })
    } else {
      save({ ...state, edits: { ...state.edits, [target.id]: { ...(state.edits[target.id] ?? {}), ...patch } } })
    }
    setEditing(null)
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Campaigns — Managed by War</h2>
          <div className="mt-1">
            <LiveIndicator lastUpdated={lastUpdated} live={live} />
          </div>
          <p className="text-sm text-zinc-400">
            Outbound campaigns you delegate. Every call is sorted into Answered, Voicemail, or Not Answered. Each campaign opens on All calls so every recording can be played; tap a bucket to narrow down.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="min-h-11 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
        >
          + New Campaign
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Kpi label="Total Campaigns" value={kpis.total} />
        <Kpi label="Outbound Calls Recorded" value={kpis.calls} />
        <Kpi label="Leads / Bookings Generated" value={kpis.leadsBookings} />
        <Kpi label="Playable Outbound Recordings" value={kpis.playable} />
      </div>
      {hiddenTest > 0 ? (
        <p className="text-xs text-zinc-500">{hiddenTest} outbound test call{hiddenTest === 1 ? '' : 's'} hidden (Hide Test Rows is on).</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {(['all', ...AGENTS] as const).map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => setAgentFilter(a)}
            className={
              'min-h-10 rounded-full border px-4 text-sm font-semibold ' +
              (agentFilter === a ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
            }
          >
            {a === 'all' ? 'All agents' : a}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2" data-testid="campaign-date-filter">
        <button
          type="button"
          onClick={() => {
            setDateMode('72h')
            setPickedDate('')
          }}
          aria-pressed={dateMode === '72h'}
          className={
            'min-h-10 rounded-full border px-4 text-sm font-semibold ' +
            (dateMode === '72h' ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
          }
        >
          Last 72h
        </button>
        <button
          type="button"
          onClick={() => {
            setDateMode('all')
            setPickedDate('')
          }}
          aria-pressed={dateMode === 'all'}
          className={
            'min-h-10 rounded-full border px-4 text-sm font-semibold ' +
            (dateMode === 'all' ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
          }
        >
          All dates
        </button>
        <label className="flex min-h-10 items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-300">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Date</span>
          <input
            type="date"
            value={pickedDate}
            aria-label="Show campaigns on a specific date"
            data-testid="campaign-date-picker"
            onChange={(e) => {
              const v = e.target.value
              setPickedDate(v)
              setDateMode(v ? 'date' : '72h')
            }}
            className={
              'min-h-8 rounded-lg border bg-zinc-950 px-2 text-sm text-zinc-100 outline-none [color-scheme:dark] ' +
              (dateMode === 'date' ? 'border-emerald-400/60' : 'border-zinc-700')
            }
          />
        </label>
        {dateMode === 'date' && pickedDate ? (
          <button
            type="button"
            onClick={() => {
              setPickedDate('')
              setDateMode('72h')
            }}
            className="min-h-10 rounded-full border border-zinc-600 px-3 text-sm font-semibold text-zinc-200"
          >
            Clear date
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter campaigns by status" data-testid="campaign-status-filters">
        {(['all', 'Pending', 'Finalizing', 'Completed'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            aria-pressed={statusFilter === st}
            className={
              'min-h-9 rounded-full border px-3 text-xs font-semibold ' +
              (statusFilter === st
                ? st === 'Pending'
                  ? 'border-amber-300/70 bg-amber-400/25 text-amber-100'
                  : st === 'Finalizing'
                    ? 'border-indigo-300/70 bg-indigo-500/25 text-indigo-100'
                    : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300')
            }
          >
            {st === 'all' ? 'All statuses (' + inDate.length + ')' : st + ' (' + statusCount(st) + ')'}
          </button>
        ))}
      </div>

      <p className="text-xs text-zinc-500" data-testid="campaign-date-filter-summary">
        {shown.length} campaign{shown.length === 1 ? '' : 's'}{' '}
        {dateMode === '72h'
          ? 'from the last 72 hours (Pending and Finalizing campaigns always shown)'
          : dateMode === 'date' && pickedDate
            ? 'on ' + formatCampaignDate(pickedDate)
            : 'across all dates'}
      </p>

      {shown.length === 0 ? (
        campaigns.length === 0 ? (
          <EmptyState
            title="No campaigns yet"
            detail="Tap + New Campaign to plan one. Outbound recordings are grouped here automatically by agent and date."
          />
        ) : (
          <EmptyState
            title={
              dateMode === 'date' && pickedDate
                ? 'No campaigns on ' + formatCampaignDate(pickedDate)
                : dateMode === '72h'
                  ? 'No campaigns in the last 72 hours'
                  : 'No campaigns match these filters'
            }
            detail="Tap All dates to see every campaign, or pick another date with the calendar."
          />
        )
      ) : (
        <div className="space-y-3">
          {shown.map((c) => (
            <CampaignCard
              key={c.id}
              campaign={c}
              open={openIds[c.id] ?? c.id === latestId}
              onToggle={() => setOpenIds((prev) => ({ ...prev, [c.id]: !(prev[c.id] ?? c.id === latestId) }))}
              onEdit={() => setEditing(c)}
              contacts={contacts}
              bookingPhones={bookingPhones}
              tags={tags}
              onTag={onTag}
              businessOverrides={businessOverrides}
              onEditBusiness={onEditBusiness}
              isBadLeadCall={isBadLeadCall}
              onMarkBadLeadCall={onMarkBadLeadCall}
              onRestoreBadLeadCall={onRestoreBadLeadCall}
            />
          ))}
        </div>
      )}

      {creating ? (
        <CampaignForm title="New Campaign" initial={emptyForm()} showCounts={false} onCancel={() => setCreating(false)} onSave={createCampaign} />
      ) : null}
      {editing ? (
        <CampaignForm
          title="Edit Campaign"
          initial={formFrom(editing)}
          showCounts
          onCancel={() => setEditing(null)}
          onSave={(v) => editCampaign(editing, v)}
        />
      ) : null}
    </section>
  )
}
