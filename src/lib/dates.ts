import { PACIFIC_TZ } from '../types'
import { field } from './fields'
import type { BaserowRow } from '../types'

export function pacificDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PACIFIC_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const utc = Date.UTC(year, month - 1, day + days)
  const next = new Date(utc)
  const yyyy = next.getUTCFullYear()
  const mm = String(next.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(next.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function weekdayIndex(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

export function startOfWeekSunday(isoDate: string): string {
  return addDays(isoDate, -weekdayIndex(isoDate))
}

export function formatPacificStamp(date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TZ,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

export function formatDisplayDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day, 12))
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utc)
}

export function formatLongDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day, 12))
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utc)
}

const ZONED_RE = /(Z|[+-]\d{2}:?\d{2})$/i

/** Scheduled_At fallback: live Baserow bookings store the appointment as an ISO datetime. */
function scheduledAt(row: BaserowRow): string {
  return field(row, 'Scheduled_At', 'scheduled_at').trim()
}

function pacificTimeLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC_TZ,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function clockLabel(hour: number, minute: number): string {
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const h = hour % 12 || 12
  return h + ':' + String(minute).padStart(2, '0') + ' ' + suffix
}

export function bookingDateKey(row: BaserowRow): string {
  const raw = field(row, 'Date', 'date', 'Appointment_Date')
  if (raw) {
    const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/)
    if (iso && !(raw.includes('T') && ZONED_RE.test(raw.trim()))) return iso[1]
    const parsed = new Date(raw)
    if (!Number.isNaN(parsed.getTime())) return pacificDateKey(parsed)
    return ''
  }
  const sched = scheduledAt(row)
  if (!sched) return ''
  // With an explicit offset/Z: convert to Pacific. Naive datetimes are already Pacific wall time.
  if (ZONED_RE.test(sched)) {
    const parsed = new Date(sched)
    if (!Number.isNaN(parsed.getTime())) return pacificDateKey(parsed)
  }
  const iso = sched.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]
  const parsed = new Date(sched)
  if (!Number.isNaN(parsed.getTime())) return pacificDateKey(parsed)
  return ''
}

export function bookingTimeLabel(row: BaserowRow): string {
  const explicit = field(row, 'Time', 'time', 'Appointment_Time')
  if (explicit) return explicit
  const sched = scheduledAt(row)
  if (!sched) return 'Time TBD'
  if (ZONED_RE.test(sched)) {
    const parsed = new Date(sched)
    if (!Number.isNaN(parsed.getTime())) return pacificTimeLabel(parsed)
  }
  const clock = sched.match(/[T ](\d{1,2}):(\d{2})/)
  if (clock) return clockLabel(Number(clock[1]), Number(clock[2]))
  return 'Time TBD'
}

export function timeSortValue(label: string): number {
  const text = label.trim()
  const twelve = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i)
  if (twelve) {
    let hour = Number(twelve[1]) % 12
    if (twelve[3].toUpperCase() === 'PM') hour += 12
    return hour * 60 + Number(twelve[2] ?? 0)
  }
  const twentyFour = text.match(/^(\d{1,2}):(\d{2})/)
  if (twentyFour) {
    return Number(twentyFour[1]) * 60 + Number(twentyFour[2])
  }
  return 24 * 60
}

export function compareBookings(a: BaserowRow, b: BaserowRow): number {
  const dateCmp = bookingDateKey(a).localeCompare(bookingDateKey(b))
  if (dateCmp !== 0) return dateCmp
  return timeSortValue(bookingTimeLabel(a)) - timeSortValue(bookingTimeLabel(b))
}

export function formatTimestamp(raw: string): string {
  if (!raw) return '—'
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw
  return formatPacificStamp(parsed)
}

export function formatDuration(raw: string): string {
  if (!raw) return '—'
  if (/[a-z:]/i.test(raw)) return raw
  const seconds = Number(raw)
  if (!Number.isFinite(seconds)) return raw
  const mins = Math.floor(seconds / 60)
  const secs = Math.round(seconds % 60)
  return `${mins}m ${String(secs).padStart(2, '0')}s`
}
