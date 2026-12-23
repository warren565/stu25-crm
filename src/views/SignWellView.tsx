import { useEffect, useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery } from '../lib/fields'
import { countPendingSignature, signWellBucket, signWellStatus, type SignWellBucket } from '../lib/signwell'
import type { BaserowRow } from '../types'
import { Card, SearchField, TestBadge, TestExcludedNote } from '../components/ui'
import { EMPTY_IGNORED, type IgnoredState } from '../lib/ignored'
import { isIgnoredSignWell, isStalePendingSignWell, signWellPendingHours } from '../lib/ignoredSignwell'
import { SignWellCreateModal } from './SignWellCreateModal'
import {
  mergeCreatedSignWell,
  readCreatedSignWellDetails,
  readCreatedSignWellRows,
  downloadUploadedPdf,
  printContract,
  SIGNWELL_APP_URL,
} from '../lib/signwellCreate'

type Props = {
  documents: BaserowRow[]
  hideTest?: boolean
  ignoredState?: IgnoredState
  onIgnore?: (row: BaserowRow) => void
  onRestore?: (row: BaserowRow) => void
  notice?: string
}

type FilterId = 'pending' | 'signed' | 'all'

function formatAmount(raw: string): string {
  if (!raw) return '—'
  const amount = Number(raw.replace(/[$,]/g, ''))
  if (!Number.isFinite(amount)) return raw
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}

const PILL: Record<SignWellBucket, { label: string; className: string }> = {
  pending: {
    label: 'Pending Signature',
    className: 'border-amber-400/60 bg-amber-400/20 text-amber-200',
  },
  signed: {
    label: 'Signed',
    className: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  },
  declined: {
    label: 'Declined',
    className: 'border-rose-500/50 bg-rose-500/15 text-rose-300',
  },
  canceled: {
    label: 'Canceled',
    className: 'border-zinc-500/50 bg-zinc-700/40 text-zinc-300',
  },
}

function SignWellPill({ bucket, raw }: { bucket: SignWellBucket; raw: string }) {
  const pill = PILL[bucket]
  const label = bucket === 'canceled' && /expired/i.test(raw) ? 'Expired' : pill.label
  return (
    <span
      title={raw || 'No status'}
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${pill.className}`}
    >
      {label}
    </span>
  )
}

function SummaryCard({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string
  value: number
  tone: 'amber' | 'green' | 'neutral'
  active: boolean
  onClick: () => void
}) {
  const tones = {
    amber: 'border-amber-400/50 bg-amber-400/10 text-amber-200',
    green: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    neutral: 'border-zinc-700 bg-zinc-900 text-zinc-100',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-16 rounded-2xl border px-3 py-2 text-left ${tones[tone]} ${
        active ? 'ring-2 ring-white/40' : ''
      }`}
    >
      <p className="text-2xl font-bold leading-tight">{value}</p>
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-90">{label}</p>
    </button>
  )
}

function pendingAgeLabel(hours: number | null): string {
  if (hours == null) return ''
  const days = Math.floor(hours / 24)
  return days >= 1 ? days + 'd' : Math.floor(hours) + 'h'
}

