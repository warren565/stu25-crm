import { field } from './fields'
import type { BaserowRow } from '../types'
import { hasIgnoredStatus, type IgnoredState } from './ignored'
import { isPendingSignature } from './signwell'
import { parseRecordedAt } from './geminiBurn'

/**
 * Ignored SignWell documents. Same model as ignored bookings, with its own
 * localStorage keys so the two never mix:
 * - Baserow SignWell Documents (1398840) Status = "Ignored", or
 * - this browser's local mirror (fallback when Baserow can't be written).
 */
export const IGNORED_SIGNWELL_KEY = 'stu25_ignored_signwell'
export const IGNORED_SIGNWELL_PREV_STATUS_KEY = 'stu25_ignored_signwell_prev_status'

/** Pending / unsigned longer than this shows the "Pending >72h" badge and the Ignore button. */
export const SIGNWELL_STALE_HOURS = 72

function ids(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0))]
}

export function readIgnoredSignWell(): IgnoredState {
  try {
    const raw = localStorage.getItem(IGNORED_SIGNWELL_KEY)
    if (!raw) return { ignored: [], restored: [] }
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return { ignored: ids(parsed), restored: [] }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>
      return { ignored: ids(obj.ignored), restored: ids(obj.restored) }
    }
  } catch {
    // Ignore corrupt storage.
  }
  return { ignored: [], restored: [] }
}

export function writeIgnoredSignWell(state: IgnoredState): void {
  try {
    localStorage.setItem(IGNORED_SIGNWELL_KEY, JSON.stringify({ ignored: ids(state.ignored), restored: ids(state.restored) }))
  } catch {
    // Storage full or blocked.
  }
}

export function isIgnoredSignWell(row: BaserowRow, state: IgnoredState): boolean {
  if (state.restored.includes(row.id)) return false
  return hasIgnoredStatus(row) || state.ignored.includes(row.id)
}

export function reconcileIgnoredSignWell(state: IgnoredState, documents: BaserowRow[]): IgnoredState {
  const byId = new Map(documents.map((row) => [row.id, row]))
  // Keep local ignored ids after Baserow agrees, so a later sync reset cannot un-ignore
  // the agreement on this device (same rule as ignored bookings). Only Restore removes an id.
  const ignored = state.ignored
  const restored = state.restored.filter((id) => {
    const row = byId.get(id)
    return !row || hasIgnoredStatus(row)
  })
  if (ignored.length === state.ignored.length && restored.length === state.restored.length) return state
  return { ignored, restored }
}

export function readSignWellPrevStatuses(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(IGNORED_SIGNWELL_PREV_STATUS_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && v) out[k] = v
      }
      return out
    }
  } catch {
    // Ignore.
  }
  return {}
}

export function writeSignWellPrevStatuses(map: Record<string, string>): void {
  try {
    localStorage.setItem(IGNORED_SIGNWELL_PREV_STATUS_KEY, JSON.stringify(map))
  } catch {
    // Ignore.
  }
}

/** Hours since the document was sent (Sent_At, falling back to created timestamps). null if unknown. */
export function signWellPendingHours(row: BaserowRow, now = Date.now()): number | null {
  const sent = field(row, 'Sent_At', 'sent_at', 'Sent_Date', 'sent_date', 'Created_At', 'created_at')
  const t = parseRecordedAt(sent)
  if (t == null) return null
  return (now - t) / 3_600_000
}

/** Pending / unsigned for more than 72 hours. */
export function isStalePendingSignWell(row: BaserowRow, now = Date.now()): boolean {
  if (!isPendingSignature(row)) return false
  const hours = signWellPendingHours(row, now)
  return hours != null && hours > SIGNWELL_STALE_HOURS
}
