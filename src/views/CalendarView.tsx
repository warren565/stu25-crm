import { displayNotes } from '../lib/ignoredAt'
import { useEffect, useMemo, useState } from 'react'
import {
  addDays,
  bookingDateKey,
  bookingTimeLabel,
  compareBookings,
  formatDisplayDate,
  formatLongDate,
  pacificDateKey,
  startOfWeekSunday,
  weekdayIndex,
} from '../lib/dates'
import { countTestRows, field, isTestRow, realRows } from '../lib/fields'
import type { BaserowRow, CalendarRange } from '../types'
import { contactNameFor, rowPhone, type ContactMap } from '../lib/contacts'
import { BOOKING_STATUSES, type BookingStatus, type ManualBookingDraft } from '../lib/bookings'
import { CallButton, TextButton, Card, EmptyState, MapButton, StatusBadge, TestBadge, ToggleChip } from '../components/ui'

type Props = {
  bookings: BaserowRow[]
  contacts?: ContactMap
  hideTest?: boolean
  /** Saves a manually added calendar event (live: Baserow POST; demo: local state) and returns the new row. */
  onCreateBooking?: (draft: ManualBookingDraft) => Promise<BaserowRow>
}

const INPUT_CLS =
  'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm [color-scheme:dark]'

function AddEventModal({
  initialDate,
  onClose,
  onSave,
}: {
  initialDate: string
  onClose: () => void
  onSave: (draft: ManualBookingDraft) => Promise<void>
}) {
  const [date, setDate] = useState(initialDate)
  const [time, setTime] = useState('10:00')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState<BookingStatus>('confirmed')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next: Record<string, string> = {}
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Pick a date.'
    if (!/^\d{2}:\d{2}/.test(time)) next.time = 'Pick a time.'
    if (!name.trim()) next.name = 'Enter the business or client name.'
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email or leave it blank.'
    setErrors(next)
    setSaveError('')
    if (Object.keys(next).length) return
    setSaving(true)
    try {
      await onSave({
        date,
        time: time.slice(0, 5),
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        location: location.trim(),
        status,
        notes: notes.trim(),
      })
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save this event. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const err = (key: string) =>
    errors[key] ? <p className="mt-1 text-xs font-semibold text-rose-300">{errors[key]}</p> : null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add Calendar Event"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-700 bg-zinc-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Add Calendar Event</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm font-semibold text-zinc-200"
          >
            Close
          </button>
        </div>
        <p className="mb-3 text-xs text-zinc-400">Times are Pacific Time (Las Vegas).</p>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-zinc-400">Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={INPUT_CLS} required />
            {err('date')}
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-zinc-400">Time *</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" className={INPUT_CLS} required />
            {err('time')}
          </label>
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-zinc-400">Business / Client Name *</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Business or client name"
            aria-label="Business / Client Name"
            className={INPUT_CLS}
            autoFocus
            required
          />
          {err('name')}
        </label>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-zinc-400">Phone</span>
            <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(702) 555-0100" aria-label="Phone" className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-zinc-400">Email</span>
            <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" aria-label="Email" className={INPUT_CLS} />
            {err('email')}
          </label>
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-zinc-400">Address / Location</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Street address, Las Vegas, NV" aria-label="Address / Location" className={INPUT_CLS} />
        </label>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-zinc-400">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as BookingStatus)} aria-label="Status" className={INPUT_CLS}>
            {BOOKING_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-zinc-400">Notes</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Optional notes" aria-label="Notes" className={INPUT_CLS + ' py-2'} />
        </label>

        {saveError ? (
          <p role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
            {saveError}
          </p>
        ) : null}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-11 flex-1 rounded-xl border border-zinc-700 bg-zinc-800 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-11 flex-1 rounded-xl border border-emerald-400/60 bg-emerald-500/25 px-4 text-sm font-bold text-emerald-50 active:bg-emerald-500/40 disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Event'}
          </button>
        </div>
      </form>
    </div>
  )
}

const RANGES: { id: CalendarRange; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'week', label: 'This Week' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'all', label: 'All' },
]

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAX_PILLS = 3

type Tone = 'confirmed' | 'pending' | 'completed' | 'canceled' | 'other'

const TONE_PILL: Record<Tone, string> = {
  confirmed: 'border-emerald-400/40 bg-emerald-500/20 text-emerald-100',
  pending: 'border-sky-400/40 bg-sky-500/20 text-sky-100',
  completed: 'border-violet-400/40 bg-violet-500/20 text-violet-100',
  canceled: 'border-rose-400/40 bg-rose-500/15 text-rose-200 line-through decoration-rose-300/60',
  other: 'border-zinc-500/40 bg-zinc-700/40 text-zinc-200',
}