export function SignWellView({
  documents,
  hideTest = false,
  ignoredState = EMPTY_IGNORED,
  onIgnore,
  onRestore,
  notice = '',
}: Props) {
  const [query, setQuery] = useState('')
  const [showIgnored, setShowIgnored] = useState(false)
  // Pending / Unsigned is the default so unsigned agreements show first.
  const [filter, setFilter] = useState<FilterId>('pending')
  // "+ Create SignWell": rows created from this page (mirrored in localStorage so they
  // survive the app's periodic Baserow reload and tab switches).
  const [createdRows, setCreatedRows] = useState<BaserowRow[]>(readCreatedSignWellRows)
  const [createOpen, setCreateOpen] = useState(false)
  const [createNotice, setCreateNotice] = useState('')
  const [highlightId, setHighlightId] = useState<number | null>(null)

  useEffect(() => {
    function sync() {
      setCreatedRows(readCreatedSignWellRows())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const allDocuments = useMemo(() => mergeCreatedSignWell(documents, createdRows), [documents, createdRows])

  const inScope = useMemo(
    () => allDocuments.filter((row) => !(hideTest && isTestRow(row))),
    [allDocuments, hideTest],
  )
  // Ignored agreements are out of every list and count except "Show ignored".
  const scoped = useMemo(
    () => inScope.filter((row) => !isIgnoredSignWell(row, ignoredState)),
    [inScope, ignoredState],
  )
  const ignoredRows = useMemo(
    () => inScope.filter((row) => isIgnoredSignWell(row, ignoredState)),
    [inScope, ignoredState],
  )
  const ignoredCount = ignoredRows.length

  const counts = useMemo(() => {
    let signed = 0
    let closed = 0
    for (const row of scoped) {
      const bucket = signWellBucket(row)
      if (bucket === 'signed') signed += 1
      else if (bucket !== 'pending') closed += 1
    }
    return { pending: countPendingSignature(scoped), signed, closed, all: scoped.length }
  }, [scoped])

  const visible = useMemo(() => {
    const pool = showIgnored ? [...scoped, ...ignoredRows] : scoped
    return pool.filter((row) => {
      if (showIgnored && isIgnoredSignWell(row, ignoredState)) {
        return matchesQuery(
          [
            field(row, 'Title', 'title'),
            field(row, 'Recipient_Name', 'recipient_name'),
            field(row, 'Recipient_Email', 'recipient_email'),
            field(row, 'Document_ID', 'document_id'),
          ],
          query,
        )
      }
      const bucket = signWellBucket(row)
      if (filter === 'pending' && bucket !== 'pending') return false
      if (filter === 'signed' && bucket !== 'signed') return false
      return matchesQuery(
        [
          field(row, 'Title', 'title'),
          field(row, 'Recipient_Name', 'recipient_name'),
          field(row, 'Recipient_Email', 'recipient_email'),
          signWellStatus(row),
          field(row, 'Document_ID', 'document_id'),
        ],
        query,
      )
    })
  }, [scoped, ignoredRows, showIgnored, ignoredState, filter, query])

  const filters: { id: FilterId; label: string; count: number }[] = [
    { id: 'pending', label: 'Pending / Unsigned', count: counts.pending },
    { id: 'signed', label: 'Signed', count: counts.signed },
    { id: 'all', label: 'All', count: counts.all },
  ]

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          SignWell Agreements{' '}
          <span className="text-base font-medium text-zinc-400">
            ({counts.pending} pending · {counts.signed} signed)
          </span>
        </h2>
        <TestExcludedNote count={countTestRows(allDocuments)} hidden={hideTest} />
        {ignoredCount > 0 ? (
          <span className="block text-[11px] font-medium text-zinc-500">{ignoredCount} ignored</span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          data-testid="signwell-create-button"
          className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-emerald-500 px-5 text-base font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 active:bg-emerald-400 sm:w-auto"
        >
          + Create SignWell
        </button>
      </div>
      {createNotice ? (
        <div
          data-testid="signwell-create-notice"
          className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
        >
          {createNotice}
        </div>
      ) : null}
      {notice ? (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{notice}</div>
      ) : null}

      <div className="grid grid-cols-3 gap-2">
        <SummaryCard
          label="Pending Signature"
          value={counts.pending}
          tone="amber"
          active={filter === 'pending'}
          onClick={() => setFilter('pending')}
        />
        <SummaryCard
          label="Signed"
          value={counts.signed}
          tone="green"
          active={filter === 'signed'}
          onClick={() => setFilter('signed')}
        />
        <SummaryCard
          label="Total"
          value={counts.all}
          tone="neutral"
          active={filter === 'all'}
          onClick={() => setFilter('all')}
        />
      </div>
      {counts.closed > 0 ? (
        <p className="-mt-2 text-xs text-zinc-500">
          {counts.closed} declined / canceled document{counts.closed === 1 ? '' : 's'} shown under All.
        </p>
      ) : null}

      <div role="tablist" aria-label="SignWell status filter" className="grid grid-cols-3 gap-1 rounded-2xl bg-zinc-900 p-1">
        {filters.map((item) => {
          const active = filter === item.id
          const activeTone =
            item.id === 'pending'
              ? 'bg-amber-400 text-zinc-950'
              : item.id === 'signed'
                ? 'bg-emerald-500 text-zinc-950'
                : 'bg-white text-zinc-950'
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(item.id)}
              className={`min-h-11 rounded-xl px-2 text-xs font-semibold sm:text-sm ${
                active ? activeTone : 'text-zinc-300'
              }`}
            >
              {item.label} ({item.count})
            </button>
          )
        })}
      </div>

      <SearchField value={query} onChange={setQuery} placeholder="Search client, agreement, email, or status" />

      {ignoredCount > 0 ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={showIgnored}
            onClick={() => setShowIgnored((value) => !value)}
            className={'min-h-11 rounded-xl border px-3 text-sm font-semibold ' + (
              showIgnored
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-zinc-700 text-zinc-200'
            )}
          >
            {showIgnored ? 'Hide ignored' : 'Show ignored'} ({ignoredCount})
          </button>
        </div>
      ) : null}
      {showIgnored && ignoredCount > 0 ? (
        <p className="text-[11px] text-zinc-500">Ignored items auto-delete after 14 days.</p>
      ) : null}

      {visible.length === 0 ? (
        filter === 'pending' && !query.trim() ? (
          <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-10 text-center">
            <p className="text-base font-semibold text-zinc-100">No pending agreements right now</p>
            <p className="mt-1 text-sm text-zinc-400">Every agreement on file has been signed or closed.</p>
            <button
              type="button"
              onClick={() => setFilter('signed')}
              className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
            >
              View signed ({counts.signed})
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-10 text-center">
            <p className="text-base font-semibold text-zinc-100">
              {query.trim() ? 'No documents match' : filter === 'signed' ? 'No signed agreements yet' : 'No SignWell documents'}
            </p>
            <p className="mt-1 text-sm text-zinc-400">
              {query.trim() ? 'Adjust search to see SignWell rows.' : 'Switch filters to see other documents.'}
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const url = field(row, 'SignWell_URL', 'signwell_url')
            const raw = signWellStatus(row)
            const bucket = signWellBucket(row)
            const createdHere = createdRows.some((item) => item.id === row.id)
            const createdDetails = createdHere ? readCreatedSignWellDetails()[String(row.id)] : undefined
            const isDraft = createdHere && /^draft/i.test(raw)
            const sent = field(row, 'Sent_At', 'sent_at')
            const completed = field(row, 'Completed_At', 'completed_at')
            const amount = field(row, 'Amount', 'amount')
            const email = field(row, 'Recipient_Email', 'recipient_email')
            const ignored = isIgnoredSignWell(row, ignoredState)
            const stale = !ignored && isStalePendingSignWell(row)
            const ageHours = stale ? signWellPendingHours(row) : null
            return (
              <Card
                key={row.id}
                className={(highlightId === row.id ? 'ring-2 ring-emerald-400 ' : '') + (
                  bucket === 'pending'
                    ? 'border-l-4 border-l-amber-400'
                    : bucket === 'signed'
                      ? 'border-l-4 border-l-emerald-500'
                      : ''
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-white">
                      {field(row, 'Recipient_Name', 'recipient_name') || 'Unknown recipient'}
                    </p>
                    <p className="text-sm text-zinc-300">{field(row, 'Title', 'title') || 'Untitled document'}</p>
                    {email ? (
                      <a href={`mailto:${email}`} className="text-xs text-sky-300 underline-offset-2 hover:underline">
                        {email}
                      </a>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {ignored ? (
                      <span className="inline-flex rounded-full border border-zinc-500/50 bg-zinc-700/40 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-zinc-300">
                        Ignored
                      </span>
                    ) : isDraft ? (
                      <span
                        title="Draft saved from the CRM. Not sent through SignWell yet."
                        className="inline-flex rounded-full border border-sky-400/50 bg-sky-400/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-200"
                      >
                        Draft · Not Sent
                      </span>
                    ) : (
                      <SignWellPill bucket={bucket} raw={raw} />
                    )}
                    {createdHere ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Created in CRM</span>
                    ) : null}
                    {stale ? (
                      <span
                        title={'Pending for ' + pendingAgeLabel(ageHours) + ' (more than 72 hours)'}
                        className="inline-flex rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200/90"
                      >
                        Pending &gt;72h · {pendingAgeLabel(ageHours)}
                      </span>
                    ) : null}
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-1 text-sm text-zinc-300 sm:grid-cols-2">
                  <p>{isDraft ? 'Created: ' + formatTimestamp(createdDetails?.createdAt ?? '') : 'Sent: ' + formatTimestamp(sent)}</p>
                  {bucket === 'signed' || completed ? <p>Signed: {formatTimestamp(completed)}</p> : null}
                  {amount ? <p>Amount: {formatAmount(amount)}</p> : null}
                </div>
                {raw && raw.toLowerCase() !== bucket ? (
                  <p className="mt-1 text-xs text-zinc-500">SignWell status: {raw}</p>
                ) : null}
                {url || ignored || stale || createdHere ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                      >
                        Open in SignWell
                      </a>
                    ) : createdHere ? (
                      <a
                        href={SIGNWELL_APP_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                      >
                        Open in SignWell
                      </a>
                    ) : null}
                    {createdDetails ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (createdDetails.pdfBase64) downloadUploadedPdf(createdDetails.pdfName, createdDetails.pdfBase64)
                          else printContract(createdDetails, new Date(createdDetails.createdAt))
                        }}
                        className="inline-flex min-h-11 items-center rounded-xl border border-zinc-600 bg-zinc-800 px-3 text-sm font-semibold text-zinc-200"
                      >
                        Download Contract PDF / Print
                      </button>
                    ) : null}
                    {ignored && onRestore ? (
                      <button
                        type="button"
                        onClick={() => onRestore(row)}
                        aria-label="Restore agreement to the pending list"
                        className="ml-auto inline-flex min-h-11 min-w-[5.5rem] items-center justify-center rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200 active:bg-emerald-500/30"
                      >
                        Restore
                      </button>
                    ) : stale && onIgnore ? (
                      <button
                        type="button"
                        onClick={() => onIgnore(row)}
                        aria-label="Ignore agreement and remove it from Pending / Unsigned"
                        className="ml-auto inline-flex min-h-11 min-w-[5.5rem] items-center justify-center rounded-xl border border-zinc-600 bg-zinc-800 px-4 text-sm font-semibold text-zinc-200 active:bg-zinc-700"
                      >
                        Ignore
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}
      {createOpen ? (
        <SignWellCreateModal
          onClose={() => setCreateOpen(false)}
          onCreated={(row, message) => {
            setCreatedRows(readCreatedSignWellRows())
            setCreateNotice(message)
            setHighlightId(row.id)
            setQuery('')
            setShowIgnored(false)
            // Drafts and newly sent docs are pending signature.
            setFilter('pending')
          }}
        />
      ) : null}
    </section>
  )
}
