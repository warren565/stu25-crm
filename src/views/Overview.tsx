import { bookingDateKey, bookingTimeLabel, compareBookings, formatLongDate, pacificDateKey } from '../lib/dates'
import { isInboundCall } from '../lib/contacts'
import { countTestRows, field, hasInstagram, hasWebsite, isTestRow, realRows } from '../lib/fields'
import type { BaserowRow, CrmData } from '../types'
import { CallButton, TextButton, Card, EmptyState, MapButton, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  data: CrmData
  hideTest: boolean
  onOpenCalendar: () => void
}

function Kpi({ label, value, testExcluded = 0 }: { label: string; value: number | string; testExcluded?: number }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
      <TestExcludedNote count={testExcluded} />
    </div>
  )
}

function listRows(rows: BaserowRow[], hideTest: boolean): BaserowRow[] {
  return hideTest ? realRows(rows) : rows
}

export function Overview({ data, hideTest, onOpenCalendar }: Props) {
  const today = pacificDateKey()
  // KPIs always count real (non-Test) rows only, even when Hide Test Rows is off.
  const bookings = realRows(data.bookings)
  const callbacks = realRows(data.callbacks)
  const recordings = realRows(data.recordings.filter(isInboundCall))
  const documents = realRows(data.documents)
  const testBookings = countTestRows(data.bookings)
  const testCallbacks = countTestRows(data.callbacks)
  const testRecordings = countTestRows(data.recordings.filter(isInboundCall))
  const testDocuments = countTestRows(data.documents)
  const todaysAll = data.bookings.filter((row) => bookingDateKey(row) === today).sort(compareBookings)
  const todays = listRows(todaysAll, hideTest)
  const todaysReal = realRows(todaysAll).length
  const todaysTest = countTestRows(todaysAll)
  const withWebsite = data.leads.filter((row) => hasWebsite(row)).length
  const withIg = data.leads.filter((row) => hasInstagram(row)).length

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
        <Kpi label="Bookings" value={bookings.length} testExcluded={testBookings} />
        <Kpi label="Callbacks" value={callbacks.length} testExcluded={testCallbacks} />
        <Kpi label="Inbound Calls" value={recordings.length} testExcluded={testRecordings} />
        <Kpi label="SignWell Documents" value={documents.length} testExcluded={testDocuments} />
        <Kpi label="Today's Appointments" value={todaysReal} testExcluded={todaysTest} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">Today's Schedule</h3>
          <p className="text-xs text-zinc-500">
            {todaysReal} booked
            {todaysTest > 0 && !hideTest ? ' \u00b7 ' + todaysTest + ' test shown, not counted' : ''}
            {todaysTest > 0 && hideTest ? ' \u00b7 ' + todaysTest + ' test hidden' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCalendar}
          className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-emerald-300"
        >
          Open calendar
        </button>
      </div>

      {todays.length === 0 ? (
        <EmptyState
          title="No appointments today"
          detail={
            todaysTest > 0 && hideTest
              ? todaysTest + ' test booking' + (todaysTest === 1 ? '' : 's') + ' hidden (Hide Test Rows is on).'
              : "Today's Pacific Time bookings will show up here."
          }
        />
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
