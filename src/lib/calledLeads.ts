import { field, isTestRow } from './fields'
import { pacificDateKey } from './dates'
import { normalizePhone, rowPhone } from './contacts'
import { leadPhoneKey, leadWarStatus } from './badLeads'
import { classifyCallOutcome, statusOutcome, OUTCOME_LABEL, type CallOutcome } from './callOutcome'
import type { BaserowRow } from '../types'

/**
 * Lead call outcomes (Warren, Dec 21 2026).
 *
 * "the campaign, when called should put leads in (Voice mail / Answered / Not Answered).
 *  All voice mail and not answered should be put back into leads to be re called."
 *
 * Every lead in Baserow "Las Vegas Leads" (1398836) is in exactly one bucket:
 * - never:        never called
 * - voicemail:    last call went to voicemail            -> back in the To Call queue (recall)
 * - not_answered: last call was IVR / no answer / busy   -> back in the To Call queue (recall)
 * - answered:     a human actually answered
 *
 * Where the outcome comes from, in order:
 * 1. A manual choice made on this device / written to War_Status by the Leads page:
 *    "Answered|Voicemail|Not Answered (manual YYYY-MM-DD)", legacy "Called (manual ...)" (= Answered),
 *    "Not Called (manual ...)" (= back in the queue as never called).
 * 2. An explicit outcome on the lead's own status columns (Kelly_Status / War_Status / Status ...):
 *    "Voicemail", "Not Answered", "Answered", "Booked", "Callback", "Interested", "Not Interested".
 *    A bare "called <timestamp>" / "Called" only means the lead was dialed, not that it was answered.
 * 3. The latest non-test OUTBOUND call to the lead's phone in Call Recordings (1398839), classified
 *    by callOutcome.ts. Inbound calls (e.g. a business calling back and hanging up) do not change it.
 * 4. A non-test booking (1398837) / callback (1398838) on the lead's phone -> Answered.
 * 5. Dialed with no outcome anywhere -> Not Answered (so it can be re-called).
 *
 * "Bad Lead" values in War_Status are never overwritten.
 */

export type LeadOutcome = 'never' | CallOutcome

export type ManualOutcome = CallOutcome | 'queue'

export type CalledLeadState = {
  /** Lead ids marked Called/Answered on this device (legacy Mark Called). */
  called: number[]
  /** Lead ids marked Not Called on this device (legacy Unmark). */
  uncalled: number[]
  /** War_Status before the manual mark, so Unmark can put it back. */
  prev: Record<string, string>
  /** Manual outcome chosen on this device (Mark Answered / Voicemail / Not Answered / Return to Queue). */
  manual: Record<string, ManualOutcome>
}

export const EMPTY_CALLED_LEADS: CalledLeadState = { called: [], uncalled: [], prev: {}, manual: {} }
export const CALLED_LEADS_KEY = 'stu25_called_leads_v1'
export const CALLED_VALUE = 'Called'
export const NOT_CALLED_VALUE = 'Not Called'

export type LeadOutcomeInfo = {
  outcome: LeadOutcome
  /** True when the lead was dialed at least once. */
  called: boolean
  /** Why: 'manual' | 'status' | 'call' | 'booking' | 'callback' | '' */
  reason: 'manual' | 'status' | 'call' | 'booking' | 'callback' | ''
  detail: string
  date: string
  agent: string
}

export type OutcomeHit = {
  outcome: CallOutcome | 'called'
  date: string
  agent: string
  source: 'call' | 'booking' | 'callback'
  ms: number
}
export type CalledPhoneIndex = Map<string, OutcomeHit>

const MANUAL_CALLED = /^called\s*\(manual/i
const MANUAL_NOT_CALLED = /^not[\s_-]*called\b/i
const MANUAL_OUTCOME = /^(answered|voicemail|not[\s_-]*answered)\s*\(manual/i
const BAD_LEAD = /^bad[\s_-]*lead\b/i

function ids(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0))]
}

