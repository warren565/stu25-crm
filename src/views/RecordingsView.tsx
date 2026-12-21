import { useMemo, useState } from 'react'
import { formatDuration, formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import type { BaserowRow } from '../types'
import { CallButton, Card, EmptyState, SearchField, SelectField, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'

type Props = {
  recordings: BaserowRow[]
  hideTest?: boolean
}

const AGENTS = ['War', 'Michelle', 'Kelly']

type RecordingSource =
  | { kind: 'audio'; src: string; open: string }
  | { kind: 'drive'; src: string; open: string }
  | { kind: 'link'; open: string }
  | { kind: 'local' }
  | { kind: 'none' }

function driveFileId(url: string): string | null {
  const byPath = url.match(/drive\.google\.com\/(?:file\/d|document\/d)\/([\w-]+)/i)
  if (byPath) return byPath[1]
  const byQuery = url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([\w-]+)/i)
  return byQuery ? byQuery[1] : null
}

/** Work out how a recording can be played: HTTPS audio, Google Drive, other link, or local-only box path. */
export function recordingSource(row: BaserowRow): RecordingSource {
  const candidates = [
    field(row, 'Recording_URL', 'recording_url', 'Audio_URL', 'Drive_URL', 'Public_URL', 'URL'),
    field(row, 'Local_Path', 'local_path'),
  ].filter(Boolean)
  for (const raw of candidates) {
    const value = raw.trim()
    if (/^https:\/\//i.test(value)) {
      const driveId = driveFileId(value)
      if (driveId) {
        return {
          kind: 'drive',
          src: 'https://drive.google.com/file/d/' + driveId + '/preview',
          open: 'https://drive.google.com/file/d/' + driveId + '/view',
        }
      }
      return { kind: 'audio', src: value, open: value }
    }
    if (/^http:\/\//i.test(value)) {
      // Upgrade insecure links so they are not blocked as mixed content.
      const upgraded = 'https://' + value.slice(7)
      return { kind: 'audio', src: upgraded, open: upgraded }
    }
  }
  if (candidates.length > 0) return { kind: 'local' }
  return { kind: 'none' }
}

function RecordingRowActions({ row, source }: { row: BaserowRow; source: RecordingSource }) {
  const [open, setOpen] = useState(false)
  const playable = source.kind === 'audio' || source.kind === 'drive'
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CallButton phone={field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone')} />
        {playable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={'recording-player-' + row.id}
            onClick={() => setOpen((value) => !value)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
          >
            <span aria-hidden="true">{open ? '\u25a0' : '\u25b6'}</span>
            {open ? 'Hide Player' : 'Play Recording'}
          </button>
        ) : null}
        {source.kind === 'drive' ? (
          <a
            href={source.open}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
          >
            Open in Drive
          </a>
        ) : source.kind === 'audio' || source.kind === 'link' ? (
          <a
            href={source.open}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
          >
            Open recording
          </a>
        ) : source.kind === 'local' ? (
          <span className="inline-flex min-h-11 items-center text-sm text-zinc-500">
            Stored on the Stu 25 computer only (no web link yet)
          </span>
        ) : (
          <span className="inline-flex min-h-11 items-center text-sm text-zinc-500">No recording URL</span>
        )}
      </div>
      {open && source.kind === 'audio' ? (
        <audio
          id={'recording-player-' + row.id}
          controls
          autoPlay
          playsInline
          preload="auto"
          src={source.src}
          className="mt-3 w-full"
          // iOS Safari: make sure inline playback is allowed.
          {...({ 'webkit-playsinline': 'true' } as Record<string, string>)}
        >
          Your browser cannot play this audio.{' '}
          <a href={source.open} target="_blank" rel="noreferrer">
            Open recording
          </a>
        </audio>
      ) : null}
      {open && source.kind === 'drive' ? (
        <iframe
          id={'recording-player-' + row.id}
          title="Call recording"
          src={source.src}
          allow="autoplay; encrypted-media"
          className="mt-3 h-24 w-full rounded-xl border border-zinc-800 bg-zinc-900 sm:h-28"
        />
      ) : null}
    </>
  )
}

export function RecordingsView({ recordings, hideTest = false }: Props) {
  const [query, setQuery] = useState('')
  const [agent, setAgent] = useState('all')
  const [kind, setKind] = useState('all')

  const visible = useMemo(() => {
    return recordings.filter((row) => {
      if (hideTest && isTestRow(row)) return false
      const rowAgent = field(row, 'Agent', 'agent')
      if (agent !== 'all' && rowAgent.toLowerCase() !== agent.toLowerCase()) return false
      if (kind === 'test' && !isTestRow(row)) return false
      if (kind === 'real' && isTestRow(row)) return false
      return matchesQuery(
        [
          field(row, 'Business_Name', 'business_name'),
          field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone'),
          field(row, 'Summary', 'summary', 'Notes', 'notes'),
          field(row, 'Agent', 'agent'),
          field(row, 'Call_SID', 'call_sid'),
        ],
        query,
      )
    })
  }, [agent, hideTest, kind, query, recordings])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-white">
          Call Recordings{' '}
          <span className="text-base font-medium text-zinc-400">({realRows(recordings).length} real)</span>
        </h2>
        <TestExcludedNote count={countTestRows(recordings)} hidden={hideTest} />
      </div>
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
            const source = recordingSource(row)
            return (
              <Card key={row.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-white">
                      {field(row, 'Business_Name', 'business_name') || 'Unknown business'}
                    </p>
                    <p className="text-sm text-zinc-400">
                      {field(row, 'Agent', 'agent') || 'Unassigned'} · {field(row, 'Direction', 'direction') || 'call'} ·{' '}
                      {formatDuration(field(row, 'Duration', 'duration', 'Duration_Sec', 'duration_sec'))}
                    </p>
                    <p className="text-xs text-zinc-500">{formatTimestamp(field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at'))}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge value={field(row, 'Status', 'status')} />
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-zinc-200">{field(row, 'Summary', 'summary', 'Notes', 'notes') || 'No summary'}</p>
                <RecordingRowActions row={row} source={source} />
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}
