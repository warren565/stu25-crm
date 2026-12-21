import { field, isTestRow } from './fields'
import type { BaserowRow } from '../types'

/**
 * Ignored bookings.
 *
 * A booking is ignored when Baserow says Status = "Ignored" OR when it is in this
 * browser's localStorage mirror. The local mirror has two lists:
 * - ignored: ids ignored on this device (also the fallback when Baserow can't be written)
 * - restored: ids restored on this device while Baserow still says "Ignored"
 *   (e.g. the Baserow write failed or hasn't finished), so Restore sticks locally.
 * When Baserow later agrees with a local entry, the entry is cleaned up.
 */
export type IgnoredState = {
  ignored: number[]
  restored: number[]
}

export const EMPTY_IGNORED: IgnoredState = { ignored: [], restored: [] }

export const IGNORED_BOOKINGS_KEY = 'stu25_ignored_bookings'

function ids(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0))]
}

export function readIgnoredState(): IgnoredState {
  try {
    const raw = localStorage.getItem(IGNORED_BOOKINGS_KEY)
    if (!raw) return EMPTY_IGNORED
    const parsed: unknown = JSON.parse(raw)
    // Older/simple format: a plain array of ignored ids.
    if (Array.isArray(parsed)) return { ignored: ids(parsed), restored: [] }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>
      return { ignored: ids(obj.ignored), restored: ids(obj.restored) }
    }
  } catch {
    // Ignore corrupt storage.
  }
  return EMPTY_IGNORED
}

export function writeIgnoredState(state: IgnoredState): void {
  try {
    localStorage.setItem(
      IGNORED_BOOKINGS_KEY,
      JSON.stringify({ ignored: ids(state.ignored), restored: ids(state.restored) }),
    )
  } catch {
    // Storage full or blocked; state still lives in memory for this session.
  }
}

export function hasIgnoredStatus(row: BaserowRow): boolean {
  return /^ignored$/i.test(field(row, 'Status', 'status'))
}

export function isIgnoredBooking(row: BaserowRow, state: IgnoredState): boolean {
  if (state.restored.includes(row.id)) return false
  return hasIgnoredStatus(row) || state.ignored.includes(row.id)
}

export function markIgnored(state: IgnoredState, id: number): IgnoredState {
  return {
    ignored: state.ignored.includes(id) ? state.ignored : [...state.ignored, id],
    restored: state.restored.filter((x) => x !== id),
  }
}

export function markRestored(state: IgnoredState, id: number, baserowStillIgnored: boolean): IgnoredState {
  return {
    ignored: state.ignored.filter((x) => x !== id),
    restored: baserowStillIgnored
      ? state.restored.includes(id)
        ? state.restored
        : [...state.restored, id]
      : state.restored.filter((x) => x !== id),
  }
}

/**
 * Reconcile the local mirror with Baserow.
 *
 * Local `ignored` ids are kept even after Baserow shows Status = "Ignored": they are
 * this device's durable record of "Warren ignored this". If a background sync later
 * rewrites Status back to "confirmed", the booking stays hidden here and the CRM
 * re-applies "Ignored" to Baserow (see ignoredIdsToReapply). Only Restore removes an id.
 */
export function reconcileIgnored(state: IgnoredState, bookings: BaserowRow[]): IgnoredState {
  const byId = new Map(bookings.map((row) => [row.id, row]))
  const ignored = state.ignored
  const restored = state.restored.filter((id) => {
    const row = byId.get(id)
    return !row || hasIgnoredStatus(row)
  })
  if (ignored.length === state.ignored.length && restored.length === state.restored.length) return state
  return { ignored, restored }
}

export function activeBookings(bookings: BaserowRow[], state: IgnoredState): BaserowRow[] {
  return bookings.filter((row) => !isIgnoredBooking(row, state))
}

export function isActiveRealBooking(row: BaserowRow, state: IgnoredState): boolean {
  return !isTestRow(row) && !isIgnoredBooking(row, state)
}

/**
 * Status a booking had before it was ignored, so Restore can put it back
 * (falls back to "confirmed", the value Baserow uses for live bookings).
 */
export const IGNORED_PREV_STATUS_KEY = 'stu25_ignored_booking_prev_status'

export function readPrevStatuses(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(IGNORED_PREV_STATUS_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string' && v) out[k] = v
      }
      return out
    }
  } catch {
    // Ignore corrupt storage.
  }
  return {}
}

export function writePrevStatuses(map: Record<string, string>): void {
  try {
    localStorage.setItem(IGNORED_PREV_STATUS_KEY, JSON.stringify(map))
  } catch {
    // Ignore.
  }
}

/**
 * Rows this device ignored whose Baserow Status is no longer "Ignored" (e.g. a server
 * sync reset it). The CRM writes "Ignored" back for these so every device agrees.
 * Rows restored on this device are never re-applied.
 */
export function ignoredIdsToReapply(state: IgnoredState, rows: BaserowRow[]): number[] {
  if (state.ignored.length === 0) return []
  const wanted = new Set(state.ignored)
  return rows
    .filter((row) => wanted.has(row.id) && !state.restored.includes(row.id) && !hasIgnoredStatus(row))
    .map((row) => row.id)
}
