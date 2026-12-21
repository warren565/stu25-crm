import { bookingDateKey, bookingTimeLabel, compareBookings, formatLongDate, pacificDateKey } from '../lib/dates'
import { field, hasValue, isTestRow } from '../lib/fields'
import type { BaserowRow, CrmData } from '../types'
import { CallButton, Card, EmptyState, MapButton, StatusBadge, TestBadge } from '../components/ui'

type Props = {
  data: CrmData
  hideTest: boolean
  onOpenCalendar: () => void
}

function Kpi({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
    </div>
  )
}

function visibleOps(rows: BaserowRow[], hideTest: boolean): BaserowRow[] {
  return hideTest ? rows.filter((row) => !isTestRow(row)) : rows
}

export function Overview({ data, hideTest, onOpenCalendar }: Props) {
  const today = pacificDateKey()
  const bookings = visibleOps(data.bookings, hideTest)
  const callbacks = visibleOps(data.callbacks, hideTest)
  const recordings = visibleOps(data.recordings, hideTest)
  const documents = visibleOps(data.documents, hideTest)
  const todays = bookings.filter((row) => bookingDateKey(row) === today).sort(compareBookings)
  const withWebsite = data.leads.filter((row) => hasValue(row, 'Website', 'website')).length
  const withIg = data.leads.filter((row) => hasValue(row, 'IG_Handle', 'Instagram', 'ig_handle', 'instagram')).length

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-white">Pipeline snapshot</h2>
        <p className="text-sm text-zinc-400">{formatLongDate(today)} · Pacific Time</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Total Leads" value={data.leads.length} />
        <Kpi label="Leads w/ Website" value={withWebsite} />
        <Kpi label="Leads w/ Instagram" value={withIg} />
        <Kpi label="Bookings" value={bookings.length} />
        <Kpi label="Callbacks" value={callbacks.length} />
        <Kpi label="Call Recordings" value={recordings.length} />
        <Kpi label="SignWell Documents" value={documents.length} />
        <Kpi label="Today's Appointments" value={todays.length} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-white">Today's Schedule</h3>
        <button
          type="button"
          onClick={onOpenCalendar}
          className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-emerald-300"
        >
          Open calendar
        </button>
      </div>

      {todays.length === 0 ? (
        <EmptyState title="No appointments today" detail="Today's Pacific Time bookings will show up here." />
      ) : (
        <div className="space-y-3">
          {todays.map((row) => (
            <Card key={row.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-300">{bookingTimeLabel(row)}</p>
                  <p className="text-base font-semibold text-white">{field(row, 'Customer_Name', 'customer_name') || 'Unnamed'}</p>
                  <p className="text-sm text-zinc-400">{field(row, 'Location', 'location') || 'No location'}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge value={field(row, 'Status', 'status')} />
                  {isTestRow(row) ? <TestBadge /> : null}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <CallButton phone={field(row, 'Phone', 'phone')} />
                <MapButton location={field(row, 'Location', 'location')} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  )
}
