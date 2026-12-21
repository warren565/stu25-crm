import { useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery } from '../lib/fields'
import { countPendingSignature, signWellBucket, signWellStatus, type SignWellBucket } from '../lib/signwell'
import type { BaserowRow } from '../types'
import { Card, SearchField, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  documents: BaserowRow[]
  hideTest?: boolean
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

export function SignWellView({ documents, hideTest = false }: Props) {
  const [query, setQuery] = useState('')
  // Pending / Unsigned is the default so unsigned agreements show first.
  const [filter, setFilter] = useState<FilterId>('pending')

  const scoped = useMemo(
    () => documents.filter((row) => !(hideTest && isTestRow(row))),
    [documents, hideTest],
  )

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
    return scoped.filter((row) => {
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
  }, [scoped, filter, query])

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
        <TestExcludedNote count={countTestRows(documents)} hidden={hideTest} />
      </div>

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
            const sent = field(row, 'Sent_At', 'sent_at')
            const completed = field(row, 'Completed_At', 'completed_at')
            const amount = field(row, 'Amount', 'amount')
            const email = field(row, 'Recipient_Email', 'recipient_email')
            return (
              <Card
                key={row.id}
                className={
                  bucket === 'pending'
                    ? 'border-l-4 border-l-amber-400'
                    : bucket === 'signed'
                      ? 'border-l-4 border-l-emerald-500'
                      : ''
                }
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
                    <SignWellPill bucket={bucket} raw={raw} />
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-1 text-sm text-zinc-300 sm:grid-cols-2">
                  <p>Sent: {formatTimestamp(sent)}</p>
                  {bucket === 'signed' || completed ? <p>Signed: {formatTimestamp(completed)}</p> : null}
                  {amount ? <p>Amount: {formatAmount(amount)}</p> : null}
                </div>
                {raw && raw.toLowerCase() !== bucket ? (
                  <p className="mt-1 text-xs text-zinc-500">SignWell status: {raw}</p>
                ) : null}
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                  >
                    Open in SignWell
                  </a>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
