import { useMemo, useState } from 'react'
import { field, hasInstagram, hasWebsite as rowHasWebsite, leadInstagram, leadWebsite, matchesQuery } from '../lib/fields'
import { instagramHref, websiteHref } from '../lib/links'
import type { BaserowRow } from '../types'
import { EditableName } from '../components/EditableName'
import {
  displayBusiness,
  type BusinessEditHandler,
  type BusinessOverrides,
} from '../components/BusinessName'
import type { ContactMap } from '../lib/contacts'
import { CallButton, TextButton, Card, EmptyState, SearchField, SelectField, StatusBadge, ToggleChip } from '../components/ui'
import { isBadLead, type BadLeadState } from '../lib/badLeads'
import {
  buildCalledPhoneIndex,
  calledDateLabel,
  leadCalledInfo,
  type CalledLeadState,
  EMPTY_CALLED_LEADS,
} from '../lib/calledLeads'

type Props = {
  leads: BaserowRow[]
  contacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead mirror (localStorage stu25_bad_leads_v1) + Baserow War_Status "Bad Lead". */
  badLeads?: BadLeadState
  onMarkBadLead?: (row: BaserowRow) => void
  onRestoreBadLead?: (row: BaserowRow) => void
  /** Call Recordings / Bookings / Callbacks used to detect leads already called by phone. */
  recordings?: BaserowRow[]
  bookings?: BaserowRow[]
  callbacks?: BaserowRow[]
  /** Manual Mark Called / Unmark made on this device. */
  calledLeads?: CalledLeadState
  onMarkCalled?: (row: BaserowRow) => void
  onUnmarkCalled?: (row: BaserowRow) => void
}

type CallFilter = 'not_called' | 'called' | 'all'

const PAGE_SIZE = 50

function leadName(row: BaserowRow): string {
  return field(row, 'Business_Name', 'business_name', 'Name', 'name') || 'Unnamed lead'
}