export function readCalledLeads(): CalledLeadState {
  try {
    const raw = localStorage.getItem(CALLED_LEADS_KEY)
    if (!raw) return EMPTY_CALLED_LEADS
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>
      const prev: Record<string, string> = {}
      if (obj.prev && typeof obj.prev === 'object' && !Array.isArray(obj.prev)) {
        for (const [k, v] of Object.entries(obj.prev as Record<string, unknown>)) {
          if (typeof v === 'string') prev[k] = v
        }
      }
      const manual: Record<string, ManualOutcome> = {}
      if (obj.manual && typeof obj.manual === 'object' && !Array.isArray(obj.manual)) {
        for (const [k, v] of Object.entries(obj.manual as Record<string, unknown>)) {
          if (v === 'answered' || v === 'voicemail' || v === 'not_answered' || v === 'queue') manual[k] = v
        }
      }
      return { called: ids(obj.called), uncalled: ids(obj.uncalled), prev, manual }
    }
  } catch {
    // Ignore corrupt storage.
  }
  return EMPTY_CALLED_LEADS
}

export function writeCalledLeads(state: CalledLeadState): void {
  try {
    localStorage.setItem(
      CALLED_LEADS_KEY,
      JSON.stringify({
        called: ids(state.called),
        uncalled: ids(state.uncalled),
        prev: state.prev ?? {},
        manual: state.manual ?? {},
      }),
    )
  } catch {
    // Storage full or blocked; state still lives in memory for this session.
  }
}

function phone10(value: string): string {
  const p = normalizePhone(value)
  return p.length === 10 ? p : ''
}

function stampMs(raw: string): number {
  if (!raw) return 0
  // Baserow Recorded_At is UTC without a zone suffix.
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw + 'Z' : raw
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

function isOutbound(row: BaserowRow): boolean {
  return /outbound/i.test(field(row, 'Direction', 'direction'))
}

/**
 * Latest non-test outbound call per lead phone (with its outcome), plus booking / callback
 * matches for phones with no outbound call.
 */
export function buildCalledPhoneIndex(
  recordings: BaserowRow[],
  bookings: BaserowRow[] = [],
  callbacks: BaserowRow[] = [],
): CalledPhoneIndex {
  const index: CalledPhoneIndex = new Map()
  for (const row of recordings) {
    if (isTestRow(row) || !isOutbound(row)) continue
    const phone = phone10(rowPhone(row))
    if (!phone) continue
    const date = field(row, 'Recorded_At', 'recorded_at', 'Timestamp', 'Created_At')
    const hit: OutcomeHit = {
      outcome: classifyCallOutcome(row),
      date,
      agent: field(row, 'Agent', 'agent'),
      source: 'call',
      ms: stampMs(date) || row.id,
    }
    const prev = index.get(phone)
    if (!prev || prev.source !== 'call' || hit.ms >= prev.ms) index.set(phone, hit)
  }
  const addOther = (row: BaserowRow, source: 'booking' | 'callback') => {
    if (isTestRow(row)) return
    if (/ignored/i.test(field(row, 'Status', 'status'))) return
    const phone = phone10(rowPhone(row))
    if (!phone || index.has(phone)) return
    index.set(phone, {
      outcome: 'answered',
      date: field(row, 'Created_At', 'Scheduled_At', 'Timestamp', 'Date'),
      agent: field(row, 'Agent'),
      source,
      ms: 0,
    })
  }
  for (const row of bookings) addOther(row, 'booking')
  for (const row of callbacks) addOther(row, 'callback')
  return index
}

const STATUS_FIELDS = [
  'Kelly_Status',
  'kelly_status',
  'War_Status',
  'war_status',
  'Status',
  'status',
  'Call_Status',
  'call_status',
  'Outcome',
  'outcome',
  'Call_Outcome',
  'call_outcome',
]

function manualOutcomeFromWarStatus(row: BaserowRow): ManualOutcome | '' {
  const v = leadWarStatus(row)
  if (MANUAL_NOT_CALLED.test(v)) return 'queue'
  if (MANUAL_CALLED.test(v)) return 'answered'
  const m = MANUAL_OUTCOME.exec(v)
  if (m) {
    const k = m[1].toLowerCase()
    if (k === 'answered') return 'answered'
    if (k === 'voicemail') return 'voicemail'
    return 'not_answered'
  }
  return ''
}

/** Explicit outcome written on the lead's status columns, and whether any column says it was dialed. */
function leadStatusOutcome(row: BaserowRow): { outcome: CallOutcome | ''; dialed: boolean } {
  let dialed = false
  let outcome: CallOutcome | '' = ''
  for (const key of STATUS_FIELDS) {
    const v = field(row, key).trim()
    if (!v || BAD_LEAD.test(v) || MANUAL_NOT_CALLED.test(v)) continue
    if (/\(manual/i.test(v)) continue
    const s = statusOutcome(v)
    if (s === 'called') dialed = true
    else if (s && !outcome) outcome = s
  }
  if (field(row, 'Last_Called', 'last_called', 'Last_Call', 'Called_At').trim()) dialed = true
  return { outcome, dialed }
}

function info(
  outcome: LeadOutcome,
  reason: LeadOutcomeInfo['reason'],
  detail: string,
  hit?: OutcomeHit,
): LeadOutcomeInfo {
  return {
    outcome,
    called: outcome !== 'never',
    reason,
    detail,
    date: hit?.date ?? '',
    agent: hit?.agent ?? '',
  }
}

export function leadOutcomeInfo(row: BaserowRow, index: CalledPhoneIndex, state: CalledLeadState): LeadOutcomeInfo {
  const phone = leadPhoneKey(row)
  const hit = phone ? index.get(phone) : undefined
  const id = String(row.id)

  // 1. Manual choices.
  const localManual: ManualOutcome | '' =
    state.manual?.[id] ?? (state.called.includes(row.id) ? 'answered' : state.uncalled.includes(row.id) ? 'queue' : '')
  const manual = localManual || manualOutcomeFromWarStatus(row)
  if (manual === 'queue') return info('never', 'manual', 'Returned to queue')
  if (manual) return info(manual, 'manual', OUTCOME_LABEL[manual], hit)

  // 2. Explicit outcome on the lead's status columns.
  const st = leadStatusOutcome(row)
  if (st.outcome) return info(st.outcome, hit ? hit.source : 'status', OUTCOME_LABEL[st.outcome], hit)

  // 3./4. Latest outbound call, or booking / callback.
  if (hit) {
    if (hit.outcome === 'called') return info('not_answered', hit.source, 'Called', hit)
    return info(hit.outcome, hit.source, OUTCOME_LABEL[hit.outcome], hit)
  }

  // 5. Dialed, outcome unknown -> Not Answered so it can be re-called.
  if (st.dialed) return info('not_answered', 'status', 'Called')
  return info('never', '', '')
}

/** Kept for compatibility: a lead counts as "called" when it has been dialed at least once. */
export function leadCalledInfo(row: BaserowRow, index: CalledPhoneIndex, state: CalledLeadState) {
  const o = leadOutcomeInfo(row, index, state)
  return { called: o.called, reason: o.reason, outcome: o.detail, date: o.date, agent: o.agent }
}

/** Short PT date for badges, e.g. "Dec 21". */
export function calledDateLabel(raw: string): string {
  const ms = stampMs(raw)
  if (!ms) return ''
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }).format(
    new Date(ms),
  )
}

