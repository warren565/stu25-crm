import { cleanToken } from './baserow'
import { TABLES, type BaserowRow } from '../types'

const BASEROW_ORIGIN = 'https://api.baserow.io'

/** Status values written to Baserow Bookings 1398837 (live rows use lowercase text, e.g. "confirmed", "canceled"). */
export const BOOKING_STATUSES = [
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'canceled', label: 'Canceled' },
] as const

export type BookingStatus = (typeof BOOKING_STATUSES)[number]['value']

export type ManualBookingDraft = {
  /** YYYY-MM-DD, Pacific calendar day */
  date: string
  /** HH:MM 24h, Pacific wall-clock time */
  time: string
  name: string
  phone: string
  email: string
  location: string
  status: BookingStatus
  notes: string
}

/**
 * Combine a Pacific date + time into Scheduled_At.
 * Live rows store naive ISO datetimes that CalendarView/BookingsView read as Pacific wall time
 * (e.g. "2026-12-21T20:00:00"), so we write the same shape.
 */
export function scheduledAtFromPacific(date: string, time: string): string {
  return date + 'T' + time + ':00'
}

/** "14:30" -> "2:30 PM" (same label format Demo Mode bookings use in their Time field). */
export function twelveHourLabel(time: string): string {
  const m = time.match(/^(\d{1,2}):(\d{2})/)
  if (!m) return time
  const hour = Number(m[1])
  const suffix = hour >= 12 ? 'PM' : 'AM'
  return (hour % 12 || 12) + ':' + m[2] + ' ' + suffix
}

/** Current Pacific wall time as "YYYY-MM-DDTHH:MM:SS" (matches existing Created_At values). */
export function pacificNowNaive(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return get('year') + '-' + get('month') + '-' + get('day') + 'T' + get('hour') + ':' + get('minute') + ':' + get('second')
}

export function manualBookingId(now = Date.now()): string {
  return 'manual-' + now.toString(36)
}

/** Baserow payload (user_field_names) for a manually added calendar event. Only real 1398837 columns. */
export function manualBookingPayload(draft: ManualBookingDraft): Record<string, string> {
  const name = draft.name.trim()
  return {
    Booking_ID: manualBookingId(),
    Caller_Name: name,
    Business_Name: name,
    Phone: draft.phone.trim(),
    Email: draft.email.trim(),
    Scheduled_At: scheduledAtFromPacific(draft.date, draft.time),
    Location: draft.location.trim(),
    Status: draft.status,
    Agent: 'Manual',
    Notes: draft.notes.trim(),
    Created_At: pacificNowNaive(),
    Category: '',
  }
}

/** Demo Mode row: same values plus the Date/Time fields Demo bookings use. */
export function manualBookingDemoRow(draft: ManualBookingDraft, id: number): BaserowRow {
  return {
    id,
    ...manualBookingPayload(draft),
    Date: draft.date,
    Time: twelveHourLabel(draft.time),
    Category: 'Real',
  }
}

/** POST a new row to Baserow Bookings 1398837 and return the created row. */
export async function createBookingRow(rawToken: string, draft: ManualBookingDraft): Promise<BaserowRow> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('Not connected to Baserow. Connect your token and try again.')
  let response: Response
  try {
    response = await fetch(BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.bookings + '/?user_field_names=true', {
      method: 'POST',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(manualBookingPayload(draft)),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow. Check your connection and try again.')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('Baserow rejected this save (' + response.status + '). The token may not allow creating bookings.')
  }
  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.json()) as { error?: string; detail?: unknown }
      detail = body.error ? ' ' + body.error : ''
    } catch {
      detail = ''
    }
    throw new Error('Baserow could not save this event (' + response.status + ').' + detail)
  }
  return (await response.json()) as BaserowRow
}
