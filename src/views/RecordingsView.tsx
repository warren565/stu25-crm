import { useMemo, useState } from 'react'
import { formatDuration, formatTimestamp } from '../lib/dates'
import { field, isTestRow, matchesQuery } from '../lib/fields'
import type { BaserowRow } from '../types'
import { CallButton, Card, EmptyState, SearchField, SelectField, StatusBadge, TestBadge } from '../components/ui'

type Props = {
  recordings: BaserowRow[]
}

const AGENTS = ['War', 'Michelle', 'Kelly']

export function RecordingsView({ recordings }: Props) {
  const [query, setQuery] = useState('')
  const [agent, setAgent] = useState('all')
  const [kind, setKind] = useState('all')

  const visible = useMemo(() => {
    return recordings.filter((row) => {
      const rowAgent = field(row, 'Agent', 'agent')
      if (agent !== 'all' && rowAgent.toLowerCase() !== agent.toLowerCase()) return false
      if (kind === 'test' && !isTestRow(row)) return false
      if (kind === 'real' && isTestRow(row)) return false
      return matchesQuery(
        [
          field(row, 'Business_Name', 'business_name'),
          field(row, 'Phone', 'phone'),
          field(row, 'Summary', 'summary'),
          field(row, 'Agent', 'agent'),
          field(row, 'Call_SID', 'call_sid'),
        ],
        query,
      )
    })
  }, [agent, kind, query, recordings])

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold text-white">Call Recordings</h2>
      <SearchField value={query} onChange={setQuery} placeholder="Search business, phone, agent, summary" />
      <div className="flex flex-col gap-3 sm:flex-row">
        <SelectField label="Agent" value={agent} onChange={setAgent}>
          <option value="all">All agents</option>
          {AGENTS.map((item) => (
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
        <EmptyState title="No recordings match" detail="Adjust search or filters." />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const url = field(row, 'Recording_URL', 'recording_url')
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-white">
                      {field(row, 'Business_Name', 'business_name') || 'Unknown business'}
                    </p>
                    <p className="text-sm text-zinc-400">
                      {field(row, 'Agent', 'agent') || 'Unassigned'} · {field(row, 'Direction', 'direction') || 'call'} ·{' '}
                      {formatDuration(field(row, 'Duration', 'duration'))}
                    </p>
                    <p className="text-xs text-zinc-500">{formatTimestamp(field(row, 'Timestamp', 'timestamp'))}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge value={field(row, 'Status', 'status')} />
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-zinc-200">{field(row, 'Summary', 'summary') || 'No summary'}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <CallButton phone={field(row, 'Phone', 'phone')} />
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
                    >
                      Open recording
                    </a>
                  ) : (
                    <span className="inline-flex min-h-11 items-center text-sm text-zinc-500">No recording URL</span>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
