import { field, isTestRow } from './fields'
import { pacificDateKey } from './dates'
import { normalizePhone, rowPhone } from './contacts'
import { leadPhoneKey, leadWarStatus } from './badLeads'
import type { BaserowRow } from '../types'

/**
 * Called / Not Called leads (Warren, Dec 21 2026).
 *
 * "Any leads called should be put in a called category within the page. That way we can
 * always know who has been called and who hasn't in the crm."
 *
 * A lead in Baserow "Las Vegas Leads" (1398836) is Called when EITHER
 * - its own status columns say so: War_Status / Kelly_Status (the columns the bots write),
 *   plus Status / Call_Status / Outcome if they ever exist, contain a call outcome word
 *   (called, contacted, booked, voicemail, no answer, callback, interested, not interested,
 *   wrong number, busy, completed), or Last_Called is filled in; OR
 * - its normalized 10-digit phone matches a non-test call in Call Recordings (1398839),
 *   or a non-test booking (1398837) / callback (1398838).
 *
 * Manual Mark Called / Unmark from the Leads page is stored on this device
 * (localStorage stu25_called_leads_v1) and, in live mode, in War_Status:
 * "Called (manual ...)" / "Not Called (manual ...)". A manual "Not Called" wins over a
 * phone match so a lead can be moved back. "Bad Lead" values are never overwritten.
 */

export type CalledLeadState = {
  /** Lead ids marked Called on this device. */
  called: number[]
  /** Lead ids marked Not Called on this device. */
  uncalled: number[]
  /** War_Status before the manual mark, so Unmark can put it back. */
  prev: Record<string, string>
}

export const EMPTY_CALLED_LEADS: CalledLeadState = { called: [], uncalled: [], prev: {} }
export const CALLED_LEADS_KEY = 'stu25_called_leads_v1'
export const CALLED_VALUE = 'Called'
export const NOT_CALLED_VALUE = 'Not Called'

export type CalledInfo = {
  called: boolean
  /** Why: 'manual' | 'status' | 'call' | 'booking' | 'callback' | '' */
  reason: 'manual' | 'status' | 'call' | 'booking' | 'callback' | ''
  outcome: string
  date: string
  agent: string
}

export type CalledHit = { outcome: string; date: string; agent: string; source: 'call' | 'booking' | 'callback' }
export type CalledPhoneIndex = Map<string, CalledHit>

const CALLED_WORDS =
  /\b(called|contacted|booked|voicemail|voice mail|no[\s_-]*answer|callback|call back|interested|not[\s_-]*interested|wrong[\s_-]*number|busy|completed|reached|hung up|left message)\b/i
const MANUAL_CALLED = /^called\s*\(manual/i
const MANUAL_NOT_CALLED = /^not[\s_-]*called\b/i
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
      return { called: ids(obj.called), uncalled: ids(obj.uncalled), prev }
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
      JSON.stringify({ called: ids(state.called), uncalled: ids(state.uncalled), prev: state.prev ?? {} }),
    )
  } catch {
    // Storage full or blocked; state still lives in memory for this session.
  }
}

function phone10(value: string): string {
  const p = normalizePhone(value)
  return p.length === 10 ? p : ''
}

function outcomeFromNotes(notes: string): string {
  const m = /outcome=([^;]+)/i.exec(notes ?? '')
  return m ? m[1].trim() : ''
}

function prettyOutcome(raw: string): string {
  const v = (raw ?? '').trim()
  if (!v) return ''
  if (/^completed/i.test(v)) return 'Answered'
  if (/voicemail/i.test(v)) return 'Voicemail'
  if (/no[\s_-]*answer/i.test(v)) return 'No answer'
  if (/busy/i.test(v)) return 'Busy'
  if (/fail|error/i.test(v)) return 'Failed'
  return v.replace(/_/g, ' ')
}

function stampMs(raw: string): number {
  if (!raw) return 0
  // Baserow Recorded_At is UTC without a zone suffix.
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw + 'Z' : raw
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? 0 : ms
}

/** Phones reached by any non-test call / booking / callback, with the latest outcome + date. */
export function buildCalledPhoneIndex(
  recordings: BaserowRow[],
  bookings: BaserowRow[] = [],
  callbacks: BaserowRow[] = [],
): CalledPhoneIndex {
  const index: CalledPhoneIndex = new Map()
  const add = (row: BaserowRow, source: CalledHit['source']) => {
    if (isTestRow(row)) return
    const phone = phone10(rowPhone(row))
    if (!phone) return
    const date = field(row, 'Recorded_At', 'Created_At', 'Timestamp', 'Scheduled_At', 'Date')
    let outcome = ''
    if (source === 'call') {
      outcome = prettyOutcome(outcomeFromNotes(field(row, 'Notes', 'notes')) || field(row, 'Status', 'Outcome'))
      if (!outcome) outcome = /inbound/i.test(field(row, 'Direction')) ? 'Inbound call' : 'Called'
    } else if (source === 'booking') {
      outcome = 'Booked'
    } else {
      outcome = 'Callback'
    }
    const hit: CalledHit = { outcome, date, agent: field(row, 'Agent'), source }
    const prev = index.get(phone)
    // Prefer real calls over bookings/callbacks; otherwise keep the latest.
    if (!prev) index.set(phone, hit)
    else if (prev.source !== 'call' && source === 'call') index.set(phone, hit)
    else if (prev.source === source || prev.source !== 'call') {
      if (stampMs(date) >= stampMs(prev.date)) index.set(phone, hit)
    }
  }
  for (const row of recordings) add(row, 'call')
  for (const row of bookings) add(row, 'booking')
  for (const row of callbacks) add(row, 'callback')
  return index
}