function without(list: number[], id: number): number[] {
  return list.filter((v) => v !== id)
}

/** Record a manual outcome on this device. */
export function setManualOutcomeLocal(state: CalledLeadState, row: BaserowRow, outcome: ManualOutcome): CalledLeadState {
  const manual = { ...(state.manual ?? {}) }
  manual[String(row.id)] = outcome
  return {
    called: without(state.called, row.id),
    uncalled: without(state.uncalled, row.id),
    prev: { ...state.prev },
    manual,
  }
}

export function markCalledLocal(state: CalledLeadState, row: BaserowRow): CalledLeadState {
  return setManualOutcomeLocal(state, row, 'answered')
}

export function unmarkCalledLocal(state: CalledLeadState, row: BaserowRow): CalledLeadState {
  return setManualOutcomeLocal(state, row, 'queue')
}

const MANUAL_LABEL: Record<ManualOutcome, string> = {
  answered: 'Answered',
  voicemail: 'Voicemail',
  not_answered: 'Not Answered',
  queue: NOT_CALLED_VALUE,
}

/** War_Status to PATCH for a manual outcome (null = leave Baserow alone, e.g. Bad Lead). */
export function warStatusForManualOutcome(row: BaserowRow, outcome: ManualOutcome, now = new Date()): string | null {
  const current = leadWarStatus(row)
  if (BAD_LEAD.test(current)) return null
  return MANUAL_LABEL[outcome] + ' (manual ' + pacificDateKey(now) + ')'
}

export function warStatusForMarkCalled(row: BaserowRow, now = new Date()): string | null {
  return warStatusForManualOutcome(row, 'answered', now)
}

export function warStatusForUnmark(
  _state: CalledLeadState,
  row: BaserowRow,
  _index: CalledPhoneIndex,
  now = new Date(),
): string | null {
  return warStatusForManualOutcome(row, 'queue', now)
}
