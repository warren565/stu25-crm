import { useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import type { BaserowRow } from '../types'
import { Card, EmptyState, SearchField, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  documents: BaserowRow[]
  hideTest?: boolean
}

function formatAmount(raw: string): string {
  if (!raw) return '—'
  const amount = Number(raw.replace(/[$,]/g, ''))
  if (!Number.isFinite(amount)) return raw
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}

export function SignWellView({ documents, hideTest = false }: Props) {
  const [query, setQuery] = useState('')

  const visible = useMemo(() => {
    return documents.filter((row) =>
      !(hideTest && isTestRow(row)) &&
      matchesQuery(
        [
          field(row, 'Title', 'title'),
          field(row, 'Recipient_Name', 'recipient_name'),
          field(row, 'Recipient_Email', 'recipient_email'),
          field(row, 'Status', 'status'),
          field(row, 'Document_ID', 'document_id'),
        ],
        query,
      ),
    )
  }, [documents, hideTest, query])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          SignWell Documents{' '}
          <span className="text-base font-medium text-zinc-400">({realRows(documents).length} real)</span>
        </h2>
        <TestExcludedNote count={countTestRows(documents)} hidden={hideTest} />
      </div>
      <SearchField value={query} onChange={setQuery} placeholder="Search title, recipient, or status" />

      {visible.length === 0 ? (
        <EmptyState title="No documents match" detail="Adjust search to see SignWell rows." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const url = field(row, 'SignWell_URL', 'signwell_url')
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-white">{field(row, 'Title', 'title') || 'Untitled document'}</p>
                    <p className="text-sm text-zinc-300">
                      {field(row, 'Recipient_Name', 'recipient_name') || 'Unknown recipient'}
                    </p>
                    <p className="text-xs text-zinc-500">{field(row, 'Recipient_Email', 'recipient_email')}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge value={field(row, 'Status', 'status')} />
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-zinc-300">
                  <p>Amount: {formatAmount(field(row, 'Amount', 'amount'))}</p>
                  <p>Sent: {formatTimestamp(field(row, 'Sent_At', 'sent_at'))}</p>
                  <p className="col-span-2">Completed: {formatTimestamp(field(row, 'Completed_At', 'completed_at'))}</p>
                </div>
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                  >
                    Open SignWell
                  </a>
                ) : (
                  <p className="mt-3 text-sm text-zinc-500">No SignWell URL</p>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