export function LeadsView({
  leads: allLeads,
  contacts = {},
  businessOverrides = {},
  onEditBusiness,
  badLeads,
  onMarkBadLead,
  onRestoreBadLead,
  recordings = [],
  bookings = [],
  callbacks = [],
  calledLeads = EMPTY_CALLED_LEADS,
  onMarkCalled,
  onUnmarkCalled,
}: Props) {
  const [showBad, setShowBad] = useState(false)
  const isBad = (row: BaserowRow) => (badLeads ? isBadLead(row, badLeads) : false)
  const badCount = allLeads.filter(isBad).length
  // Default view hides Bad Leads; "Show Bad Leads" brings them back with Restore.
  const leads = useMemo(() => (showBad ? allLeads : allLeads.filter((row) => !isBad(row))), [allLeads, badLeads, showBad])
  const activeCount = allLeads.length - badCount
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [hasWebsite, setHasWebsite] = useState(false)
  const [hasIg, setHasIg] = useState(false)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<BaserowRow | null>(null)
  // Called / Not Called category. Default "Not Called" so uncalled leads are ready to work.
  const [callFilter, setCallFilter] = useState<CallFilter>('not_called')

  const calledIndex = useMemo(
    () => buildCalledPhoneIndex(recordings, bookings, callbacks),
    [recordings, bookings, callbacks],
  )
  const calledInfo = useMemo(() => {
    const map = new Map<number, ReturnType<typeof leadCalledInfo>>()
    for (const row of allLeads) map.set(row.id, leadCalledInfo(row, calledIndex, calledLeads))
    return map
  }, [allLeads, calledIndex, calledLeads])
  const isCalled = (row: BaserowRow) => calledInfo.get(row.id)?.called ?? false

  const categories = useMemo(() => {
    return [...new Set(leads.map((row) => field(row, 'category', 'Category')).filter(Boolean))].sort()
  }, [leads])

  // Leads matching search + business category + website/IG filters (before the Called split).
  const baseFiltered = useMemo(() => {
    return leads.filter((row) => {
      if (category !== 'all' && field(row, 'category', 'Category') !== category) return false
      if (hasWebsite && !rowHasWebsite(row)) return false
      if (hasIg && !hasInstagram(row)) return false
      return matchesQuery(
        [
          leadName(row),
          field(row, 'Phone', 'phone'),
          field(row, 'category', 'Category'),
          field(row, 'Website', 'website'),
          field(row, 'IG_Handle', 'Instagram', 'instagram'),
        ],
        query,
      )
    })
  }, [category, hasIg, hasWebsite, leads, query])

  const calledCount = useMemo(() => baseFiltered.filter(isCalled).length, [baseFiltered, calledInfo])
  const notCalledCount = baseFiltered.length - calledCount

  const filtered = useMemo(() => {
    if (callFilter === 'all') return baseFiltered
    return baseFiltered.filter((row) => (callFilter === 'called' ? isCalled(row) : !isCalled(row)))
  }, [baseFiltered, callFilter, calledInfo])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">Las Vegas Leads</h2>
        <p className="text-sm text-zinc-400">
          {filtered.length} matching · <span data-testid="active-leads-count">{activeCount} active</span>
          {badCount > 0 ? ' · ' + badCount + ' bad lead' + (badCount === 1 ? '' : 's') : ''}
        </p>
      </div>
      <div
        role="tablist"
        aria-label="Called category"
        data-testid="lead-call-tabs"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-1.5"
      >
        {(
          [
            ['not_called', 'Not Called', notCalledCount],
            ['called', 'Called', calledCount],
            ['all', 'All Leads', baseFiltered.length],
          ] as [CallFilter, string, number][]
        ).map(([key, label, count]) => {
          const active = callFilter === key
          const tone =
            key === 'called'
              ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
              : key === 'not_called'
                ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                : 'border-zinc-400/60 bg-zinc-700/60 text-white'
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={'lead-call-tab-' + key}
              onClick={() => {
                setCallFilter(key)
                setPage(1)
              }}
              className={
                'flex min-h-12 min-w-0 flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition ' +
                (active ? tone : 'border-transparent text-zinc-400 hover:text-zinc-200')
              }
            >
              <span className="truncate text-xs font-semibold sm:text-sm">{label}</span>
              <span className="text-base font-bold leading-tight sm:text-lg" data-testid={'lead-call-count-' + key}>
                {count.toLocaleString()}
              </span>
            </button>
          )
        })}
      </div>
      <SearchField
        value={query}
        onChange={(value) => {
          setQuery(value)
          setPage(1)
        }}
        placeholder="Search name, phone, category, website"
      />
      <SelectField
        label="Category"
        value={category}
        onChange={(value) => {
          setCategory(value)
          setPage(1)
        }}
      >
        <option value="all">All categories</option>
        {categories.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </SelectField>
      <div className="flex flex-wrap gap-2">
        <ToggleChip
          active={hasWebsite}
          onClick={() => {
            setHasWebsite((value) => !value)
            setPage(1)
          }}
        >
          Has Website
        </ToggleChip>
        <ToggleChip
          active={hasIg}
          onClick={() => {
            setHasIg((value) => !value)
            setPage(1)
          }}
        >
          Has IG
        </ToggleChip>
        {badCount > 0 || showBad ? (
          <button
            type="button"
            aria-pressed={showBad}
            data-testid="show-bad-leads"
            onClick={() => {
              setShowBad((value) => !value)
              setPage(1)
            }}
            className={
              'min-h-11 rounded-xl border px-3 text-sm font-semibold ' +
              (showBad ? 'border-rose-400/50 bg-rose-500/15 text-rose-200' : 'border-zinc-700 text-zinc-200')
            }
          >
            {showBad ? 'Hide Bad Leads' : 'Show Bad Leads'} ({badCount})
          </button>
        ) : null}
      </div>

      {pageRows.length === 0 ? (
        <EmptyState
          title={callFilter === 'called' && baseFiltered.length > 0 ? 'No called leads yet' : 'No leads match'}
          detail={
            callFilter === 'called' && baseFiltered.length > 0
              ? 'Leads move here automatically once the AI calls them, or when you tap Mark Called.'
              : 'Adjust search or filters.'
          }
        />
      ) : (
        <div className="space-y-3">
          {pageRows.map((row) => {
            const website = websiteHref(leadWebsite(row))
            const instagram = instagramHref(leadInstagram(row))
            const bad = isBad(row)
            const info = calledInfo.get(row.id)
            const called = info?.called ?? false
            const calledDetail = called
              ? [info?.outcome, calledDateLabel(info?.date ?? '')].filter(Boolean).join(' · ')
              : ''
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-white">
                      {onEditBusiness ? (
                        <EditableName
                          value={displayBusiness('leads', row, contacts, businessOverrides)}
                          emptyLabel="Add business name"
                          allowEmpty
                          label="Edit business name"
                          onSave={(next) => onEditBusiness('leads', row, next)}
                        />
                      ) : (
                        leadName(row)
                      )}
                    </div>
                    <button type="button" onClick={() => setSelected(row)} className="block text-left">
                      <p className="text-sm text-zinc-400">{field(row, 'category', 'Category') || 'Uncategorized'}</p>
                      <span className="text-xs text-zinc-500 underline underline-offset-2">Details</span>
                    </button>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {bad ? (
                      <span className="inline-flex rounded-full border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-200">
                        Bad Lead
                      </span>
                    ) : null}
                    {called ? (
                      <span
                        data-testid="called-badge"
                        className="inline-flex max-w-[11rem] flex-wrap justify-end rounded-full border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-right text-[11px] font-semibold uppercase tracking-wide text-emerald-200"
                        title={info?.agent ? 'Called by ' + info.agent : undefined}
                      >
                        ✓ Called{calledDetail ? <span className="ml-1 normal-case tracking-normal text-emerald-300/90">· {calledDetail}</span> : null}
                      </span>
                    ) : (
                      <span
                        data-testid="not-called-badge"
                        className="inline-flex rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-200"
                      >
                        Not Called
                      </span>
                    )}
                    {field(row, 'Status', 'status') ? <StatusBadge value={field(row, 'Status', 'status')} /> : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
                  <TextButton
                    phone={field(row, 'Phone', 'phone')}
                    businessName={displayBusiness('leads', row, contacts, businessOverrides)}
                  />
                  {website ? (
                    <a
                      href={website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                    >
                      Website
                    </a>
                  ) : null}
                  {instagram ? (
                    <a
                      href={instagram}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                    >
                      Instagram
                    </a>
                  ) : null}
                </div>
                {onMarkBadLead || onRestoreBadLead || onMarkCalled || onUnmarkCalled ? (
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    {called
                      ? onUnmarkCalled && (
                          <button
                            type="button"
                            data-testid="unmark-called-button"
                            onClick={() => onUnmarkCalled(row)}
                            className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                            title="Move back to Not Called"
                          >
                            Unmark Called
                          </button>
                        )
                      : onMarkCalled && (
                          <button
                            type="button"
                            data-testid="mark-called-button"
                            onClick={() => onMarkCalled(row)}
                            className="inline-flex min-h-11 items-center rounded-xl border border-emerald-400/50 bg-emerald-500/10 px-3 text-sm font-semibold text-emerald-200"
                            title="Move this lead to the Called category"
                          >
                            ✓ Mark Called
                          </button>
                        )}
                    {bad ? (
                      onRestoreBadLead ? (
                        <button
                          type="button"
                          onClick={() => onRestoreBadLead(row)}
                          className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-100"
                        >
                          Restore
                        </button>
                      ) : null
                    ) : onMarkBadLead ? (
                      <button
                        type="button"
                        data-testid="bad-lead-button"
                        onClick={() => onMarkBadLead(row)}
                        className="inline-flex min-h-11 items-center rounded-xl border border-rose-400/50 bg-rose-500/10 px-3 text-sm font-semibold text-rose-200"
                        title="Mark as Bad Lead (hidden from active leads; bots skip it)"
                      >
                        ✕ Bad Lead
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => setPage((value) => Math.max(1, value - 1))}
          className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
        >
          Previous
        </button>
        <p className="text-sm text-zinc-400">
          Page {currentPage} of {pageCount}
        </p>
        <button
          type="button"
          disabled={currentPage >= pageCount}
          onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
          className="min-h-11 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-100 disabled:opacity-40"
        >
          Next
        </button>
      </div>

      {selected ? (
        <div className="fixed inset-0 z-40 flex items-end bg-black/70 p-3 md:items-center md:justify-center">
          <div className="max-h-[85svh] w-full max-w-lg overflow-y-auto rounded-3xl border border-zinc-700 bg-zinc-900 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold text-white">
                  {onEditBusiness ? (
                    <EditableName
                      value={displayBusiness('leads', selected, contacts, businessOverrides)}
                      emptyLabel="Add business name"
                      allowEmpty
                      label="Edit business name"
                      onSave={(next) => onEditBusiness('leads', selected, next)}
                    />
                  ) : (
                    leadName(selected)
                  )}
                </div>
                <p className="text-sm text-zinc-400">{field(selected, 'category', 'Category')}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-11 rounded-xl border border-zinc-700 px-3 text-sm font-semibold"
              >
                Close
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div>
                <dt className="text-zinc-500">Called</dt>
                <dd className="text-zinc-100" data-testid="detail-called">
                  {(() => {
                    const info = calledInfo.get(selected.id)
                    if (!info?.called) return 'Not Called'
                    const bits = [info.outcome, calledDateLabel(info.date), info.agent ? 'by ' + info.agent : ''].filter(Boolean)
                    return 'Called' + (bits.length ? ' · ' + bits.join(' · ') : '')
                  })()}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Status / Priority</dt>
                <dd className="text-zinc-100">
                  {field(selected, 'Status', 'status') || '—'} · {field(selected, 'Priority', 'priority') || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Phone</dt>
                <dd className="text-zinc-100">{field(selected, 'Phone', 'phone') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Website</dt>
                <dd className="break-all text-zinc-100">{leadWebsite(selected) || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Instagram</dt>
                <dd className="text-zinc-100">
                  {leadInstagram(selected) || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Relatable hook</dt>
                <dd className="text-zinc-100">{field(selected, 'Relatable_Hook', 'relatable_hook') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Probing hook</dt>
                <dd className="text-zinc-100">{field(selected, 'Probing_Hook', 'probing_hook') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Notes / audit</dt>
                <dd className="whitespace-pre-wrap text-zinc-100">{field(selected, 'Notes', 'notes') || '—'}</dd>
              </div>
            </dl>
            <div className="mt-4">
              <div className="flex flex-wrap gap-2">
                <CallButton phone={field(selected, 'Phone', 'phone')} />
                <TextButton
                  phone={field(selected, 'Phone', 'phone')}
                  businessName={displayBusiness('leads', selected, contacts, businessOverrides)}
                />
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
