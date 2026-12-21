import { useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import type { BaserowRow } from '../types'
import { contactNameFor, rowPhone, type ContactMap } from '../lib/contacts'
import { BusinessNameLine, displayBusiness, type BusinessEditHandler, type BusinessOverrides } from '../components/BusinessName'
import { CallButton, TextButton, Card, EmptyState, SearchField, SelectField, StatusBadge, TestBadge, TestExcludedNote, UrgencyBadge } from '../components/ui'

type Props = {
  callbacks: BaserowRow[]
  hideTest?: boolean
  contacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
}

export function CallbacksView({ callbacks, hideTest = false, contacts = {}, businessOverrides = {}, onEditBusiness }: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('all')

  const visible = useMemo(() => {
    return callbacks.filter((row) => {
      if (hideTest && isTestRow(row)) return false
      if (kind === 'test' && !isTestRow(row)) return false
      if (kind === 'real' && isTestRow(row)) return false
      return matchesQuery(
        [
          contactNameFor(contacts, rowPhone(row)),
          field(row, 'Caller_Name', 'caller_name'),
          field(row, 'Phone', 'phone'),
          field(row, 'Message', 'message'),
          field(row, 'Urgency', 'urgency'),
          field(row, 'Status', 'status'),
        ],
        query,
      )
    })
  }, [callbacks, contacts, hideTest, kind, query])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Callbacks <span className="text-base font-medium text-zinc-400">({realRows(callbacks).length} real)</span>
        </h2>
        <TestExcludedNote count={countTestRows(callbacks)} hidden={hideTest} />
      </div>
      <SearchField value={query} onChange={setQuery} placeholder="Search caller, phone, or message" />
      <SelectField label="Test / Real" value={kind} onChange={setKind}>
        <option value="all">All rows</option>
        <option value="real">Real</option>
        <option value="test">Test</option>
      </SelectField>

      {visible.length === 0 ? (
        <EmptyState title="No callbacks match" detail="Adjust search or filters." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const urgency = field(row, 'Urgency', 'urgency')
            const hot = ['high', 'urgent'].includes(urgency.toLowerCase())
            return (
              <Card key={row.id}>
                <div className={`rounded-xl ${hot ? 'bg-amber-400/5' : ''}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-base font-semibold text-white">
                        {contactNameFor(contacts, rowPhone(row)) || field(row, 'Caller_Name', 'caller_name') || 'Unknown caller'}
                      </p>
                      <BusinessNameLine
                        table="callbacks"
                        row={row}
                        contacts={contacts}
                        overrides={businessOverrides}
                        onEdit={onEditBusiness}
                      />
                      <p className="text-xs text-zinc-400">{formatTimestamp(field(row, 'Created_At', 'created_at'))}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <UrgencyBadge value={urgency} />
                      <StatusBadge value={field(row, 'Status', 'status')} />
                      {isTestRow(row) ? <TestBadge /> : null}
                    </div>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-zinc-200">{field(row, 'Message', 'message') || 'No message'}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <CallButton phone={field(row, 'Phone', 'phone')} />
                    <TextButton
                      phone={field(row, 'Phone', 'phone')}
                      contactName={contactNameFor(contacts, rowPhone(row)) || field(row, 'Caller_Name', 'caller_name')}
                      businessName={displayBusiness('callbacks', row, contacts, businessOverrides)}
                    />
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
