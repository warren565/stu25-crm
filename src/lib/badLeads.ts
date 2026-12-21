import { field } from './fields'
import { normalizePhone, rowPhone } from './contacts'
import type { BaserowRow } from '../types'

/**
 * Bad Leads (Warren, Dec 21 2026).
 *
 * A lead in Baserow "Las Vegas Leads" (1398836) is a Bad Lead when its
 * War_Status text starts with "Bad Lead" (e.g. "Bad Lead", "Bad Lead: not interested").
 * War_Status is the lead's status column that the bots already write ("called ...",
 * "callback requested"); baserow_sync.py never overwrites a "Bad Lead" value.
 *
 * This browser also keeps a localStorage mirror under stu25_bad_leads_v1 so the
 * change shows instantly and survives a failed Baserow write:
 * - bad / restored: lead row ids marked / restored on this device
 * - badPhones / restoredPhones: normalized phones, so Calls and Campaigns cards
 *   agree with Leads, including calls with no matching lead row
 * - prev: the War_Status a lead had before it was marked, so Restore puts it back
 */
export type BadLeadState = {
  bad: number[]
  restored: number[]
  badPhones: string[]
  restoredPhones: string[]
  prev: Record<string, string>
}

export const EMPTY_BAD_LEADS: BadLeadState = { bad: [], restored: [], badPhones: [], restoredPhones: [], prev: {} }
export const BAD_LEADS_KEY = 'stu25_bad_leads_v1'
export const BAD_LEADS_EVENT = 'stu25-bad-leads-changed'
export const BAD_LEAD_FIELD = 'War_Status'
export const BAD_LEAD_VALUE = 'Bad Lead'

function ids(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0))]
}

function phones(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((v) => normalizePhone(String(v ?? ''))).filter((v) => v.length === 10))]
}

export function readBadLeads(): BadLeadState {
  try {
    const raw = localStorage.getItem(BAD_LEADS_KEY)
    if (!raw) return EMPTY_BAD_LEADS
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return { ...EMPTY_BAD_LEADS, bad: ids(parsed) }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>
      const prev: Record<string, string> = {}
      if (obj.prev && typeof obj.prev === 'object' && !Array.isArray(obj.prev)) {
        for (const [k, v] of Object.entries(obj.prev as Record<string, unknown>)) {
          if (typeof v === 'string') prev[k] = v
        }
      }
      return {
        bad: ids(obj.bad),
        restored: ids(obj.restored),
        badPhones: phones(obj.badPhones),
        restoredPhones: phones(obj.restoredPhones),
        prev,
      }
    }
  } catch {
    // Ignore corrupt storage.
  }
  return EMPTY_BAD_LEADS
}

export function writeBadLeads(state: BadLeadState): void {
  try {
    localStorage.setItem(
      BAD_LEADS_KEY,
      JSON.stringify({
        bad: ids(state.bad),
        restored: ids(state.restored),
        badPhones: phones(state.badPhones),
        restoredPhones: phones(state.restoredPhones),
        prev: state.prev ?? {},
      }),
    )
  } catch {
    // Storage full or blocked; state still lives in memory for this session.
  }
  try {
    window.dispatchEvent(new Event(BAD_LEADS_EVENT))
  } catch {
    // Ignore.
  }
}

export function leadPhoneKey(row: BaserowRow): string {
  const p = normalizePhone(field(row, 'phone_e164', 'Phone', 'phone'))
  return p.length === 10 ? p : ''
}

export function leadBusinessName(row: BaserowRow): string {
  return field(row, 'business_name', 'Business_Name', 'Name', 'name')
}

function normName(value: string): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function leadWarStatus(row: BaserowRow): string {
  return field(row, 'War_Status', 'war_status').trim()
}

export function hasBadLeadStatus(row: BaserowRow): boolean {
  return /^bad[\s_-]*lead\b/i.test(leadWarStatus(row))
}

export function isBadLead(row: BaserowRow, state: BadLeadState): boolean {
  const phone = leadPhoneKey(row)
  if (state.restored.includes(row.id)) return false
  if (phone && state.restoredPhones.includes(phone) && !state.bad.includes(row.id)) return false
  if (state.bad.includes(row.id)) return true
  if (phone && state.badPhones.includes(phone)) return true
  return hasBadLeadStatus(row)
}

/** Leads in Las Vegas Leads that match a call (Calls / Campaigns card) by phone, then business name. */
export function matchLeadsForCall(call: BaserowRow, leads: BaserowRow[]): BaserowRow[] {
  const phone = normalizePhone(rowPhone(call))
  const name = normName(field(call, 'Business_Name', 'business_name'))
  if (phone.length === 10) {
    const hits = leads.filter((lead) => leadPhoneKey(lead) === phone)
    if (hits.length > 1 && name) {
      const narrowed = hits.filter((lead) => normName(leadBusinessName(lead)) === name)
      if (narrowed.length) return narrowed
    }
    if (hits.length) return hits
  }
  if (name) {
    const hits = leads.filter((lead) => normName(leadBusinessName(lead)) === name)
    if (hits.length === 1) return hits
  }
  return []
}

