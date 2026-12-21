import { useMemo, useState } from 'react'
import { bookingDateKey, bookingTimeLabel, compareBookings, formatDisplayDate } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import { isIgnoredBooking, type IgnoredState } from '../lib/ignored'
import type { BaserowRow } from '../types'
import { contactNameFor, rowPhone, type ContactMap } from '../lib/contacts'
import { BusinessNameLine, displayBusiness, type BusinessEditHandler, type BusinessOverrides } from '../components/BusinessName'
import { displayNotes } from '../lib/ignoredAt'
import { CallButton, TextButton, Card, EmptyState, MapButton, SearchField, SelectField, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  bookings: BaserowRow[]
  hideTest?: boolean
  ignoredState: IgnoredState
  onIgnore: (row: BaserowRow) => void
  onRestore: (row: BaserowRow) => void
  contacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
}

export function BookingsView({ bookings, hideTest = false, ignoredState, onIgnore, onRestore, contacts = {}, businessOverrides = {}, onEditBusiness }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [kind, setKind] = useState('all')
  const [showIgnored, setShowIgnored] = useState(false)

  const isIgnored = (row: BaserowRow) => isIgnoredBooking(row, ignoredState)
  // Active batch = everything not ignored. Counts and filters below use only this.
  const active = bookings.filter((row) => !isIgnored(row))
  const ignoredCount = bookings.length - active.length

  const statuses = useMemo(() => {
    return [...new Set(active.map((row) => field(row, 'Status', 'status')).filter(Boolean))].sort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, ignoredState])

  const testCount = countTestRows(active)
  const realCount = realRows(active).length

  const visible = useMemo(() => {
    const pool = showIgnored ? bookings : active
    return [...pool]
      .sort(compareBookings)
      .filter((row) => {
        if (hideTest && isTestRow(row)) return false
        // Ignored rows have Status "Ignored"; don't let the status filter hide them.
        if (isIgnored(row)) {
          if (kind === 'test' && !isTestRow(row)) return false
          if (kind === 'real' && isTestRow(row)) return false
          return matchesQuery(
            [
              contactNameFor(contacts, rowPhone(row)),
              field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name'),
              field(row, 'Business_Name', 'business_name'),
              field(row, 'Phone', 'phone'),
              field(row, 'Service_Type', 'service_type'),
              field(row, 'Location', 'location'),
              field(row, 'Booking_ID', 'booking_id'),
              field(row, 'Notes', 'notes'),
            ],
            query,
          )
        }
        if (status !== 'all' && field(row, 'Status', 'status') !== status) return false
        if (kind === 'test' && !isTestRow(row)) return false
        if (kind === 'real' && isTestRow(row)) return false
        return matchesQuery(
          [
            field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name'),
            field(row, 'Business_Name', 'business_name'),
            field(row, 'Phone', 'phone'),
            field(row, 'Service_Type', 'service_type'),
            field(row, 'Location', 'location'),
            field(row, 'Booking_ID', 'booking_id'),
            field(row, 'Notes', 'notes'),
          ],
          query,
        )
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, hideTest, kind, query, status, showIgnored, ignoredState, contacts])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Bookings <span className="text-base font-medium text-zinc-400">({realCount} real)</span>
        </h2>
        <TestExcludedNote count={testCount} hidden={hideTest} />
        {ignoredCount > 0 ? (
          <span className="block text-[11px] font-medium text-zinc-500">{ignoredCount} ignored</span>
        ) : null}
      </div>
      <SearchField value={query} onChange={setQuery} placeholder="Search name, phone, service, location" />
      <div className="flex flex-col gap-3 sm:flex-row">
        <SelectField label="Status" value={status} onChange={setStatus}>
          <option value="all">All statuses</option>
          {statuses.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </SelectField>
        <SelectField label="Test / Real" value={kind} onChange={setKind}>
          <option value="all">All rows</option>
          <option value="real">Real</option>
          <option value="test">Test</option>
        </SelectField>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={showIgnored}
          onClick={() => setShowIgnored((value) => !value)}
          className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
            showIgnored
              ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
              : 'border-zinc-700 text-zinc-200'
          }`}
        >
          {showIgnored ? 'Hide ignored' : 'Show ignored'} ({ignoredCount})
        </button>
      </div>
      {showIgnored && ignoredCount > 0 ? (
        <p className="text-[11px] text-zinc-500">Ignored items auto-delete after 14 days.</p>
      ) : null}

      {visible.length === 0 ? (
        <EmptyState title="No bookings match" detail="Adjust search or filters." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const dateKey = bookingDateKey(row)
            const ignored = isIgnored(row)
            return (
              <Card key={row.id}>
                <div className={`flex items-start justify-between gap-3 ${ignored ? 'opacity-60' : ''}`}>
                  <div>
                    <p className="text-sm text-emerald-300">
                      {dateKey ? formatDisplayDate(dateKey) : 'Date TBD'} · {bookingTimeLabel(row)}
                    </p>
                    <p className="text-base font-semibold text-white">
                      {contactNameFor(contacts, rowPhone(row)) ||
                        field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name', 'Business_Name') ||
                        'Unnamed'}
                    </p>
                    <BusinessNameLine
                      table="bookings"
                      row={row}
                      contacts={contacts}
                      overrides={businessOverrides}
                      onEdit={onEditBusiness}
                    />
                    <p className="text-sm text-zinc-300">{field(row, 'Service_Type', 'service_type')}</p>
                    <p className="text-sm text-zinc-400">{field(row, 'Location', 'location') || 'No location'}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {ignored ? (
                      <span className="inline-flex rounded-full border border-zinc-500/50 bg-zinc-700/40 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
                        Ignored
                      </span>
                    ) : (
                      <StatusBadge value={field(row, 'Status', 'status')} />
                    )}
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                {displayNotes(row) ? (
                  <p className="mt-3 text-sm text-zinc-300">{displayNotes(row)}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
                  <TextButton
                    phone={field(row, 'Phone', 'phone')}
                    contactName={contactNameFor(contacts, rowPhone(row)) || field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name')}
                    businessName={displayBusiness('bookings', row, contacts, businessOverrides)}
                  />
                  <MapButton location={field(row, 'Location', 'location')} />
                  {ignored ? (
                    <button
                      type="button"
                      onClick={() => onRestore(row)}
                      aria-label="Restore booking to the active batch"
                      className="ml-auto inline-flex min-h-11 min-w-[5.5rem] items-center justify-center rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200 active:bg-emerald-500/30"
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onIgnore(row)}
                      aria-label="Ignore booking and remove it from the active batch"
                      className="ml-auto inline-flex min-h-11 min-w-[5.5rem] items-center justify-center rounded-xl border border-zinc-600 bg-zinc-800 px-4 text-sm font-semibold text-zinc-200 active:bg-zinc-700"
                    >
                      Ignore
                    </button>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
