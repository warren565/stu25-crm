import { useMemo, useState } from 'react'
import { field, hasValue, matchesQuery } from '../lib/fields'
import { instagramHref, websiteHref } from '../lib/links'
import type { BaserowRow } from '../types'
import { CallButton, Card, EmptyState, SearchField, SelectField, StatusBadge, ToggleChip } from '../components/ui'

type Props = {
  leads: BaserowRow[]
}

const PAGE_SIZE = 50

function leadName(row: BaserowRow): string {
  return field(row, 'Business_Name', 'business_name', 'Name', 'name') || 'Unnamed lead'
}

export function LeadsView({ leads }: Props) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [hasWebsite, setHasWebsite] = useState(false)
  const [hasIg, setHasIg] = useState(false)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<BaserowRow | null>(null)

  const categories = useMemo(() => {
    return [...new Set(leads.map((row) => field(row, 'category', 'Category')).filter(Boolean))].sort()
  }, [leads])

  const filtered = useMemo(() => {
    return leads.filter((row) => {
      if (category !== 'all' && field(row, 'category', 'Category') !== category) return false
      if (hasWebsite && !hasValue(row, 'Website', 'website')) return false
      if (hasIg && !hasValue(row, 'IG_Handle', 'Instagram', 'ig_handle', 'instagram')) return false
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

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">Las Vegas Leads</h2>
        <p className="text-sm text-zinc-400">{filtered.length} matching · {leads.length} total</p>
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
      </div>

      {pageRows.length === 0 ? (
        <EmptyState title="No leads match" detail="Adjust search or filters." />
      ) : (
        <div className="space-y-3">
          {pageRows.map((row) => {
            const website = websiteHref(field(row, 'Website', 'website'))
            const instagram = instagramHref(field(row, 'IG_Handle', 'Instagram', 'instagram'))
            return (
              <Card key={row.id}>
                <button type="button" onClick={() => setSelected(row)} className="w-full text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-base font-semibold text-white">{leadName(row)}</p>
                      <p className="text-sm text-zinc-400">{field(row, 'category', 'Category') || 'Uncategorized'}</p>
                    </div>
                    <StatusBadge value={field(row, 'Status', 'status')} />
                  </div>
                </button>
                <div className="mt-3 flex flex-wrap gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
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
                <p className="text-lg font-semibold text-white">{leadName(selected)}</p>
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
                <dd className="break-all text-zinc-100">{field(selected, 'Website', 'website') || '—'}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Instagram</dt>
                <dd className="text-zinc-100">
                  {field(selected, 'IG_Handle', 'Instagram', 'instagram') || '—'}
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
              <CallButton phone={field(selected, 'Phone', 'phone')} />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