export function callPhoneKey(call: BaserowRow): string {
  const p = normalizePhone(rowPhone(call))
  return p.length === 10 ? p : ''
}

/** Is the lead behind this call marked Bad Lead (Baserow or this device)? */
export function isBadLeadCall(call: BaserowRow, leads: BaserowRow[], state: BadLeadState): boolean {
  const matches = matchLeadsForCall(call, leads)
  if (matches.length) return matches.some((lead) => isBadLead(lead, state))
  const phone = callPhoneKey(call)
  return Boolean(phone && state.badPhones.includes(phone) && !state.restoredPhones.includes(phone))
}

function addUnique<T>(list: T[], values: T[]): T[] {
  const out = [...list]
  for (const v of values) if (!out.includes(v)) out.push(v)
  return out
}

/** Mark lead rows (and optional phones) as Bad Lead on this device. */
export function markBadLocal(state: BadLeadState, leadRows: BaserowRow[], extraPhones: string[] = []): BadLeadState {
  const rowIds = leadRows.map((r) => r.id)
  const ph = [...leadRows.map(leadPhoneKey), ...extraPhones].filter((p) => p.length === 10)
  const prev = { ...state.prev }
  for (const row of leadRows) {
    const current = leadWarStatus(row)
    if (!(String(row.id) in prev) && !hasBadLeadStatus(row)) prev[String(row.id)] = current
  }
  return {
    ...state,
    bad: addUnique(state.bad, rowIds),
    restored: state.restored.filter((id) => !rowIds.includes(id)),
    badPhones: addUnique(state.badPhones, ph),
    restoredPhones: state.restoredPhones.filter((p) => !ph.includes(p)),
    prev,
  }
}

/** Restore lead rows (and optional phones). Keeps a local "restored" marker while Baserow still says Bad Lead. */
export function restoreLocal(
  state: BadLeadState,
  leadRows: BaserowRow[],
  extraPhones: string[] = [],
  baserowPending: Set<number> = new Set(),
): BadLeadState {
  const rowIds = leadRows.map((r) => r.id)
  const ph = [...leadRows.map(leadPhoneKey), ...extraPhones].filter((p) => p.length === 10)
  const stillBad = leadRows.filter((r) => hasBadLeadStatus(r) || baserowPending.has(r.id)).map((r) => r.id)
  const prev = { ...state.prev }
  for (const id of rowIds) delete prev[String(id)]
  return {
    ...state,
    bad: state.bad.filter((id) => !rowIds.includes(id)),
    restored: addUnique(
      state.restored.filter((id) => !rowIds.includes(id)),
      stillBad,
    ),
    badPhones: state.badPhones.filter((p) => !ph.includes(p)),
    restoredPhones: addUnique(
      state.restoredPhones.filter((p) => !ph.includes(p)),
      stillBad.length || leadRows.length === 0 ? ph : [],
    ),
    prev,
  }
}

/** Value to write back to War_Status on Restore. */
export function previousStatus(state: BadLeadState, row: BaserowRow): string {
  const saved = state.prev[String(row.id)]
  if (typeof saved === 'string') return saved
  const current = leadWarStatus(row)
  return hasBadLeadStatus(row) ? '' : current
}

/**
 * Drop local "restored" markers once Baserow no longer says Bad Lead.
 * Local "bad" ids are kept as this device's durable record (same as Bookings Ignore).
 */
export function reconcileBadLeads(state: BadLeadState, leads: BaserowRow[]): BadLeadState {
  if (state.restored.length === 0 && state.restoredPhones.length === 0) return state
  const byId = new Map(leads.map((row) => [row.id, row]))
  const restored = state.restored.filter((id) => {
    const row = byId.get(id)
    return !row || hasBadLeadStatus(row)
  })
  const badPhoneSet = new Set(leads.filter(hasBadLeadStatus).map(leadPhoneKey).filter(Boolean))
  const restoredPhones = state.restoredPhones.filter((p) => badPhoneSet.has(p))
  if (restored.length === state.restored.length && restoredPhones.length === state.restoredPhones.length) return state
  return { ...state, restored, restoredPhones }
}

/** Lead ids this device marked Bad Lead whose Baserow War_Status no longer says so (and not restored here). */
export function badLeadIdsToReapply(state: BadLeadState, leads: BaserowRow[]): number[] {
  if (state.bad.length === 0 && state.badPhones.length === 0) return []
  const wanted = new Set(state.bad)
  const wantedPhones = new Set(state.badPhones)
  return leads
    .filter((row) => {
      if (state.restored.includes(row.id) || hasBadLeadStatus(row)) return false
      const phone = leadPhoneKey(row)
      if (phone && state.restoredPhones.includes(phone)) return false
      return wanted.has(row.id) || (phone !== '' && wantedPhones.has(phone))
    })
    .map((row) => row.id)
}
