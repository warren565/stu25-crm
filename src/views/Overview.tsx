import { bookingDateKey, bookingTimeLabel, compareBookings, formatLongDate, pacificDateKey } from '../lib/dates'
import { isInboundCall } from '../lib/contacts'
import { countTestRows, field, hasInstagram, hasWebsite, isTestRow, realRows } from '../lib/fields'
import type { BaserowRow, CrmData } from '../types'
import { CallButton, TextButton, Card, EmptyState, MapButton, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

import { useMemo } from 'react'
import {
  buildCalledPhoneIndex,
  leadOutcomeInfo,
  EMPTY_CALLED_LEADS,
  type CalledLeadState,
} from '../lib/calledLeads'
import { isBadLead, type BadLeadState } from '../lib/badLeads'
import type { CallFilter } from './LeadsView'
import { buildCampaigns, campaignVmDroppedCount, isVmDroppedCall, readCampaignsState, type Campaign } from '../lib/campaigns'

export type LeadReviewCounts = { called: number; answered: number; voicemail: number; not_answered: number }

type Props = {
  data: CrmData
  hideTest: boolean
  onOpenCalendar: () => void
  calledLeads?: CalledLeadState
  badLeads?: BadLeadState
  /** Jump to the Leads tab opened on this outcome bucket. */
  onOpenLeads?: (bucket: CallFilter) => void
  /** Live campaign list (campaigns.json) for the VM Dropped count. */
  campaignSeed?: Campaign[]
  /** Jump to the Campaigns tab. */
  onOpenCampaigns?: () => void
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

export function Overview({
  data,
  hideTest,
  onOpenCalendar,
  calledLeads = EMPTY_CALLED_LEADS,
  badLeads,
  onOpenLeads,
  campaignSeed,
  onOpenCampaigns,
}: Props) {
  // Same bucketing as the Leads tab (leadOutcomeInfo over the same recordings / bookings / callbacks,
  // Bad Leads hidden like the Leads default view), so the two always match.
  const review = useMemo<LeadReviewCounts>(() => {
    const index = buildCalledPhoneIndex(data.recordings, data.bookings, data.callbacks)
    const c = { called: 0, answered: 0, voicemail: 0, not_answered: 0 }
    for (const row of data.leads) {
      if (badLeads && isBadLead(row, badLeads)) continue
      const o = leadOutcomeInfo(row, index, calledLeads).outcome
      if (o === 'answered' || o === 'voicemail' || o === 'not_answered') {
        c[o] += 1
        c.called += 1
      }
    }
    return c
  }, [data.leads, data.recordings, data.bookings, data.callbacks, calledLeads, badLeads])

  // VM Dropped (Warren, Dec 21 2026): outbound Call Recordings rows whose Notes contain vm_dropped
  // (not vm_dropped=false), plus any campaign vmDroppedCount beyond the tagged rows in that campaign
  // (never double-counted). Test rows (incl. Warren's test line) are always excluded, like the KPIs.
  const vmDropped = useMemo(() => {
    const recordings = realRows(data.recordings)
    const tagged = recordings.filter(isVmDroppedCall).length
    let extra = 0
    try {
      const { campaigns } = buildCampaigns({
        recordings,
        bookings: realRows(data.bookings),
        hideTest: true,
        state: readCampaignsState(),
        seed: campaignSeed,
      })
      for (const c of campaigns) {
        const fromRows = c.calls.filter(isVmDroppedCall).length
        extra += Math.max(0, campaignVmDroppedCount(c) - fromRows)
      }
    } catch {
      // Campaign metadata unavailable: fall back to the tagged call rows only.
    }
    return tagged + extra
  }, [data.recordings, data.bookings, campaignSeed])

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

      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-white">Leads Calling Review</h3>
            <p className="text-xs text-zinc-500">
              Live from Las Vegas Leads · same Answered / Voicemail / Not Answered buckets as the Leads tab. Tap a card to open that bucket.
            </p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="overview-leads-calling-review">
          {(
            [
              ['all', 'Leads Called', review.called, 'border-sky-500/30 bg-sky-500/10 text-sky-200'],
              ['answered', 'Answered', review.answered, 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'],
              ['voicemail', 'Voicemail', review.voicemail, 'border-amber-400/30 bg-amber-400/10 text-amber-200'],
              ['not_answered', 'Not Answered', review.not_answered, 'border-slate-400/30 bg-slate-500/15 text-slate-200'],
            ] as [CallFilter, string, number, string][]
          ).map(([bucket, label, value, tone]) => (
            <button
              key={label}
              type="button"
              data-testid={'overview-review-' + bucket}
              onClick={() => onOpenLeads?.(bucket)}
              className={'min-h-20 rounded-2xl border p-4 text-left transition hover:brightness-125 ' + tone}
            >
              <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
              <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
            </button>
          ))}
          <button
            type="button"
            data-testid="overview-review-vm-dropped"
            onClick={() => onOpenCampaigns?.()}
            title="Voicemail drops completed by campaigns. Tap to open Campaigns."
            className="col-span-2 min-h-20 rounded-2xl border border-fuchsia-400/40 bg-fuchsia-500/10 p-4 text-left text-fuchsia-200 transition hover:brightness-125 sm:col-span-1"
          >
            <p className="text-xs font-semibold uppercase tracking-wide">📼 VM Dropped</p>
            <p className="mt-2 text-2xl font-semibold text-white">{vmDropped}</p>
          </button>
        </div>
      </Card>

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
