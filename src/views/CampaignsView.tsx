import { LiveIndicator } from '../components/LiveIndicator'
import { OPEN_ENGAGED_EVENT, takePendingEngagedFocus, type EngagedFocus } from '../lib/linkNotifications'
import { useEffect, useMemo, useState } from 'react'
import { formatDuration, formatTimestamp, pacificDateKey } from '../lib/dates'
import { countTestRows, field, isTestRow } from '../lib/fields'
import {
  buildCampaigns,
  campaignVmDroppedCount,
  isVmDroppedCall,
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
import { classifyCallOutcome, OUTCOME_LABEL, type CallOutcome } from '../lib/callOutcome'
import {
  buildCalledPhoneIndex,
  EMPTY_CALLED_LEADS,
  type CalledLeadState,
} from '../lib/calledLeads'
import { recallCallState, type RecallCallState } from '../lib/recall'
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
import { EngagedCallsSection, countEngagedCalls } from './EngagedCallsSection'

type Props = {
  /** Live campaign list from campaigns.json (falls back to the bundled seed). */
  seed?: Campaign[]
  lastUpdated?: Date | null
  live?: boolean
  pollSec?: number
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
  /** Las Vegas Leads rows, to match answered calls to their lead for Re-call resubmission. */
  leads?: BaserowRow[]
  /** Manual lead outcomes on this device (to know whether a re-called lead is queued). */
  calledLeads?: CalledLeadState
  /** Resubmit answered calls' leads back to the Leads list for re-calls. */
  onRecallCalls?: (calls: BaserowRow[], agent: CampaignAgent) => Promise<RecallResult>
  /** Demo Mode (sample data, no Baserow token). */
  demo?: boolean
  /** Re-fetch Baserow (Call Recordings + Las Vegas Leads) for the 45s+ Conversations live view. */
  onRefresh?: () => void
}

export type RecallResult = {
  /** Lead rows written to Baserow (or updated locally in demo). */
  queued: number
  /** Answered calls with no matching Las Vegas Leads row. */
  unmatched: number
  /** Leads skipped because they are marked Bad Lead. */
  badLeads: number
  /** Lead rows whose Baserow write failed. */
  failed: number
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

function Kpi({
  label,
  value,
  tone,
  valueTone,
  testId,
}: {
  label: string
  value: number | string
  tone?: string
  valueTone?: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={'rounded-2xl border px-3 py-3 ' + (tone ?? 'border-zinc-800 bg-zinc-900')}
    >
      <p className={'text-2xl font-bold tabular-nums ' + (valueTone ?? 'text-white')}>{value}</p>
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

/** Top-level Campaigns outcome filter across all campaigns. Non Answered = Voicemail + Not Answered. */
export type OutcomeScope = 'all' | 'answered' | 'non_answered' | 'vm_dropped'

/** True when a call belongs to the top-level Calls filter. VM Dropped = Notes contain vm_dropped (not vm_dropped=false). */
function inOutcomeScope(row: BaserowRow, scope: OutcomeScope): boolean {
  if (scope === 'all') return true
  if (scope === 'vm_dropped') return isVmDroppedCall(row)
  const outcome = classifyCallOutcome(row)
  if (scope === 'answered') return outcome === 'answered'
  return outcome !== 'answered'
}

function scopeLabel(scope: OutcomeScope): string {
  return scope === 'answered' ? 'Answered' : scope === 'non_answered' ? 'Non Answered' : scope === 'vm_dropped' ? 'VM Dropped' : ''
}

function campaignScopeCount(c: CampaignView, scope: OutcomeScope): number {
  return c.calls.filter((row) => inOutcomeScope(row, scope)).length
}

/** Small detail for a dropped voicemail: answered_by=... from Notes, if the drop runner logged it. */
function vmDroppedDetail(row: BaserowRow): string {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  const m = /answered_by=([a-z0-9_]+)/i.exec(notes)
  if (!m) return ''
  return 'answered by ' + m[1].replace(/_/g, ' ')
}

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

/** "VM - dropped" notification pill: shown on a campaign header (even while collapsed) and on each dropped call row. */
function VmDroppedBadge({ count, scope }: { count: number; scope: 'campaign' | 'call' }) {
  return (
    <span
      data-testid={scope === 'campaign' ? 'campaign-vm-dropped-badge' : 'call-vm-dropped-badge'}
      data-count={count}
      title={
        scope === 'campaign'
          ? count + ' voicemail drop' + (count === 1 ? '' : 's') + ' completed in this campaign'
          : 'Voicemail drop completed on this call'
      }
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-fuchsia-300/80 bg-fuchsia-500/25 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-fuchsia-100 shadow-[0_0_10px_rgba(217,70,239,0.35)]"
    >
      <span aria-hidden="true">📼</span>
      {scope === 'campaign' ? count + ' VM Drop' + (count === 1 ? '' : 's') : 'VM Dropped'}
    </span>
  )
}

/**
 * Dedicated "VM Dropped" section on every call card inside an expanded campaign (desktop + mobile):
 * purple "📼 VM Dropped" badge (+ answered_by detail when logged) when the call had a voicemail dropped,
 * muted "No" otherwise, so every call visibly shows its VM Dropped status.
 */
function CallVmDroppedSection({ row }: { row: BaserowRow }) {
  const dropped = isVmDroppedCall(row)
  const detail = dropped ? vmDroppedDetail(row) : ''
  return (
    <div
      data-testid="call-vm-dropped-section"
      data-vm-dropped={dropped ? 'true' : 'false'}
      className={
        'mt-2 flex min-h-9 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl border px-3 py-1.5 ' +
        (dropped ? 'border-fuchsia-400/40 bg-fuchsia-500/10' : 'border-zinc-800 bg-zinc-900/60')
      }
    >
      <span className={'shrink-0 text-[11px] font-semibold uppercase tracking-wide ' + (dropped ? 'text-fuchsia-200' : 'text-zinc-400')}>
        VM Dropped
      </span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
        {dropped ? (
          <>
            <span
              data-testid="call-vm-dropped-badge"
              data-count={1}
              title="Voicemail drop completed on this call"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-fuchsia-300/80 bg-fuchsia-500/25 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-fuchsia-100 shadow-[0_0_10px_rgba(217,70,239,0.35)]"
            >
              <span aria-hidden="true">📼</span>
              VM Dropped
            </span>
            {detail ? (
              <span className="whitespace-nowrap text-[11px] text-fuchsia-200/80" data-testid="call-vm-dropped-detail">
                {detail}
              </span>
            ) : null}
          </>
        ) : (
          <span data-testid="call-vm-dropped-no" className="text-sm font-semibold text-zinc-500">
            No
          </span>
        )}
      </span>
    </div>
  )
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
  recallState,
  onRecall,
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
  recallState?: RecallCallState
  onRecall?: (calls: BaserowRow[]) => Promise<RecallResult>
}) {
  const { row, bucket, manual, outcome } = call
  const [recallBusy, setRecallBusy] = useState(false)
  const [recallNote, setRecallNote] = useState('')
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
      <CallVmDroppedSection row={row} />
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
      {outcome === 'answered' && onRecall && recallState ? (
        <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="call-recall-row">
          {recallState === 'queued' ? (
            <span
              data-testid="call-recall-queued"
              className="inline-flex min-h-9 items-center rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200"
            >
              ↩ Queued for Re-call
            </span>
          ) : recallState === 'bad_lead' ? (
            <span className="text-xs text-zinc-500" data-testid="call-recall-bad">
              Bad Lead — not re-called
            </span>
          ) : (
            <button
              type="button"
              disabled={recallBusy}
              data-testid="call-recall-button"
              title="Send this answered lead back to the Leads list (To Call) so it can be called again"
              onClick={async () => {
                setRecallBusy(true)
                setRecallNote('')
                try {
                  const res = await onRecall([row])
                  if (res.unmatched > 0) setRecallNote('No matching lead in Las Vegas Leads for this call.')
                  else if (res.failed > 0) setRecallNote('Baserow could not be updated. Try again.')
                } catch {
                  setRecallNote('Baserow could not be updated. Try again.')
                } finally {
                  setRecallBusy(false)
                }
              }}
              className="inline-flex min-h-9 items-center rounded-xl border border-sky-400/50 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200 disabled:opacity-50"
            >
              {recallBusy ? 'Queuing…' : '↩ Re-call'}
            </button>
          )}
          {recallNote ? (
            <span className="text-xs text-rose-300" data-testid="call-recall-note">
              {recallNote}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

type RecallSummary = {
  answered: number
  ready: BaserowRow[]
  /** Answered calls with no matching lead (reported after resubmitting, never crash). */
  noLeadCalls: BaserowRow[]
  queued: number
  noLead: number
  bad: number
}

/** Compact "↩ Re-call" action on a campaign card (visible while collapsed) for its answered calls. */
function CampaignRecallAction({ summary, onRecall }: { summary: RecallSummary; onRecall: (calls: BaserowRow[]) => Promise<RecallResult> }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const ready = summary.ready.length
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="campaign-recall-action">
      {ready > 0 ? (
        confirm ? (
          <>
            <span className="text-xs text-zinc-300">
              Resubmit {ready} answered lead{ready === 1 ? '' : 's'} to Leads for re-call?
            </span>
            <button
              type="button"
              disabled={busy}
              data-testid="campaign-recall-confirm"
              onClick={async () => {
                setBusy(true)
                setNote('')
                try {
                  const res = await onRecall([...summary.ready, ...summary.noLeadCalls])
                  const parts: string[] = []
                  if (res.unmatched > 0) parts.push(res.unmatched + ' call' + (res.unmatched === 1 ? '' : 's') + ' had no matching lead')
                  if (res.badLeads > 0) parts.push(res.badLeads + ' Bad Lead skipped')
                  if (res.failed > 0) parts.push(res.failed + ' could not be saved to Baserow')
                  setNote(parts.join(' · '))
                } catch {
                  setNote('Baserow could not be updated. Try again.')
                } finally {
                  setBusy(false)
                  setConfirm(false)
                }
              }}
              className="inline-flex min-h-9 items-center rounded-xl bg-sky-500 px-3 text-xs font-semibold text-zinc-950 disabled:opacity-50"
            >
              {busy ? 'Queuing…' : 'Yes, re-call'}
            </button>
            <button
              type="button"
              disabled={busy}
              data-testid="campaign-recall-cancel"
              onClick={() => setConfirm(false)}
              className="inline-flex min-h-9 items-center rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid="campaign-recall-button"
            title="Send this campaign's answered leads back to the Leads list (To Call) so they can be called again"
            onClick={() => {
              setNote('')
              setConfirm(true)
            }}
            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-sky-400/50 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200"
          >
            ↩ Re-call{ready > 1 ? ' (' + ready + ')' : ''}
          </button>
        )
      ) : summary.queued > 0 ? (
        <span
          data-testid="campaign-recall-queued"
          className="inline-flex min-h-9 items-center rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200"
        >
          ↩ Queued for Re-call{summary.queued > 1 ? ' (' + summary.queued + ')' : ''}
        </span>
      ) : (
        <span className="text-xs text-zinc-500" data-testid="campaign-recall-unavailable">
          {summary.bad > 0 && summary.noLead === 0
            ? 'Answered lead' + (summary.bad === 1 ? ' is' : 's are') + ' marked Bad Lead — not re-called'
            : 'Answered call' + (summary.answered === 1 ? ' has' : 's have') + ' no matching lead in Las Vegas Leads'}
        </span>
      )}
      {note ? (
        <span className="text-xs text-amber-200" data-testid="campaign-recall-note">
          {note}
        </span>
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

function formatRelativeAge(lastUpdated: Date | null, nowMs: number): string {
  if (!lastUpdated) return 'syncing…'
  const sec = Math.max(0, Math.floor((nowMs - lastUpdated.getTime()) / 1000))
  if (sec < 2) return 'Updated just now'
  if (sec < 60) return `Updated ${sec}s ago`
  const min = Math.floor(sec / 60)
  return `Updated ${min}m ago`
}

function formatShortTime(row: BaserowRow): string {
  const t = recordedTime(row)
  if (t == null) return ''
  return new Date(t).toLocaleTimeString('en-US', {
    timeZone: 'America/Los_Angeles',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function latestCallTickerText(
  row: BaserowRow,
  allCalls: BaserowRow[],
  contacts: ContactMap,
  businessOverrides: BusinessOverrides,
): string {
  const notes = parseCallNotes(field(row, 'Summary', 'summary', 'Notes', 'notes'))
  let title = callTitle(row, notes, contacts)
  const phoneDigits = rowPhone(row).replace(/\D/g, '').slice(-10)
  if (phoneDigits) {
    const override = businessOverrides[phoneDigits]
    if (override) {
      title = override
    } else if (/^\+?\d[\d\s()\-]{6,}$/.test(title) || /^(?:Outbound|Inbound) Call\b/i.test(title) || title === 'Unknown caller') {
      // Companion vm_drop rows sometimes omit Business_Name; borrow it from the primary call on the same phone.
      const peer = allCalls.find((r) => {
        if (r.id === row.id) return false
        const p = rowPhone(r).replace(/\D/g, '').slice(-10)
        return p === phoneDigits && Boolean(field(r, 'Business_Name', 'business_name', 'Caller_Name', 'caller_name', 'Name', 'name').trim())
      })
      if (peer) {
        const peerNotes = parseCallNotes(field(peer, 'Summary', 'summary', 'Notes', 'notes'))
        title = callTitle(peer, peerNotes, contacts)
      }
    }
  }
  const outcome = OUTCOME_LABEL[classifyCallOutcome(row)]
  const vm = isVmDroppedCall(row) ? ' · VM Dropped' : ''
  const when = formatShortTime(row)
  return `${title} · ${outcome}${vm}${when ? ' · ' + when : ''}`
}

function CampaignLiveProgressBar({
  campaign,
  lastUpdated,
  live,
  pollSec,
  nowMs,
  contacts,
  businessOverrides,
}: {
  campaign: CampaignView
  lastUpdated: Date | null
  live: boolean
  pollSec: number
  nowMs: number
  contacts: ContactMap
  businessOverrides: BusinessOverrides
}) {
  const lp = campaign.liveProgress
  const isPending = campaign.status === 'Pending' || campaign.status === 'Active'
  const isFinalizing = campaign.status === 'Finalizing'
  const isCompleted = campaign.status === 'Completed'

  if (!isPending && !isFinalizing && !isCompleted) return null

  if (isCompleted) {
    const recText =
      lp.recordingsExpected > 0
        ? ` · ${lp.recordingsUploaded} / ${lp.recordingsExpected} Drive recording${lp.recordingsExpected === 1 ? '' : 's'}`
        : campaign.playable > 0
          ? ` · ${campaign.playable} playable recording${campaign.playable === 1 ? '' : 's'}`
          : ''
    return (
      <div
        className="mt-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2"
        data-testid="campaign-completed-progress"
        data-stage="completed"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-200">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
            Completed · {lp.primaryCalls} / {lp.targetCalls || lp.primaryCalls} leads{recText}
          </span>
          <span className="font-semibold tabular-nums text-emerald-300">100%</span>
        </div>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-950/80">
          <div className="h-full w-full rounded-full bg-emerald-400/90" />
        </div>
      </div>
    )
  }

  const barWidth = Math.max(isPending ? 6 : 10, Math.min(100, lp.percent))
  const latestText = lp.latestCall ? latestCallTickerText(lp.latestCall, campaign.calls, contacts, businessOverrides) : null
  const ageText = formatRelativeAge(lastUpdated, nowMs)

  return (
    <div
      className={
        'mt-3 rounded-xl border p-3 ' +
        (isPending
          ? 'border-amber-400/35 bg-gradient-to-br from-amber-500/12 via-zinc-900/90 to-zinc-950/90'
          : 'border-indigo-400/40 bg-gradient-to-br from-indigo-500/15 via-zinc-900/90 to-zinc-950/90')
      }
      data-testid="campaign-live-progress"
      data-stage={isPending ? 'pending' : 'finalizing'}
      data-percent={lp.percent}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div
          className={
            'flex min-w-0 items-center gap-2 text-xs font-semibold sm:text-sm ' +
            (isPending ? 'text-amber-100' : 'text-indigo-100')
          }
          data-testid={isFinalizing ? 'campaign-finalizing-banner' : 'campaign-pending-banner'}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
            <span
              className={
                'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ' +
                (isPending ? 'bg-emerald-400' : 'bg-sky-400')
              }
            />
            <span
              className={
                'relative inline-flex h-2.5 w-2.5 rounded-full ' +
                (isPending ? 'bg-emerald-400' : 'bg-sky-400')
              }
            />
          </span>
          <span className="truncate">
            {isPending ? 'Live · ' : 'Finalizing · '}
            {lp.stageLabel}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={
              'rounded-full border px-2 py-0.5 text-xs font-bold tabular-nums ' +
              (isPending
                ? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
                : 'border-indigo-400/40 bg-indigo-400/15 text-indigo-200')
            }
          >
            {lp.percent}%
          </span>
        </div>
      </div>

      {/* Animated live transmission progress bar */}
      <div
        className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/95 ring-1 ring-inset ring-white/5"
        role="progressbar"
        aria-valuenow={lp.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={lp.stageLabel}
      >
        <div
          className={
            'relative h-full overflow-hidden rounded-full transition-[width] duration-700 ease-out ' +
            (isPending
              ? 'bg-gradient-to-r from-amber-400 via-emerald-400 to-emerald-300'
              : 'bg-gradient-to-r from-indigo-500 via-sky-400 to-indigo-300')
          }
          style={{ width: barWidth + '%' }}
        >
          <span
            className="live-progress-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Compact 3-stage pipeline trail */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium">
        <span className={isPending ? 'text-amber-200' : 'text-emerald-300'}>
          {isPending ? '●' : '✓'} Dialing ({lp.primaryCalls}/{lp.targetCalls || lp.primaryCalls})
        </span>
        <span className="text-zinc-600" aria-hidden="true">
          →
        </span>
        <span className={isFinalizing ? 'text-indigo-200' : 'text-zinc-500'}>
          {isFinalizing ? '●' : '○'} Drive Sync
          {lp.recordingsExpected > 0 ? ` (${lp.recordingsUploaded}/${lp.recordingsExpected})` : ''}
        </span>
        <span className="text-zinc-600" aria-hidden="true">
          →
        </span>
        <span className="text-zinc-500">○ Completed</span>
      </div>

      {/* Latest call ticker + live sync heartbeat */}
      <div className="mt-2 flex flex-col gap-1 border-t border-white/10 pt-2 text-[11px] sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 truncate text-zinc-200" data-testid="campaign-live-ticker">
          {latestText ? (
            <>
              <span className="font-semibold text-zinc-400">Latest: </span>
              {latestText}
            </>
          ) : (
            <span className="text-zinc-400">Waiting for first call result from dialer…</span>
          )}
        </p>
        <span className="shrink-0 text-zinc-400 tabular-nums" data-testid="campaign-live-heartbeat">
          {live ? `Live · syncing every ${pollSec}s · ${ageText}` : `Demo · ${ageText}`}
        </span>
      </div>
    </div>
  )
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
  outcomeScope = 'all',
  recallStates,
  onRecall,
  lastUpdated = null,
  live = true,
  pollSec = 8,
  nowMs = Date.now(),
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
  /** Top-level outcome filter: narrows this campaign's call list to Answered or Non Answered calls. */
  outcomeScope?: OutcomeScope
  /** Re-call state per answered call row id. */
  recallStates?: Map<number, RecallCallState>
  onRecall?: (calls: BaserowRow[], agent: CampaignAgent) => Promise<RecallResult>
  lastUpdated?: Date | null
  live?: boolean
  pollSec?: number
  nowMs?: number
}) {
  // Open on All so every call in the campaign (and its recording) is visible right away.
  const [filter, setFilter] = useState<CallFilter>('all')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(PAGE_SIZE)
  const target = campaign.targetCalls || campaign.callsMade
  const isPending = campaign.status === 'Pending' || campaign.status === 'Active'
  const isFinalizing = campaign.status === 'Finalizing'
  // "VM - dropped" notification: campaign.vmDroppedCount / vmDroppedAt, or any call row whose Notes contain vm_dropped.
  const vmDropped = campaignVmDroppedCount(campaign)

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

  const recallSummary = useMemo<RecallSummary | null>(() => {
    if (!recallStates) return null
    const answered = tagged.filter((c) => c.outcome === 'answered')
    if (answered.length === 0) return null
    const s: RecallSummary = { answered: answered.length, ready: [], noLeadCalls: [], queued: 0, noLead: 0, bad: 0 }
    for (const c of answered) {
      const st = recallStates.get(c.row.id) ?? 'no_lead'
      if (st === 'ready') s.ready.push(c.row)
      else if (st === 'queued') s.queued += 1
      else if (st === 'bad_lead') s.bad += 1
      else {
        s.noLead += 1
        s.noLeadCalls.push(c.row)
      }
    }
    return s
  }, [tagged, recallStates])
  const scopeCount = tagged.filter((c) => inOutcomeScope(c.row, outcomeScope)).length
  const q = query.trim().toLowerCase()
  const qDigits = q.replace(/\D/g, '')
  const filtered = useMemo(() => {
    return tagged.filter((c) => {
      if (filter === 'prospects' && c.bucket !== 'prospect') return false
      if (filter === 'interested' && c.bucket !== 'interested') return false
      if (!inOutcomeScope(c.row, outcomeScope)) return false
      if ((filter === 'answered' || filter === 'voicemail' || filter === 'not_answered') && c.outcome !== filter) return false
      if (!q) return true
      const text = searchText(c.row, contacts)
      if (text.includes(q)) return true
      return qDigits.length >= 3 && text.replace(/\D/g, '').includes(qDigits)
    })
  }, [tagged, filter, q, qDigits, contacts, outcomeScope])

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
            {vmDropped > 0 ? <VmDroppedBadge count={vmDropped} scope="campaign" /> : null}
          </div>
        </div>

        <CampaignLiveProgressBar
          campaign={campaign}
          lastUpdated={lastUpdated}
          live={live}
          pollSec={pollSec}
          nowMs={nowMs}
          contacts={contacts}
          businessOverrides={businessOverrides}
        />

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="campaign-outcome-counts">
          <HeaderCount label="Answered" value={counts.answered} tone="border-emerald-500/30 bg-emerald-500/10 text-emerald-200" />
          <HeaderCount label="VM Drops" value={vmDropped} tone="border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-200" />
          <HeaderCount label="Voicemail" value={counts.voicemail} tone="border-amber-400/30 bg-amber-400/10 text-amber-200" />
          <HeaderCount label="Not Answered" value={counts.not_answered} tone="border-slate-400/30 bg-slate-500/15 text-slate-200" />
        </div>
          <p className="mt-1.5 text-xs text-zinc-400" data-testid="campaign-outcome-line">
            {isPending ? (
              <span className="font-semibold text-amber-200" data-testid="campaign-pending-progress">
                {campaign.callsMade} / {campaign.targetCalls || campaign.callsMade} calls ·{' '}
              </span>
            ) : null}
            {counts.all} call{counts.all === 1 ? '' : 's'} · {counts.answered} Answered · {vmDropped} VM Drop{vmDropped === 1 ? '' : 's'} · {counts.voicemail} Voicemail ·{' '}
            {counts.not_answered} Not Answered
            {counts.prospects + counts.interested > 0 ? ' · ' + counts.prospects + ' prospects · ' + counts.interested + ' interested' : ''}
          </p>
          {outcomeScope !== 'all' ? (
            <span
              className={
                'mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ' +
                (outcomeScope === 'answered'
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : outcomeScope === 'vm_dropped'
                    ? 'border-fuchsia-300/80 bg-fuchsia-500/25 text-fuchsia-100'
                    : 'border-amber-400/60 bg-amber-400/15 text-amber-200')
              }
              data-testid="campaign-scope-badge"
              data-scope={outcomeScope}
            >
              {scopeCount} {scopeLabel(outcomeScope)} call{scopeCount === 1 ? '' : 's'}
            </span>
          ) : null}
      </button>

      {recallSummary && onRecall ? (
        <CampaignRecallAction summary={recallSummary} onRecall={(calls) => onRecall(calls, campaign.agent)} />
      ) : null}

      {open ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Metric label="Calls / Target" value={campaign.callsMade + ' / ' + target} />
            <Metric label="VM Drops" value={vmDropped} />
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
        data-testid="campaign-expand-toggle"
        className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
      >
        <span>
          {open ? 'Minimize' : 'Maximize'} · {open ? 'hide' : 'show'} calls · {counts.answered} answered · {vmDropped} VM drops · {counts.voicemail} voicemail · {counts.not_answered} not answered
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
            {outcomeScope !== 'all' ? (
              <p className="text-xs text-zinc-400" data-testid="campaign-scope-note">
                Filtered by <span className="font-semibold text-zinc-200">{scopeLabel(outcomeScope)}</span> across all campaigns · showing{' '}
                {scopeCount} of {counts.all} call{counts.all === 1 ? '' : 's'}
                {outcomeScope === 'non_answered'
                  ? ' (' + counts.voicemail + ' Voicemail · ' + counts.not_answered + ' Not Answered — each call keeps its own badge)'
                  : ''}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Filter campaign calls by outcome" data-testid="campaign-outcome-filters">
              {pill('all', outcomeScope === 'all' ? 'All' : 'All ' + scopeLabel(outcomeScope), scopeCount, 'border-sky-400/60 bg-sky-500/20 text-sky-200', 'whitespace-normal px-1 text-xs leading-tight sm:text-sm')}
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
              ) : filter !== 'all' || outcomeScope !== 'all' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                  <p className="text-sm text-zinc-400">
                    {filter === 'prospects'
                      ? counts.interested > 0
                        ? 'No prospects yet · ' + counts.interested + ' interested'
                        : 'No prospects or interested calls yet'
                      : filter === 'interested'
                        ? 'No interested calls yet'
                        : filter === 'all'
                          ? 'No ' + scopeLabel(outcomeScope) + ' calls in this campaign'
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
                      {outcomeScope === 'all' ? 'View all ' + counts.all + ' calls' : 'View ' + scopeCount + ' ' + scopeLabel(outcomeScope) + ' calls'}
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
                  <OutboundCallCard key={c.row.id} call={c} contacts={contacts} onTag={onTag} businessOverrides={businessOverrides} onEditBusiness={onEditBusiness} isBadLeadCall={isBadLeadCall} onMarkBadLeadCall={onMarkBadLeadCall} onRestoreBadLeadCall={onRestoreBadLeadCall} recallState={c.outcome === 'answered' && recallStates ? recallStates.get(c.row.id) ?? 'no_lead' : undefined} onRecall={onRecall ? (calls) => onRecall(calls, campaign.agent) : undefined} />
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

const toolbarSelect =
  'h-8 min-w-0 cursor-pointer rounded-md bg-transparent pr-1 text-xs font-semibold text-zinc-100 outline-none [color-scheme:dark]'

function toolbarField(active: boolean): string {
  return (
    'flex h-9 items-center gap-1.5 rounded-lg border px-2 ' +
    (active ? 'border-emerald-400/60 bg-emerald-500/10' : 'border-zinc-700 bg-zinc-950/70')
  )
}

const CAMPAIGNS_PER_PAGE = 10

/** Page numbers to show: all when <= 7 pages, otherwise 1 … window around current … last. */
function pageNumbers(current: number, total: number): (number | 'gap')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | 'gap')[] = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) out.push('gap')
  for (let i = start; i <= end; i += 1) out.push(i)
  if (end < total - 1) out.push('gap')
  out.push(total)
  return out
}

export function CampaignsView({
  recordings,
  bookings,
  hideTest = false,
  seed,
  lastUpdated = null,
  live = true,
  pollSec = 10,
  contacts = {},
  businessOverrides = {},
  onEditBusiness,
  isBadLeadCall,
  onMarkBadLeadCall,
  onRestoreBadLeadCall,
  leads = [],
  calledLeads = EMPTY_CALLED_LEADS,
  onRecallCalls,
  demo = false,
  onRefresh,
}: Props) {
  // Campaigns sub-navigation: Overview (campaign list) | 45s+ Conversations.
  const [subView, setSubView] = useState<'overview' | 'engaged'>('overview')
  // Notification bell "Listen / Call Details": open the 45s+ Conversations sub-view on that call.
  const [engagedFocus, setEngagedFocus] = useState<EngagedFocus | null>(null)
  useEffect(() => {
    const pending = takePendingEngagedFocus()
    if (pending) {
      setEngagedFocus(pending)
      setSubView('engaged')
    }
    const onFocus = (e: Event) => {
      const d = (e as CustomEvent<EngagedFocus>).detail
      takePendingEngagedFocus()
      setEngagedFocus(d ? { ...d, nonce: Date.now() } : { business: '', phone: '', recordingRowId: null, nonce: Date.now() })
      setSubView('engaged')
    }
    window.addEventListener(OPEN_ENGAGED_EVENT, onFocus)
    return () => window.removeEventListener(OPEN_ENGAGED_EVENT, onFocus)
  }, [])
  const engagedCount = useMemo(() => countEngagedCalls(recordings, leads, true), [recordings, leads])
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
  // Outcome filter across all campaigns: All (default) / Answered / Non Answered (Voicemail + Not Answered).
  const [outcomeScope, setOutcomeScope] = useState<OutcomeScope>('all')
  // Pagination: 10 campaigns per page.
  const [page, setPage] = useState(1)
  const filtersActive = agentFilter !== 'all' || statusFilter !== 'all' || outcomeScope !== 'all' || dateMode !== '72h'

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
  const anyLive = useMemo(() => campaigns.some(isLiveStatus), [campaigns])
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!anyLive) return
    setNowMs(Date.now())
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [anyLive, lastUpdated])
  const bookingPhones = useMemo(() => bookingPhoneSet(bookings), [bookings])
  // Re-call state of every answered campaign call (matched to its Las Vegas Leads row).
  const recallStates = useMemo<Map<number, RecallCallState> | undefined>(() => {
    if (!onRecallCalls) return undefined
    const index = buildCalledPhoneIndex(recordings)
    const map = new Map<number, RecallCallState>()
    for (const c of campaigns) {
      for (const row of c.calls) {
        if (map.has(row.id) || classifyCallOutcome(row) !== 'answered') continue
        map.set(row.id, recallCallState(row, leads, index, calledLeads).state)
      }
    }
    return map
  }, [campaigns, recordings, leads, calledLeads, onRecallCalls])

  const byAgent = campaigns.filter((c) => agentFilter === 'all' || c.agent === agentFilter)
  const inDate = byAgent.filter((c) => campaignMatchesDateFilter(c, dateMode, pickedDate))
  const inScope = inDate.filter((c) => {
    if (statusFilter === 'all') return true
    if (statusFilter === 'Pending') return c.status === 'Pending' || c.status === 'Active'
    return c.status === statusFilter
  })
  // Outcome pill counts: calls across every campaign in the current agent / date / status scope.
  const outcomeCounts = (() => {
    let all = 0
    let answered = 0
    let vmDropped = 0
    for (const c of inScope) {
      for (const row of c.calls) {
        all += 1
        if (classifyCallOutcome(row) === 'answered') answered += 1
        if (isVmDroppedCall(row)) vmDropped += 1
      }
    }
    return { all, answered, non_answered: all - answered, vm_dropped: vmDropped }
  })()
  const shown = outcomeScope === 'all' ? inScope : inScope.filter((c) => campaignScopeCount(c, outcomeScope) > 0)
  const shownScopeCalls = shown.reduce((sum, c) => sum + campaignScopeCount(c, outcomeScope), 0)
  // When the outcome filter finds nothing in the current date window, see if older campaigns have matching calls.
  const matchesOutsideDate =
    outcomeScope === 'all' || dateMode === 'all'
      ? 0
      : byAgent
          .filter((c) => {
            if (statusFilter === 'all') return true
            if (statusFilter === 'Pending') return c.status === 'Pending' || c.status === 'Active'
            return c.status === statusFilter
          })
          .reduce((sum, c) => sum + campaignScopeCount(c, outcomeScope), 0)
  const statusCount = (s: 'Pending' | 'Finalizing' | 'Completed') =>
    inDate.filter((c) => (s === 'Pending' ? c.status === 'Pending' || c.status === 'Active' : c.status === s)).length
  // Every campaign starts collapsed (minimized); the user expands the ones they want to view.
  // openIds lives in this component's state, so silent background refreshes never collapse a campaign
  // the user expanded.

  const totalPages = Math.max(1, Math.ceil(shown.length / CAMPAIGNS_PER_PAGE))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pageStart = (currentPage - 1) * CAMPAIGNS_PER_PAGE
  const pageItems = shown.slice(pageStart, pageStart + CAMPAIGNS_PER_PAGE)

  // Back to page 1 whenever a filter changes.
  useEffect(() => {
    setPage(1)
  }, [dateMode, pickedDate, statusFilter, outcomeScope, agentFilter])
  // Clamp if the list shrinks (e.g. after a background refresh).
  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const kpis = {
    total: campaigns.length,
    calls: outbound.length,
    liveHumans: outbound.filter((row) => classifyCallOutcome(row) === 'answered').length,
    vmDrops: Math.max(
      outbound.filter(isVmDroppedCall).length,
      campaigns.reduce((sum, c) => sum + campaignVmDroppedCount(c), 0),
    ),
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
            <LiveIndicator lastUpdated={lastUpdated} live={live} pollSec={anyLive ? 8 : pollSec} />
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

      <div
        className="flex w-full gap-1 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-1 sm:w-auto sm:inline-flex"
        role="tablist"
        aria-label="Campaigns sections"
        data-testid="campaigns-subnav"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'overview'}
          onClick={() => setSubView('overview')}
          data-testid="campaigns-subnav-overview"
          className={
            'min-h-11 flex-1 rounded-xl px-4 text-sm font-semibold sm:flex-none ' +
            (subView === 'overview' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-300 hover:bg-zinc-800')
          }
        >
          Overview / Campaigns
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'engaged'}
          onClick={() => setSubView('engaged')}
          data-testid="campaigns-subnav-engaged"
          className={
            'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold sm:flex-none ' +
            (subView === 'engaged' ? 'bg-emerald-500 text-zinc-950' : 'text-zinc-300 hover:bg-zinc-800')
          }
        >
          45s+ Conversations
          <span
            data-testid="engaged-badge-count"
            className={
              'inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold ' +
              (subView === 'engaged' ? 'bg-zinc-950/20 text-zinc-950' : 'bg-emerald-500/20 text-emerald-200')
            }
          >
            {engagedCount}
          </span>
        </button>
      </div>

      {subView === 'engaged' ? (
        <EngagedCallsSection
          recordings={recordings}
          leads={leads}
          excludeTest
          demo={demo}
          lastUpdated={lastUpdated}
          onRefresh={onRefresh}
          focus={engagedFocus}
        />
      ) : (
      <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="campaigns-kpi-strip">
        <Kpi label="Total Campaigns" value={kpis.total} testId="kpi-total-campaigns" />
        <Kpi label="Outbound Calls" value={kpis.calls} testId="kpi-outbound-calls" />
        <Kpi
          label="Live Humans"
          value={kpis.liveHumans}
          tone="border-emerald-500/35 bg-emerald-500/10"
          valueTone="text-emerald-200"
          testId="kpi-live-humans"
        />
        <Kpi
          label="VM Drops"
          value={kpis.vmDrops}
          tone="border-fuchsia-400/45 bg-fuchsia-500/15"
          valueTone="text-fuchsia-200"
          testId="kpi-vm-drops"
        />
        <Kpi label="Leads / Bookings" value={kpis.leadsBookings} testId="kpi-leads-bookings" />
        <Kpi label="Playable Audio" value={kpis.playable} testId="kpi-playable-audio" />
      </div>
      <div
        className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-2"
        role="group"
        aria-label="Campaign filters"
        data-testid="campaign-filter-toolbar"
      >
        <label className={toolbarField(agentFilter !== 'all')}>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Agent</span>
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value as 'all' | CampaignAgent)}
            aria-label="Filter campaigns by agent"
            data-testid="campaign-agent-select"
            className={toolbarSelect}
          >
            <option value="all">All agents</option>
            {AGENTS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className={toolbarField(statusFilter !== 'all')}>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Status</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'Pending' | 'Finalizing' | 'Completed')}
            aria-label="Filter campaigns by status"
            data-testid="campaign-status-select"
            className={toolbarSelect}
          >
            <option value="all">All statuses ({inDate.length})</option>
            <option value="Pending">Pending ({statusCount('Pending')})</option>
            <option value="Finalizing">Finalizing ({statusCount('Finalizing')})</option>
            <option value="Completed">Completed ({statusCount('Completed')})</option>
          </select>
        </label>

        <label className={toolbarField(outcomeScope !== 'all')} data-testid="campaign-outcome-scope-filters">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Calls</span>
          <select
            value={outcomeScope}
            onChange={(e) => setOutcomeScope(e.target.value as OutcomeScope)}
            aria-label="Filter calls across all campaigns by outcome"
            data-testid="campaign-outcome-scope-select"
            className={toolbarSelect}
          >
            <option value="all">All calls ({outcomeCounts.all})</option>
            <option value="answered">Answered ({outcomeCounts.answered})</option>
            <option value="non_answered">Non Answered ({outcomeCounts.non_answered})</option>
            <option value="vm_dropped">VM Dropped ({outcomeCounts.vm_dropped})</option>
          </select>
        </label>

        <label className={toolbarField(dateMode !== '72h')} data-testid="campaign-date-filter">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Date</span>
          <select
            value={dateMode}
            onChange={(e) => {
              const v = e.target.value as '72h' | 'all' | 'date'
              if (v === 'date') {
                if (pickedDate) setDateMode('date')
                return
              }
              setDateMode(v)
              setPickedDate('')
            }}
            aria-label="Filter campaigns by date range"
            data-testid="campaign-date-select"
            className={toolbarSelect}
          >
            <option value="72h">Last 72h</option>
            <option value="all">All dates</option>
            {dateMode === 'date' && pickedDate ? <option value="date">{formatCampaignDate(pickedDate)}</option> : null}
          </select>
          <input
            type="date"
            value={pickedDate}
            aria-label="Show campaigns on a specific date"
            title="Pick a specific date"
            data-testid="campaign-date-picker"
            onChange={(e) => {
              const v = e.target.value
              setPickedDate(v)
              setDateMode(v ? 'date' : '72h')
            }}
            className={
              'h-8 w-[8.6rem] rounded-md border bg-zinc-950 px-1.5 text-xs text-zinc-100 outline-none [color-scheme:dark] ' +
              (dateMode === 'date' ? 'border-emerald-400/60' : 'border-zinc-700')
            }
          />
        </label>

        {filtersActive ? (
          <button
            type="button"
            onClick={() => {
              setAgentFilter('all')
              setStatusFilter('all')
              setOutcomeScope('all')
              setDateMode('72h')
              setPickedDate('')
            }}
            data-testid="campaign-filters-reset"
            className="ml-auto min-h-8 rounded-lg border border-zinc-700 px-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-500"
          >
            Reset
          </button>
        ) : null}
      </div>

      <p className="-mt-2 text-xs text-zinc-500" data-testid="campaign-date-filter-summary">
        {shown.length} campaign{shown.length === 1 ? '' : 's'} ·{' '}
        {dateMode === '72h'
          ? 'Last 72h'
          : dateMode === 'date' && pickedDate
            ? formatCampaignDate(pickedDate)
            : 'All dates'}
        {statusFilter !== 'all' ? ' · ' + statusFilter : ''}
        {agentFilter !== 'all' ? ' · ' + agentFilter : ''}
        {outcomeScope !== 'all'
          ? ' · ' + shownScopeCalls + ' ' + scopeLabel(outcomeScope) + ' call' + (shownScopeCalls === 1 ? '' : 's') +
            (outcomeScope === 'non_answered' ? ' (Voicemail + Not Answered)' : '')
          : ''}
        {hiddenTest > 0 ? ' · ' + hiddenTest + ' test hidden' : ''}
      </p>

      {shown.length === 0 ? (
        campaigns.length === 0 ? (
          <EmptyState
            title="No campaigns yet"
            detail="Tap + New Campaign to plan one. Outbound recordings are grouped here automatically by agent and date."
          />
        ) : outcomeScope !== 'all' && inScope.length > 0 ? (
          <div
            className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-10 text-center"
            data-testid="campaign-outcome-scope-empty"
          >
            <p className="text-base font-semibold text-zinc-100">
              No {scopeLabel(outcomeScope)} calls
              {dateMode === '72h' ? ' in the last 72 hours' : dateMode === 'date' && pickedDate ? ' on ' + formatCampaignDate(pickedDate) : ''}
            </p>
            <p className="mt-1 text-sm text-zinc-400">
              {matchesOutsideDate > 0
                ? matchesOutsideDate + ' ' + scopeLabel(outcomeScope) + ' call' + (matchesOutsideDate === 1 ? '' : 's') + ' in campaigns outside this date range.'
                : 'None of the campaigns in this view have ' + scopeLabel(outcomeScope) + ' calls.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {dateMode !== 'all' ? (
                <button
                  type="button"
                  onClick={() => {
                    setDateMode('all')
                    setPickedDate('')
                  }}
                  data-testid="campaign-outcome-scope-show-all-dates"
                  className="min-h-10 rounded-full border border-emerald-400/60 bg-emerald-500/20 px-4 text-sm font-semibold text-emerald-200"
                >
                  Show all dates{matchesOutsideDate > 0 ? ' (' + matchesOutsideDate + ')' : ''}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOutcomeScope('all')}
                className="min-h-10 rounded-full border border-sky-400/50 bg-sky-500/15 px-4 text-sm font-semibold text-sky-200"
              >
                Show all calls
              </button>
            </div>
          </div>
        ) : (
          <EmptyState
            title={
              dateMode === 'date' && pickedDate
                ? 'No campaigns on ' + formatCampaignDate(pickedDate)
                : dateMode === '72h'
                  ? 'No campaigns in the last 72 hours'
                  : 'No campaigns match these filters'
            }
            detail="Choose All dates in the Date filter to see every campaign, or pick another date with the calendar."
          />
        )
      ) : (
        <div className="space-y-3">
          {pageItems.map((c) => (
            <CampaignCard
              key={c.id + ':' + outcomeScope}
              outcomeScope={outcomeScope}
              campaign={c}
              open={openIds[c.id] ?? false}
              onToggle={() => setOpenIds((prev) => ({ ...prev, [c.id]: !(prev[c.id] ?? false) }))}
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
              lastUpdated={lastUpdated}
              live={live}
              pollSec={anyLive ? 8 : pollSec}
              nowMs={nowMs}
              recallStates={recallStates}
              onRecall={onRecallCalls}
            />
          ))}
        </div>
      )}

      {shown.length > CAMPAIGNS_PER_PAGE ? (
        <nav
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 px-3 py-2"
          aria-label="Campaign pages"
          data-testid="campaign-pagination"
        >
          <p className="text-xs text-zinc-400" data-testid="campaign-pagination-summary">
            Showing {pageStart + 1}–{Math.min(pageStart + CAMPAIGNS_PER_PAGE, shown.length)} of {shown.length} campaigns
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              data-testid="campaign-page-prev"
              className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200 disabled:opacity-40"
            >
              Prev
            </button>
            {pageNumbers(currentPage, totalPages).map((n, i) =>
              n === 'gap' ? (
                <span key={'gap' + i} className="px-1 text-sm text-zinc-500" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPage(n)}
                  aria-current={n === currentPage ? 'page' : undefined}
                  aria-label={'Page ' + n}
                  data-testid={'campaign-page-' + n}
                  className={
                    'min-h-10 min-w-10 rounded-lg border px-2 text-sm font-semibold ' +
                    (n === currentPage
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300')
                  }
                >
                  {n}
                </button>
              ),
            )}
            <button
              type="button"
              onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages}
              data-testid="campaign-page-next"
              className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </nav>
      ) : null}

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
      </>
      )}
    </section>
  )
}