const TONE_DOT: Record<Tone, string> = {
  confirmed: 'bg-emerald-400',
  pending: 'bg-sky-400',
  completed: 'bg-violet-400',
  canceled: 'bg-rose-400',
  other: 'bg-zinc-400',
}

const LEGEND: { tone: Tone; label: string }[] = [
  { tone: 'confirmed', label: 'Confirmed / Booked' },
  { tone: 'pending', label: 'Pending' },
  { tone: 'completed', label: 'Completed' },
  { tone: 'canceled', label: 'Canceled' },
  { tone: 'other', label: 'Other' },
]

function toneFor(row: BaserowRow): Tone {
  const key = field(row, 'Status', 'status').toLowerCase()
  if (/(cancel|lost|void|declin)/.test(key)) return 'canceled'
  if (/(complete|done|finished)/.test(key)) return 'completed'
  if (/(pending|tentative|requested|new|open)/.test(key)) return 'pending'
  if (/(confirm|booked|scheduled)/.test(key)) return 'confirmed'
  return 'other'
}

function eventName(row: BaserowRow, contacts: ContactMap): string {
  return (
    contactNameFor(contacts, rowPhone(row)) ||
    field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name', 'Business_Name', 'business_name') ||
    'Unnamed'
  )
}

function prettyLabel(raw: string): string {
  if (!raw) return ''
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function twelveHour(time: string): string {
  const m = time.match(/^(\d{1,2}):(\d{2})/)
  if (!m) return time
  const hour = Number(m[1])
  return (hour % 12 || 12) + ':' + m[2] + ' ' + (hour >= 12 ? 'PM' : 'AM')
}

function monthTitle(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, 1, 12)),
  )
}

function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number)
  const d = new Date(Date.UTC(year, month - 1 + delta, 1))
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')
}

function inRange(dateKey: string, range: CalendarRange, today: string): boolean {
  if (!dateKey) return range === 'all'
  const tomorrow = addDays(today, 1)
  const weekStart = startOfWeekSunday(today)
  const weekEnd = addDays(weekStart, 6)
  if (range === 'today') return dateKey === today
  if (range === 'tomorrow') return dateKey === tomorrow
  if (range === 'week') return dateKey >= weekStart && dateKey <= weekEnd
  if (range === 'upcoming') return dateKey >= today
  return true
}

