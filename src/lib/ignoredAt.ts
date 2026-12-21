/**
 * ignored_at markers for the 14-day auto-delete of ignored items.
 *
 * When Warren ignores a Booking or SignWell agreement, the CRM records the date:
 * - in this browser's localStorage (id -> ISO timestamp), and
 * - in the Baserow Bookings Notes as a trailing "[ignored_at:YYYY-MM-DD]" marker
 *   (SignWell Documents has no Notes column, so only localStorage there).
 * baserow_sync.py deletes an ignored Bookings row only when that marker exists and is
 * more than 14 days old, and strips the marker from Notes whenever it syncs a booking.
 */
import type { BaserowRow } from '../types'

export const IGNORED_AT_BOOKINGS_KEY = 'stu25_ignored_bookings_at'
export const IGNORED_AT_SIGNWELL_KEY = 'stu25_ignored_signwell_at'
export const IGNORED_AUTO_DELETE_DAYS = 14

const MARKER_RE = /\s*\[ignored_at:\d{4}-\d{2}-\d{2}\]/gi

export type IgnoredAtMap = Record<string, string>

export function readIgnoredAt(key: string): IgnoredAtMap {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: IgnoredAtMap = {}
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

export function writeIgnoredAt(key: string, map: IgnoredAtMap): void {
  try {
    localStorage.setItem(key, JSON.stringify(map))
  } catch {
    // Storage full or blocked.
  }
}

export function setIgnoredAt(key: string, id: number, iso = new Date().toISOString()): void {
  writeIgnoredAt(key, { ...readIgnoredAt(key), [String(id)]: iso })
}

export function clearIgnoredAt(key: string, id: number): void {
  const map = readIgnoredAt(key)
  if (!(String(id) in map)) return
  delete map[String(id)]
  writeIgnoredAt(key, map)
}

/** Local calendar date (YYYY-MM-DD) for the marker. */
export function markerDate(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function stripIgnoredAtMarker(notes: string): string {
  return (notes ?? '').replace(MARKER_RE, '').trim()
}

export function withIgnoredAtMarker(notes: string, date = markerDate()): string {
  const base = stripIgnoredAtMarker(notes)
  return (base ? base + ' ' : '') + `[ignored_at:${date}]`
}

export function readIgnoredAtMarker(notes: string): string | null {
  const m = /\[ignored_at:(\d{4}-\d{2}-\d{2})\]/i.exec(notes ?? '')
  return m ? m[1] : null
}

/** Notes text for display, without the hidden ignored_at marker. */
export function displayNotes(row: BaserowRow): string {
  const raw = row['Notes'] ?? row['notes']
  return stripIgnoredAtMarker(typeof raw === 'string' ? raw : raw == null ? '' : String(raw))
}
