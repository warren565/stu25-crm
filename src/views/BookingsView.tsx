import { useMemo, useState } from 'react'
import { bookingDateKey, bookingTimeLabel, compareBookings, formatDisplayDate } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import type { BaserowRow } from '../types'
import { CallButton, Card, EmptyState, MapButton, SearchField, SelectField, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  bookings: BaserowRow[]
  hideTest?: boolean
}

export function BookingsView({ bookings, hideTest = false }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [kind, setKind] = useState('all')

  const statuses = useMemo(() => {
    return [...new Set(bookings.map((row) => field(row, 'Status', 'status')).filter(Boolean))].sort()
  }, [bookings])

  const testCount = countTestRows(bookings)
  const realCount = realRows(bookings).length

  const visible = useMemo(() => {
    return [...bookings]
      .sort(compareBookings)
      .filter((row) => {
        if (hideTest && isTestRow(row)) return false
        if (status !== 'all' && field(row, 'Status', 'status') !== status) return false
        if (kind === 'test' && !isTestRow(row)) return false
        if (kind === 'real' && isTestRow(row)) return false
        return matchesQuery(
          [
            field(row, 'Customer_Name', 'customer_name'),
            field(row, 'Phone', 'phone'),
            field(row, 'Service_Type', 'service_type'),
            field(row, 'Location', 'location'),
            field(row, 'Booking_ID', 'booking_id'),
            field(row, 'Notes', 'notes'),
          ],
          query,
        )
      })
  }, [bookings, hideTest, kind, query, status])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Bookings <span className="text-base font-medium text-zinc-400">({realCount} real)</span>
        </h2>
        <TestExcludedNote count={testCount} hidden={hideTest} />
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

      {visible.length === 0 ? (
        <EmptyState title="No bookings match" detail="Adjust search or filters." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const dateKey = bookingDateKey(row)
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-emerald-300">
                      {dateKey ? formatDisplayDate(dateKey) : 'Date TBD'} · {bookingTimeLabel(row)}
                    </p>
                    <p className="text-base font-semibold text-white">
                      {field(row, 'Customer_Name', 'customer_name') || 'Unnamed'}
                    </p>
                    <p className="text-sm text-zinc-300">{field(row, 'Service_Type', 'service_type')}</p>
                    <p className="text-sm text-zinc-400">{field(row, 'Location', 'location') || 'No location'}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge value={field(row, 'Status', 'status')} />
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                {field(row, 'Notes', 'notes') ? (
                  <p className="mt-3 text-sm text-zinc-300">{field(row, 'Notes', 'notes')}</p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
                  <MapButton location={field(row, 'Location', 'location')} />
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
