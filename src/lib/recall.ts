import { field } from './fields'
import { leadRecallInfo, leadOutcomeInfo, type CalledLeadState, type CalledPhoneIndex } from './calledLeads'
import { leadWarStatus, matchLeadsForCall } from './badLeads'
import type { BaserowRow } from '../types'

/**
 * Re-call resubmission from the Campaigns tab (Warren, Dec 21 2026).
 * Answered campaign calls can be sent back to the Leads list so they can be called again.
 * Only Las Vegas Leads (1398836) status columns are written; Call Recordings (1398839) are never touched.
 */

export type RecallTarget = {
  call: BaserowRow
  /** Matching Las Vegas Leads rows (by phone, then business name). Empty = no lead row. */
  leads: BaserowRow[]
}

export type RecallCallState = 'ready' | 'queued' | 'no_lead' | 'bad_lead'

const BAD_LEAD = /^bad[\s_-]*lead\b/i

function leadIdFromCall(call: BaserowRow): number {
  const raw = field(call, 'Lead_ID', 'Lead_Id', 'lead_id', 'Lead_Row_ID', 'Lead Row').trim()
  const n = Number(raw.replace(/^#/, ''))
  return Number.isInteger(n) && n > 0 ? n : 0
}

/** Las Vegas Leads rows for a campaign call: explicit lead id, then normalized phone, then business name. */
export function leadsForCall(call: BaserowRow, leads: BaserowRow[]): BaserowRow[] {
  const id = leadIdFromCall(call)
  if (id) {
    const hit = leads.find((row) => row.id === id)
    if (hit) return [hit]
  }
  return matchLeadsForCall(call, leads)
}

export function isBadLeadRow(row: BaserowRow): boolean {
  return BAD_LEAD.test(leadWarStatus(row))
}

/** Is this lead currently queued for a re-call (and not called again since)? */
export function leadQueuedForRecall(
  row: BaserowRow,
  index: CalledPhoneIndex,
  state: CalledLeadState,
): boolean {
  if (!leadRecallInfo(row)) return false
  return Boolean(leadOutcomeInfo(row, index, state).recall)
}

/** State of one answered campaign call for the Re-call buttons. */
export function recallCallState(
  call: BaserowRow,
  leads: BaserowRow[],
  index: CalledPhoneIndex,
  state: CalledLeadState,
): { state: RecallCallState; leads: BaserowRow[] } {
  const matches = leadsForCall(call, leads)
  if (matches.length === 0) return { state: 'no_lead', leads: [] }
  const usable = matches.filter((row) => !isBadLeadRow(row))
  if (usable.length === 0) return { state: 'bad_lead', leads: matches }
  if (usable.every((row) => leadQueuedForRecall(row, index, state))) return { state: 'queued', leads: usable }
  return { state: 'ready', leads: usable }
}