function BookingCard({ row, contacts }: { row: BaserowRow; contacts: ContactMap }) {
  const business = field(row, 'Business_Name', 'business_name')
  const name = eventName(row, contacts)
  const meeting = prettyLabel(field(row, 'Meeting_Type', 'meeting_type'))
  const email = field(row, 'Email', 'email')
  const service = prettyLabel(field(row, 'Service_Type', 'service_type'))
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-emerald-300">{bookingTimeLabel(row)}</p>
          <p className="text-lg font-semibold text-white">{name}</p>
          {business && business !== name ? <p className="text-sm font-medium text-zinc-200">{business}</p> : null}
          <p className="text-sm text-zinc-300">
            {service || 'Service TBD'}
            {meeting ? ' · ' + meeting : ''}
          </p>
          <p className="mt-1 text-sm text-zinc-400">{field(row, 'Location', 'location') || 'No location'}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge value={prettyLabel(field(row, 'Status', 'status'))} />
          {isTestRow(row) ? <TestBadge /> : null}
        </div>
      </div>
      {displayNotes(row) ? (
        <p className="mt-3 text-sm leading-6 text-zinc-300">{displayNotes(row)}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <CallButton phone={field(row, 'Phone', 'phone')} />
        <TextButton phone={field(row, 'Phone', 'phone')} businessName={business} />
        <MapButton location={field(row, 'Location', 'location')} />
        {email ? (
          <a
            href={'mailto:' + email}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-800 px-4 text-sm font-semibold text-zinc-100"
          >
            Email
          </a>
        ) : null}
      </div>
    </Card>
  )
}

export function CalendarView({ bookings, hideTest = false, contacts = {}, onCreateBooking }: Props) {
  const today = pacificDateKey()
  const [view, setView] = useState<'month' | 'list'>('month')
  const [range, setRange] = useState<CalendarRange>('today')
  const [listDate, setListDate] = useState<string | null>(null)
  const [monthKey, setMonthKey] = useState<string>(today.slice(0, 7))
  const [selectedDate, setSelectedDate] = useState<string>(today)
  const [addDate, setAddDate] = useState<string | null>(null)
  const [addedNotice, setAddedNotice] = useState('')

  function openAdd(day: string) {
    if (!onCreateBooking) return
    setAddedNotice('')
    setAddDate(day)
  }

  async function saveManualBooking(draft: ManualBookingDraft) {
    if (!onCreateBooking) throw new Error('Adding events is not available right now.')
    await onCreateBooking(draft)
    goToDate(draft.date)
    setView('month')
    setAddDate(null)
    setAddedNotice('Added ' + draft.name + ' on ' + formatDisplayDate(draft.date) + ' at ' + twelveHour(draft.time) + '.')
  }

  // Hide Test Rows only controls whether Test bookings are listed; counts never include them.
  const sorted = useMemo(
    () => [...bookings].filter((row) => !(hideTest && isTestRow(row))).sort(compareBookings),
    [bookings, hideTest],
  )

  const byDate = useMemo(() => {
    const map = new Map<string, BaserowRow[]>()
    for (const row of sorted) {
      const key = bookingDateKey(row)
      if (!key) continue
      const list = map.get(key) ?? []
      list.push(row)
      map.set(key, list)
    }
    return map
  }, [sorted])

  const undated = useMemo(() => sorted.filter((row) => !bookingDateKey(row)), [sorted])

  const upcomingDates = useMemo(() => {
    const counts = new Map<string, { real: number; test: number }>()
    for (const row of sorted) {
      const key = bookingDateKey(row)
      if (!key || key < today) continue
      const entry = counts.get(key) ?? { real: 0, test: 0 }
      if (isTestRow(row)) entry.test += 1
      else entry.real += 1
      counts.set(key, entry)
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [sorted, today])

  // ---- Month grid ----
  const gridDays = useMemo(() => {
    const first = monthKey + '-01'
    const start = addDays(first, -weekdayIndex(first))
    const nextFirst = shiftMonth(monthKey, 1) + '-01'
    const days: string[] = []
    let cursor = start
    while (cursor < nextFirst || days.length % 7 !== 0) {
      days.push(cursor)
      cursor = addDays(cursor, 1)
    }
    return days
  }, [monthKey])

  const monthRows = useMemo(
    () => sorted.filter((row) => bookingDateKey(row).slice(0, 7) === monthKey),
    [sorted, monthKey],
  )
  const monthReal = realRows(monthRows)
  const monthUpcomingReal = monthReal.filter((row) => bookingDateKey(row) >= today).length
  const monthCanceledReal = monthReal.filter((row) => toneFor(row) === 'canceled').length

  const nextEventDate = useMemo(() => {
    const keys = [...byDate.keys()].filter((k) => k >= today && realRows(byDate.get(k) ?? []).length > 0).sort()
    if (keys.length) return keys[0]
    const any = [...byDate.keys()].filter((k) => k >= today).sort()
    return any[0] ?? null
  }, [byDate, today])

  const selectedRows = byDate.get(selectedDate) ?? []

  function goToDate(dateKey: string) {
    setSelectedDate(dateKey)
    setMonthKey(dateKey.slice(0, 7))
  }

  function goToMonth(next: string) {
    setMonthKey(next)
    if (selectedDate.slice(0, 7) !== next) {
      setSelectedDate(next === today.slice(0, 7) ? today : next + '-01')
    }
  }

  const viewToggle = (
    <div className="inline-flex rounded-xl border border-zinc-700 bg-zinc-900 p-1" role="tablist" aria-label="Calendar view">
      {(['month', 'list'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          role="tab"
          aria-selected={view === mode}
          onClick={() => setView(mode)}
          className={'min-h-9 rounded-lg px-3 text-sm font-semibold ' + (view === mode ? 'bg-emerald-500/25 text-emerald-100' : 'text-zinc-300')}
        >
          {mode === 'month' ? 'Month' : 'List'}
        </button>
      ))}
    </div>
  )

  if (view === 'month') {
    const todayHasEvents = (byDate.get(today) ?? []).length > 0
    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-white">Calendar</h2>
            <p className="text-sm text-zinc-400">Pacific Time · tap a day to see its bookings</p>
            {onCreateBooking ? <p className="text-xs text-zinc-500">Double-click any day to add a time</p> : null}
          </div>
          {viewToggle}
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-2 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-white sm:text-xl" aria-live="polite">
              {monthTitle(monthKey)}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToMonth(shiftMonth(monthKey, -1))}
                aria-label="Previous month"
                className="min-h-10 rounded-xl border border-zinc-700 bg-zinc-800 px-3 text-sm font-semibold text-zinc-100 active:bg-zinc-700"
              >
                ‹ Prev
              </button>
              <button
                type="button"
                onClick={() => goToDate(today)}
                className="min-h-10 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 text-sm font-semibold text-emerald-100 active:bg-emerald-500/30"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => goToMonth(shiftMonth(monthKey, 1))}
                aria-label="Next month"
                className="min-h-10 rounded-xl border border-zinc-700 bg-zinc-800 px-3 text-sm font-semibold text-zinc-100 active:bg-zinc-700"
              >
                Next ›
              </button>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-300">
            <span>
              <span className="font-semibold text-white">{monthReal.length}</span> booking{monthReal.length === 1 ? '' : 's'} this month
            </span>
            <span>
              <span className="font-semibold text-emerald-300">{monthUpcomingReal}</span> upcoming
            </span>
            {monthCanceledReal > 0 ? (
              <span>
                <span className="font-semibold text-rose-300">{monthCanceledReal}</span> canceled
              </span>
            ) : null}
            {countTestRows(monthRows) > 0 ? <span className="text-amber-200/80">{countTestRows(monthRows)} test</span> : null}
          </div>

          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800" role="grid" aria-label={monthTitle(monthKey)}>
            {WEEKDAYS.map((d) => (
              <div key={d} className="bg-zinc-950 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-zinc-400" role="columnheader">
                <span className="sm:hidden">{d.slice(0, 1)}</span>
                <span className="hidden sm:inline">{d}</span>
              </div>
            ))}
            {gridDays.map((day) => {
              const inMonth = day.slice(0, 7) === monthKey
              const isToday = day === today
              const isSelected = day === selectedDate
              const rows = byDate.get(day) ?? []
              const extra = rows.length - MAX_PILLS
              const dayNum = Number(day.slice(8, 10))
              return (
                <button
                  key={day}
                  type="button"
                  role="gridcell"
                  onClick={() => goToDate(day)}
                  onDoubleClick={() => openAdd(day)}
                  title={onCreateBooking ? 'Double-click to add a time' : undefined}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={formatLongDate(day) + (rows.length ? ', ' + rows.length + ' booking' + (rows.length === 1 ? '' : 's') : '')}
                  className={
                    'relative flex select-none min-h-[3.25rem] flex-col items-stretch gap-1 p-1 text-left transition-colors sm:min-h-[6.5rem] sm:p-1.5 ' +
                    (inMonth ? 'bg-zinc-900 hover:bg-zinc-800/80' : 'bg-zinc-950 hover:bg-zinc-900') +
                    (isSelected ? ' ring-2 ring-inset ring-emerald-400' : '')
                  }
                >
                  <span
                    className={
                      'inline-flex h-6 min-w-6 items-center justify-center self-center rounded-full px-1 text-xs font-semibold sm:self-start sm:text-sm ' +
                      (isToday
                        ? 'bg-emerald-400 text-zinc-950 ring-2 ring-emerald-300/50 ring-offset-1 ring-offset-zinc-900'
                        : inMonth
                          ? 'text-zinc-100'
                          : 'text-zinc-600')
                    }
                  >
                    {dayNum}
                  </span>

                  {/* Desktop: compact event pills */}
                  {rows.length > 0 ? (
                    <span className="hidden flex-col gap-0.5 sm:flex">
                      {rows.slice(0, MAX_PILLS).map((row) => (
                        <span
                          key={row.id}
                          className={
                            'truncate rounded-md border px-1 py-0.5 text-[11px] leading-tight ' +
                            TONE_PILL[toneFor(row)] +
                            (isTestRow(row) ? ' opacity-70' : '')
                          }
                          title={bookingTimeLabel(row) + ' · ' + eventName(row, contacts)}
                        >
                          <span className="font-semibold">{bookingTimeLabel(row)}</span> {eventName(row, contacts)}
                          {isTestRow(row) ? ' (test)' : ''}
                        </span>
                      ))}
                      {extra > 0 ? <span className="px-1 text-[11px] font-semibold text-zinc-300">+{extra} more</span> : null}
                    </span>
                  ) : null}

                  {/* Mobile: color dots + count */}
                  {rows.length > 0 ? (
                    <span className="flex flex-wrap items-center justify-center gap-0.5 sm:hidden" aria-hidden="true">
                      {rows.slice(0, 3).map((row) => (
                        <span key={row.id} className={'h-1.5 w-1.5 rounded-full ' + TONE_DOT[toneFor(row)]} />
                      ))}
                      {rows.length > 3 ? <span className="text-[9px] font-semibold text-zinc-300">{rows.length}</span> : null}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400">
            {LEGEND.map((item) => (
              <span key={item.tone} className="inline-flex items-center gap-1">
                <span className={'h-2 w-2 rounded-full ' + TONE_DOT[item.tone]} />
                {item.label}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold text-white">
              {selectedDate === today ? 'Today · ' : ''}
              {formatLongDate(selectedDate)}
            </h3>
            <p className="text-sm text-zinc-400">
              {realRows(selectedRows).length} booked
              {countTestRows(selectedRows) > 0 ? ' · ' + countTestRows(selectedRows) + ' test shown, not counted' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          {onCreateBooking ? (
            <button
              type="button"
              onClick={() => openAdd(selectedDate)}
              className="min-h-10 rounded-full border border-emerald-400/60 bg-emerald-500/20 px-3 text-sm font-semibold text-emerald-100 active:bg-emerald-500/35"
            >
              + Add Event
            </button>
          ) : null}
          {!todayHasEvents && nextEventDate && nextEventDate !== selectedDate ? (
            <button
              type="button"
              onClick={() => goToDate(nextEventDate)}
              className="min-h-10 rounded-full border border-sky-400/50 bg-sky-500/15 px-3 text-sm font-semibold text-sky-100 active:bg-sky-500/30"
            >
              Jump to next event · {formatDisplayDate(nextEventDate)}
            </button>
          ) : null}
          </div>
        </div>

        {addedNotice ? (
          <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
            {addedNotice}
          </p>
        ) : null}

        {selectedRows.length === 0 ? (
          <EmptyState title="No bookings on this day" detail="Tap another day on the calendar." />
        ) : (
          <div className="space-y-3">
            {selectedRows.map((row) => (
              <BookingCard key={row.id} row={row} contacts={contacts} />
            ))}
          </div>
        )}

        {undated.length > 0 ? (
          <p className="text-xs text-zinc-500">
            {undated.length} booking{undated.length === 1 ? '' : 's'} without a date — see the List view (All).
          </p>
        ) : null}

        {addDate && onCreateBooking ? (
          <AddEventModal initialDate={addDate} onClose={() => setAddDate(null)} onSave={saveManualBooking} />
        ) : null}
      </section>
    )
  }

  // ---- List view (original Daily Calendar) ----
  const visible = sorted.filter((row) => {
    const key = bookingDateKey(row)
    if (listDate) return key === listDate
    return inRange(key, range, today)
  })
  const visibleReal = realRows(visible).length
  const visibleTest = countTestRows(visible)

  const heading = listDate
    ? formatLongDate(listDate)
    : range === 'today'
      ? 'Today · ' + formatLongDate(today)
      : RANGES.find((item) => item.id === range)?.label

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Daily Calendar</h2>
          <p className="text-sm text-zinc-400">Pacific Time · tap a date to see where you need to go</p>
        </div>
        {viewToggle}
      </div>

      <div className="flex flex-wrap gap-2">
        {RANGES.map((item) => (
          <ToggleChip
            key={item.id}
            active={!listDate && range === item.id}
            onClick={() => {
              setListDate(null)
              setRange(item.id)
            }}
          >
            {item.label}
          </ToggleChip>
        ))}
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Upcoming days</p>
        <div className="flex flex-wrap gap-2">
          {upcomingDates.length === 0 ? (
            <p className="text-sm text-zinc-500">No upcoming booked dates.</p>
          ) : (
            upcomingDates.map(([date, count]) => (
              <button
                key={date}
                type="button"
                onClick={() => setListDate(date)}
                className={'min-h-16 min-w-[5.5rem] rounded-2xl border px-3 py-2 text-left ' + (
                  listDate === date
                    ? 'border-emerald-400/60 bg-emerald-500/15'
                    : 'border-zinc-800 bg-zinc-900'
                )}
              >
                <p className="text-xs text-zinc-400">{formatDisplayDate(date)}</p>
                <p className="text-sm font-semibold text-white">{count.real} booked</p>
                {count.test > 0 ? <p className="text-[11px] text-amber-200/80">+{count.test} test</p> : null}
              </button>
            ))
          )}
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-white">{heading}</h3>
        <p className="text-sm text-zinc-400">
          {visibleReal} booked
          {visibleTest > 0 ? ' · ' + visibleTest + ' test shown, not counted' : ''}
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState title="No appointments in this view" detail="Try another day or range." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => (
            <BookingCard key={row.id} row={row} contacts={contacts} />
          ))}
        </div>
      )}
    </section>
  )
}