const STATUS_FIELDS = [
  'War_Status',
  'war_status',
  'Kelly_Status',
  'kelly_status',
  'Status',
  'status',
  'Call_Status',
  'call_status',
  'Outcome',
  'outcome',
  'Call_Outcome',
  'call_outcome',
]

/** Status text on the lead row that means it was called ('' when none). */
export function leadCalledStatus(row: BaserowRow): string {
  for (const key of STATUS_FIELDS) {
    const v = field(row, key).trim()
    if (!v || MANUAL_NOT_CALLED.test(v) || BAD_LEAD.test(v)) continue
    if (MANUAL_CALLED.test(v) || CALLED_WORDS.test(v)) return v
  }
  if (field(row, 'Last_Called', 'last_called', 'Last_Call', 'Called_At').trim()) return 'Called'
  return ''
}

function manualNotCalled(row: BaserowRow): boolean {
  return MANUAL_NOT_CALLED.test(leadWarStatus(row))
}

export function leadCalledInfo(row: BaserowRow, index: CalledPhoneIndex, state: CalledLeadState): CalledInfo {
  const none: CalledInfo = { called: false, reason: '', outcome: '', date: '', agent: '' }
  const phone = leadPhoneKey(row)
  const hit = phone ? index.get(phone) : undefined
  const status = leadCalledStatus(row)

  if (state.uncalled.includes(row.id)) return none
  if (state.called.includes(row.id)) {
    return { called: true, reason: 'manual', outcome: hit?.outcome || 'Marked called', date: hit?.date ?? '', agent: hit?.agent ?? '' }
  }
  if (MANUAL_CALLED.test(leadWarStatus(row))) {
    return { called: true, reason: 'manual', outcome: hit?.outcome || 'Marked called', date: hit?.date ?? '', agent: hit?.agent ?? '' }
  }
  if (manualNotCalled(row)) return none
  if (status) {
    return {
      called: true,
      reason: hit ? hit.source : 'status',
      outcome: hit?.outcome || prettyOutcome(status.replace(/\(manual[^)]*\)/i, '').trim()),
      date: hit?.date ?? '',
      agent: hit?.agent ?? '',
    }
  }
  if (hit) return { called: true, reason: hit.source, outcome: hit.outcome, date: hit.date, agent: hit.agent }
  return none
}

export function isLeadCalled(lead: BaserowRow, calledPhones: CalledPhoneIndex | Set<string>, state?: CalledLeadState): boolean {
  const index: CalledPhoneIndex =
    calledPhones instanceof Set
      ? new Map([...calledPhones].map((p) => [p, { outcome: '', date: '', agent: '', source: 'call' as const }]))
      : calledPhones
  return leadCalledInfo(lead, index, state ?? EMPTY_CALLED_LEADS).called
}

/** Short PT date for the Called badge, e.g. "Dec 21". */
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

export function markCalledLocal(state: CalledLeadState, row: BaserowRow): CalledLeadState {
  const prev = { ...state.prev }
  const current = leadWarStatus(row)
  if (!(String(row.id) in prev) && !MANUAL_CALLED.test(current)) prev[String(row.id)] = current
  return {
    called: [...without(state.called, row.id), row.id],
    uncalled: without(state.uncalled, row.id),
    prev,
  }
}

export function unmarkCalledLocal(state: CalledLeadState, row: BaserowRow): CalledLeadState {
  const prev = { ...state.prev }
  delete prev[String(row.id)]
  return {
    called: without(state.called, row.id),
    uncalled: [...without(state.uncalled, row.id), row.id],
    prev,
  }
}

/** War_Status to PATCH when marking Called (null = leave Baserow alone, e.g. Bad Lead). */
export function warStatusForMarkCalled(row: BaserowRow, now = new Date()): string | null {
  const current = leadWarStatus(row)
  if (BAD_LEAD.test(current)) return null
  if (MANUAL_CALLED.test(current)) return null
  return CALLED_VALUE + ' (manual ' + pacificDateKey(now) + ')'
}

/** War_Status to PATCH when unmarking (null = leave Baserow alone). */
export function warStatusForUnmark(
  state: CalledLeadState,
  row: BaserowRow,
  index: CalledPhoneIndex,
  now = new Date(),
): string | null {
  const current = leadWarStatus(row)
  if (BAD_LEAD.test(current)) return null
  const saved = state.prev[String(row.id)]
  let base = typeof saved === 'string' ? saved : MANUAL_CALLED.test(current) ? '' : current
  if (MANUAL_CALLED.test(base) || MANUAL_NOT_CALLED.test(base)) base = ''
  // Would the lead still read as Called without any manual mark (call/booking match or bot status)?
  const phone = leadPhoneKey(row)
  const stillCalledByData = Boolean((phone && index.get(phone)) || leadCalledStatus({ ...row, War_Status: base }))
  if (!stillCalledByData) return base
  return (base ? base + ' · ' : '') + NOT_CALLED_VALUE + ' (manual ' + pacificDateKey(now) + ')'
}
