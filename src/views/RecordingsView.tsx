import { useEffect, useMemo, useState } from 'react'
import { formatDuration, formatTimestamp } from '../lib/dates'
import { countTestRows, field, isTestRow, matchesQuery, realRows } from '../lib/fields'
import type { BaserowRow } from '../types'
import { EditableName } from '../components/EditableName'
import { BusinessNameLine, type BusinessEditHandler, type BusinessOverrides } from '../components/BusinessName'
import { contactNameCleared, contactNameFor, isInboundCall, rowPhone, type ContactMap } from '../lib/contacts'
import { HEARD_CALLS_EVENT, readHeardCalls, setCallHeard, writeHeardCalls } from '../lib/heardCalls'
import { BadLeadButton } from '../components/BadLeadButton'
import { CallButton, TextButton, Card, EmptyState, SearchField, SelectField, StatusBadge, TestBadge, TestExcludedNote } from '../components/ui'
import { AutoRepliesPanel } from '../components/AutoRepliesPanel'
import { buildAutoReplyThreads, type AutoReplyThread } from '../lib/autoReplies'
import type { TextItem } from '../lib/texts'

type Props = {
  recordings: BaserowRow[]
  hideTest?: boolean
  contacts?: ContactMap
  onRename?: (row: BaserowRow, name: string) => void
  /** Heard call ids (localStorage stu25_heard_calls_v1). Managed by App when provided. */
  heardIds?: number[]
  onHeardChange?: (ids: number[]) => void
  businessOverrides?: BusinessOverrides
  onEditBusiness?: BusinessEditHandler
  /** Bad Lead: is the lead behind this call marked Bad Lead? */
  isBadLeadCall?: (row: BaserowRow) => boolean
  onMarkBadLeadCall?: (row: BaserowRow) => void
  onRestoreBadLeadCall?: (row: BaserowRow) => void
  /** Baserow Text Messages (1399328) rows for the Calls -> Auto Replies section. */
  textMessages?: TextItem[]
  /** Live Baserow PATCH handler for Stop / Resume Auto-Replies. */
  onSetAutoReplyPaused?: (row: TextItem, paused: boolean) => Promise<void>
  /** WAR-119: queue a manual text reply from Calls -> Auto Replies. */
  onSendManualReply?: (thread: AutoReplyThread, body: string) => Promise<boolean>
  onRefresh?: () => void
  demo?: boolean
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

/** Keys in Notes that are purely technical metadata and must never be shown. */
const TECHNICAL_KEYS = new Set([
  'room',
  'twilio_recording',
  'twilio_call_sid',
  'recording_sid',
  'call_sid',
  'source',
  'sip',
  'sip_call_id',
  'local_path',
  'path',
  'session',
  'job',
  'agent',
  'direction',
])

const TECHNICAL_TOKEN_RE =
  /(\bRE[0-9a-f]{6,}\b|\bCA[0-9a-f]{6,}\b|\bREtest\b|\bCAdirect\b|\bCAhit\b|twilio recording|\/workspace\/\S*|\/home\/\S*|\bsip_\S+|\broom=\S+)/i

const OUTCOME_LABELS: Record<string, string> = {
  completed: 'Completed',
  completed_callee_left: 'Completed',
  completed_caller_left: 'Completed',
  completed_self_hangup: 'Completed',
  voicemail: 'Voicemail',
  no_answer: 'No Answer',
  noanswer: 'No Answer',
  busy: 'Busy',
  failed: 'Failed',
  booked: 'Booked',
  callback: 'Callback',
  cancelled: 'Cancelled',
  canceled: 'Cancelled',
}

export type ParsedCallNotes = {
  outcome: string
  caller: string
  summary: string
}

function humanizeOutcome(value: string): string {
  const key = value.trim().toLowerCase().split(':')[0].replace(/[\s-]+/g, '_')
  if (!key) return ''
  if (OUTCOME_LABELS[key]) return OUTCOME_LABELS[key]
  if (key.startsWith('completed')) return 'Completed'
  const words = key.replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function looksTechnical(text: string): boolean {
  return TECHNICAL_TOKEN_RE.test(text) || /^[a-z_]+=/i.test(text.trim())
}

/** Split Notes into a readable outcome, caller name, and any human-written summary. */
export function parseCallNotes(raw: string): ParsedCallNotes {
  let outcome = ''
  let caller = ''
  const human: string[] = []
  const parts = raw
    .split(/\s*[;|\n]\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
  for (const part of parts) {
    const kv = part.match(/^([A-Za-z_][A-Za-z0-9_ ]*)\s*=\s*(.*)$/)
    if (kv) {
      const key = kv[1].trim().toLowerCase().replace(/\s+/g, '_')
      const value = kv[2].trim()
      if (key === 'outcome') {
        if (!outcome) outcome = humanizeOutcome(value)
        continue
      }
      if (key === 'caller' || key === 'caller_name') {
        if (!caller && value && !looksTechnical(value)) caller = value
        continue
      }
      if (TECHNICAL_KEYS.has(key) || key.startsWith('twilio') || key.startsWith('sip')) continue
      // Unknown key=value pairs are metadata too; skip them.
      continue
    }
    if (looksTechnical(part)) continue
    human.push(part)
  }
  return { outcome, caller, summary: human.join(' · ') }
}

export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (ten.length === 10) return '(' + ten.slice(0, 3) + ') ' + ten.slice(3, 6) + '-' + ten.slice(6)
  return phone.trim()
}

export function callTitle(row: BaserowRow, notes: ParsedCallNotes, contacts: ContactMap = {}): string {
  const saved = contactNameFor(contacts, rowPhone(row))
  if (saved) return saved
  if (contactNameCleared(contacts, rowPhone(row))) {
    // Caller name was explicitly cleared: skip the names stored on the row.
    const clearedPhone = formatPhoneDisplay(field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone'))
    const clearedDirection = field(row, 'Direction', 'direction').toLowerCase()
    if (clearedDirection.includes('outbound')) return clearedPhone ? 'Outbound Call \u2014 ' + clearedPhone : 'Outbound Call'
    return clearedPhone ? 'Inbound Call \u2014 ' + clearedPhone : 'Inbound Call'
  }
  const business = field(row, 'Business_Name', 'business_name')
  if (business) return business
  if (notes.caller) return notes.caller
  const phone = formatPhoneDisplay(field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone'))
  const direction = field(row, 'Direction', 'direction').toLowerCase()
  if (direction.includes('inbound')) return phone ? 'Inbound Call \u2014 ' + phone : 'Inbound Call'
  if (direction.includes('outbound')) return phone ? 'Outbound Call \u2014 ' + phone : 'Outbound Call'
  return phone || 'Call'
}

function PlaybackFallback({ source }: { source: RecordingSource }) {
  if (source.kind !== 'audio' && source.kind !== 'drive') return null
  return (
    <p className="mt-2 text-xs text-zinc-500">
      Having trouble playing?{' '}
      <a
        href={source.open}
        target="_blank"
        rel="noreferrer"
        className="text-sky-300/90 underline underline-offset-2"
      >
        {source.kind === 'drive' ? 'Open in Drive' : 'Open recording'}
      </a>
    </p>
  )
}

function isPlayable(row: BaserowRow): boolean {
  const kind = recordingSource(row).kind
  return kind === 'audio' || kind === 'drive'
}

function recordedTime(row: BaserowRow): number | null {
  const raw = field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at')
  if (!raw) return null
  // Baserow stores naive UTC timestamps; treat them as UTC so ordering is consistent.
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw
  const t = new Date(normalized).getTime()
  return Number.isNaN(t) ? null : t
}

type SortMode = 'playable' | 'latest' | 'oldest'

/** Newest first by Recorded_At; ties or missing timestamps fall back to descending id. */
function compareNewestFirst(a: BaserowRow, b: BaserowRow): number {
  const ta = recordedTime(a)
  const tb = recordedTime(b)
  if (ta != null && tb != null && ta !== tb) return tb - ta
  if (ta == null && tb != null) return 1
  if (ta != null && tb == null) return -1
  return b.id - a.id
}

function compareOldestFirst(a: BaserowRow, b: BaserowRow): number {
  const ta = recordedTime(a)
  const tb = recordedTime(b)
  if (ta != null && tb != null && ta !== tb) return ta - tb
  if (ta == null && tb != null) return 1
  if (ta != null && tb == null) return -1
  return a.id - b.id
}

function sortRecordings(rows: BaserowRow[], mode: SortMode): BaserowRow[] {
  const sorted = [...rows]
  if (mode === 'oldest') return sorted.sort(compareOldestFirst)
  if (mode === 'latest') return sorted.sort(compareNewestFirst)
  return sorted.sort((a, b) => {
    const pa = isPlayable(a) ? 0 : 1
    const pb = isPlayable(b) ? 0 : 1
    if (pa !== pb) return pa - pb
    return compareNewestFirst(a, b)
  })
}

export function RecordingRowActions({ row, source }: { row: BaserowRow; source: RecordingSource }) {
  const [open, setOpen] = useState(false)
  // Google Drive previews inside an iframe fail on iPhone Safari (third-party cookies blocked,
  // Google shows "400 malformed request"), so Drive recordings open directly in a new tab.
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CallButton phone={field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone')} />
        <TextButton phone={field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone')} businessName={field(row, 'Business_Name', 'business_name')} />
        {source.kind === 'drive' ? (
          <a
            href={source.open}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
          >
            <span aria-hidden="true">{'\u25b6'}</span>
            Play Recording
          </a>
        ) : null}
        {source.kind === 'audio' ? (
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
        {source.kind === 'local' ? (
          <span className="inline-flex min-h-11 items-center text-sm text-zinc-500">
            Stored on the Stu 25 computer only (no web link yet)
          </span>
        ) : source.kind === 'link' ? (
          <a
            href={source.open}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-sky-300 underline underline-offset-2"
          >
            Open recording
          </a>
        ) : source.kind === 'none' ? (
          <span className="inline-flex min-h-11 items-center text-sm text-zinc-500">No recording URL</span>
        ) : null}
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
      {open && source.kind === 'audio' ? <PlaybackFallback source={source} /> : null}
    </>
  )
}

/** Thumb-friendly Heard checkbox shown bottom-right of each inbound call card. */
function HeardToggle({ heard, onChange, title }: { heard: boolean; onChange: (next: boolean) => void; title: string }) {
  return (
    <label
      className={
        'ml-auto inline-flex min-h-11 min-w-[6.5rem] cursor-pointer select-none items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold active:opacity-80 ' +
        (heard
          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
          : 'border-zinc-600 bg-zinc-800 text-zinc-200')
      }
      title={heard ? 'Uncheck to put this call back in your unheard inbox' : 'Mark this call as heard'}
    >
      <input
        type="checkbox"
        checked={heard}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={(heard ? 'Heard. Mark unheard: ' : 'Mark as heard: ') + title}
        className="h-5 w-5 shrink-0 cursor-pointer accent-emerald-500"
      />
      <span>Heard</span>
    </label>
  )
}

export function RecordingsView({
  recordings: allRecordings,
  hideTest = false,
  contacts = {},
  onRename,
  heardIds,
  onHeardChange,
  businessOverrides = {},
  onEditBusiness,
  isBadLeadCall,
  onMarkBadLeadCall,
  onRestoreBadLeadCall,
  textMessages = [],
  onSetAutoReplyPaused,
  onSendManualReply,
  onRefresh,
  demo = false,
}: Props) {
  const [section, setSection] = useState<'recordings' | 'auto-replies'>('recordings')
  const autoReplyThreads = useMemo(
    () => buildAutoReplyThreads(textMessages, allRecordings, contacts, hideTest),
    [textMessages, allRecordings, contacts, hideTest],
  )
  const activeAutoRepliesCount = useMemo(
    () => autoReplyThreads.filter((t) => t.status === 'active').length,
    [autoReplyThreads],
  )
  // Warren wants the Calls tab to show ONLY inbound calls. Outbound rows stay in Baserow, just hidden here.
  const recordings = useMemo(() => allRecordings.filter(isInboundCall), [allRecordings])
  const [query, setQuery] = useState('')
  const [agent, setAgent] = useState('all')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState<SortMode>('playable')
  const [showHeard, setShowHeard] = useState(false)
  // Fallback local state when App does not manage heard ids.
  const [localHeard, setLocalHeard] = useState<number[]>(readHeardCalls)
  useEffect(() => {
    if (heardIds) return
    function sync() {
      setLocalHeard(readHeardCalls())
    }
    window.addEventListener(HEARD_CALLS_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(HEARD_CALLS_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [heardIds])
  const heard = heardIds ?? localHeard
  const heardSet = useMemo(() => new Set(heard), [heard])
  const isHeard = (row: BaserowRow) => heardSet.has(row.id)
  function markHeard(row: BaserowRow, next: boolean) {
    const updated = setCallHeard(heardIds ?? readHeardCalls(), row.id, next)
    if (onHeardChange) onHeardChange(updated)
    else {
      writeHeardCalls(updated)
      setLocalHeard(updated)
    }
  }

  // Inbox = inbound calls not marked heard. Counts use the same population as before (real rows).
  const unheard = recordings.filter((row) => !heardSet.has(row.id))
  const shownRows = hideTest ? realRows(recordings) : recordings
  const heardShownCount = shownRows.filter((row) => heardSet.has(row.id)).length
  const unheardRealCount = realRows(unheard).length

  const visible = useMemo(() => {
    return recordings.filter((row) => {
      if (!showHeard && heardSet.has(row.id)) return false
      if (hideTest && isTestRow(row)) return false
      const rowAgent = field(row, 'Agent', 'agent')
      if (agent !== 'all' && rowAgent.toLowerCase() !== agent.toLowerCase()) return false
      if (kind === 'test' && !isTestRow(row)) return false
      if (kind === 'real' && isTestRow(row)) return false
      return matchesQuery(
        [
          field(row, 'Business_Name', 'business_name'),
          field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone'),
          (() => {
            const parsed = parseCallNotes(field(row, 'Summary', 'summary', 'Notes', 'notes'))
            return [parsed.summary, parsed.caller, parsed.outcome, contactNameFor(contacts, rowPhone(row))].join(' ')
          })(),
          field(row, 'Agent', 'agent'),
        ],
        query,
      )
    })
  }, [agent, contacts, heardSet, hideTest, kind, query, recordings, showHeard])

  const sortedVisible = useMemo(() => sortRecordings(visible, sort), [visible, sort])

  return (
    <section className="space-y-4">
      {/* Segmented sub-tab toggle: Call Recordings | Auto Replies */}
      <div
        role="tablist"
        aria-label="Calls sections"
        className="grid grid-cols-2 gap-1 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-1"
      >
        <button
          type="button"
          role="tab"
          data-testid="calls-subtab-recordings"
          aria-selected={section === 'recordings'}
          onClick={() => setSection('recordings')}
          className={
            'flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors ' +
            (section === 'recordings'
              ? 'bg-zinc-800 text-white shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200')
          }
        >
          <span>Call Recordings</span>
          {unheardRealCount > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-zinc-700 px-1.5 py-0.5 text-[11px] font-bold text-zinc-100">
              {unheardRealCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          data-testid="calls-subtab-auto-replies"
          aria-selected={section === 'auto-replies'}
          onClick={() => setSection('auto-replies')}
          className={
            'flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors ' +
            (section === 'auto-replies'
              ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40'
              : 'text-zinc-400 hover:text-zinc-200')
          }
        >
          <span>Auto Replies</span>
          <span
            data-testid="auto-replies-badge"
            className={
              'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ' +
              (activeAutoRepliesCount > 0
                ? 'bg-emerald-500 text-zinc-950'
                : 'bg-zinc-800 text-zinc-400')
            }
          >
            {activeAutoRepliesCount}
          </span>
        </button>
      </div>

      {section === 'auto-replies' ? (
        <AutoRepliesPanel
          threads={autoReplyThreads}
          onSetPaused={onSetAutoReplyPaused}
          onSendManual={onSendManualReply}
          onRefresh={onRefresh}
          demo={demo}
        />
      ) : (
        <>
      <div>
        <h2 className="text-xl font-semibold text-white">
          Inbound Calls{' '}
          <span className="text-base font-medium text-zinc-400" data-testid="unheard-count">
            ({unheardRealCount} unheard)
          </span>
        </h2>
        <TestExcludedNote count={countTestRows(unheard)} hidden={hideTest} />
        {heardShownCount > 0 ? (
          <span className="block text-[11px] font-medium text-zinc-500">{heardShownCount} heard</span>
        ) : null}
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
        <SelectField label="Sort" value={sort} onChange={(value) => setSort(value as SortMode)}>
          <option value="playable">Playable first (latest)</option>
          <option value="latest">Latest calls</option>
          <option value="oldest">Oldest first</option>
        </SelectField>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={showHeard}
          onClick={() => setShowHeard((value) => !value)}
          className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
            showHeard
              ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
              : 'border-zinc-700 text-zinc-200'
          }`}
        >
          {showHeard ? 'Hide heard' : 'Show heard'} ({heardShownCount})
        </button>
      </div>

      {sortedVisible.length === 0 ? (
        !showHeard && unheard.filter((row) => !(hideTest && isTestRow(row))).length === 0 && heardShownCount > 0 ? (
          <div className="rounded-2xl border border-dashed border-emerald-500/40 bg-emerald-500/5 px-4 py-10 text-center">
            <p className="text-2xl" aria-hidden="true">{'\u2705'}</p>
            <p className="mt-2 text-base font-semibold text-zinc-100">All caught up — 0 unheard calls</p>
            <p className="mt-1 text-sm text-zinc-400">Every inbound call has been marked heard.</p>
            <button
              type="button"
              onClick={() => setShowHeard(true)}
              className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200"
            >
              Show heard ({heardShownCount})
            </button>
          </div>
        ) : (
          <EmptyState title="No recordings match" detail="Adjust search or filters." />
        )
      ) : (
        <div className="space-y-3">
          {sortedVisible.map((row) => {
            const source = recordingSource(row)
            const notes = parseCallNotes(field(row, 'Summary', 'summary', 'Notes', 'notes'))
            const status = notes.outcome || field(row, 'Status', 'status')
            const durationRaw = field(row, 'Duration', 'duration', 'Duration_Sec', 'duration_sec')
            const meta = [
              field(row, 'Agent', 'agent'),
              field(row, 'Direction', 'direction'),
              durationRaw ? formatDuration(durationRaw) : '',
            ].filter(Boolean)
            const heardRow = isHeard(row)
            const business = field(row, 'Business_Name', 'business_name')
            const showCaller = Boolean(notes.caller && business && notes.caller !== business)
            return (
              <Card key={row.id}>
                <div className={heardRow ? 'flex items-start justify-between gap-3 opacity-60' : 'flex items-start justify-between gap-3'}>
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-white">
                      {onRename ? (
                        <EditableName
                          value={callTitle(row, notes, contacts)}
                          label="Edit caller name"
                          allowEmpty
                          onSave={(name) => onRename(row, name)}
                        />
                      ) : (
                        callTitle(row, notes, contacts)
                      )}
                    </div>
                    <BusinessNameLine
                      table="recordings"
                      row={row}
                      contacts={contacts}
                      overrides={businessOverrides}
                      onEdit={onEditBusiness}
                    />
                    {meta.length > 0 ? <p className="text-sm capitalize text-zinc-400">{meta.join(' · ')}</p> : null}
                    <p className="text-xs text-zinc-500">{formatTimestamp(field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at'))}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {heardRow ? (
                      <span className="inline-flex rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-200">
                        Heard
                      </span>
                    ) : null}
                    {status ? <StatusBadge value={status} /> : null}
                    {isTestRow(row) ? <TestBadge /> : null}
                  </div>
                </div>
                {showCaller ? <p className="mt-3 text-sm text-zinc-300">Caller: {notes.caller}</p> : null}
                {notes.summary ? (
                  <p className={(showCaller ? 'mt-1' : 'mt-3') + ' text-sm leading-6 text-zinc-200'}>{notes.summary}</p>
                ) : null}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <RecordingRowActions row={row} source={source} />
                  </div>
                  <div className="mt-3 flex">
                    <HeardToggle
                      heard={heardRow}
                      onChange={(next) => markHeard(row, next)}
                      title={callTitle(row, notes, contacts)}
                    />
                  </div>
                </div>
                {onMarkBadLeadCall && onRestoreBadLeadCall ? (
                  <BadLeadButton
                    bad={isBadLeadCall ? isBadLeadCall(row) : false}
                    onMark={() => onMarkBadLeadCall(row)}
                    onRestore={() => onRestoreBadLeadCall(row)}
                    title={callTitle(row, notes, contacts)}
                  />
                ) : null}
                {heardRow ? (
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => markHeard(row, false)}
                      className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-sky-300 underline underline-offset-2"
                    >
                      Mark unheard
                    </button>
                  </div>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}
        </>
      )}
    </section>
  )
}
