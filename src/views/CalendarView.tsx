import { displayNotes } from '../lib/ignoredAt'
import { useMemo, useState } from 'react'
import {
  addDays,
  bookingDateKey,
  bookingTimeLabel,
  compareBookings,
  formatDisplayDate,
  formatLongDate,
  pacificDateKey,
  startOfWeekSunday,
} from '../lib/dates'
import { countTestRows, field, isTestRow, realRows } from '../lib/fields'
import type { BaserowRow, CalendarRange } from '../types'
import { contactNameFor, rowPhone, type ContactMap } from '../lib/contacts'
import { CallButton, TextButton, Card, EmptyState, MapButton, StatusBadge, TestBadge, ToggleChip } from '../components/ui'

type Props = {
  bookings: BaserowRow[]
  contacts?: ContactMap
  hideTest?: boolean
}

const RANGES: { id: CalendarRange; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'week', label: 'This Week' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'all', label: 'All' },
]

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

export function CalendarView({ bookings, hideTest = false, contacts = {} }: Props) {
  const today = pacificDateKey()
  const [range, setRange] = useState<CalendarRange>('today')
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  // Hide Test Rows only controls whether Test bookings are listed; counts never include them.
  const sorted = useMemo(
    () => [...bookings].filter((row) => !(hideTest && isTestRow(row))).sort(compareBookings),
    [bookings, hideTest],
  )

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

  const visible = sorted.filter((row) => {
    const key = bookingDateKey(row)
    if (selectedDate) return key === selectedDate
    return inRange(key, range, today)
  })
  const visibleReal = realRows(visible).length
  const visibleTest = countTestRows(visible)

  const heading = selectedDate
    ? formatLongDate(selectedDate)
    : range === 'today'
      ? `Today · ${formatLongDate(today)}`
      : RANGES.find((item) => item.id === range)?.label

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">Daily Calendar</h2>
        <p className="text-sm text-zinc-400">Pacific Time · tap a date to see where you need to go</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {RANGES.map((item) => (
          <ToggleChip
            key={item.id}
            active={!selectedDate && range === item.id}
            onClick={() => {
              setSelectedDate(null)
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
                onClick={() => setSelectedDate(date)}
                className={`min-h-16 min-w-[5.5rem] rounded-2xl border px-3 py-2 text-left ${
                  selectedDate === date
                    ? 'border-emerald-400/60 bg-emerald-500/15'
                    : 'border-zinc-800 bg-zinc-900'
                }`}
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
          {visibleTest > 0 ? ' \u00b7 ' + visibleTest + ' test shown, not counted' : ''}
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState title="No appointments in this view" detail="Try another day or range." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => (
            <Card key={row.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-300">{bookingTimeLabel(row)}</p>
                  <p className="text-lg font-semibold text-white">
                    {contactNameFor(contacts, rowPhone(row)) ||
                      field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name') ||
                      'Unnamed'}
                  </p>
                  <p className="text-sm text-zinc-300">{field(row, 'Service_Type', 'service_type') || 'Service TBD'}</p>
                  <p className="mt-1 text-sm text-zinc-400">{field(row, 'Location', 'location') || 'No location'}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge value={field(row, 'Status', 'status')} />
                  {isTestRow(row) ? <TestBadge /> : null}
                </div>
              </div>
              {displayNotes(row) ? (
                <p className="mt-3 text-sm leading-6 text-zinc-300">{displayNotes(row)}</p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <CallButton phone={field(row, 'Phone', 'phone')} />
<TextButton phone={field(row, 'Phone', 'phone')} businessName={field(row, 'Business_Name', 'business_name')} />
                <MapButton location={field(row, 'Location', 'location')} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  )
}
