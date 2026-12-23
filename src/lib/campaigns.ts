import seedJson from '../data/campaigns.json'
import type { BaserowRow } from '../types'
import { field, isTestPhone, isTestRow } from './fields'
import { pacificDateKey } from './dates'
import { hasIgnoredStatus } from './ignored'
import { classifyCallOutcome } from './callOutcome'

export type CampaignAgent = 'Kelly' | 'War' | 'Team'
export type CampaignStatus = 'Pending' | 'Active' | 'Finalizing' | 'Completed' | 'Planned'

export type Campaign = {
  id: string
  name: string
  agent: CampaignAgent
  status: CampaignStatus
  /** Pacific date, YYYY-MM-DD. */
  date: string
  /** Optional end of the date window (Pacific, inclusive). Defaults to date. */
  endDate?: string
  targetCalls: number
  leadsGenerated: number
  bookingsGenerated: number
  /** Campaign Manager's overall post-campaign takeaway. */
  summary: string
  /** Explicit Baserow Call Recordings row ids. */
  callIds?: number[]
  /**
   * Pending campaigns only: attach this agent's outbound calls recorded on the campaign date whose
   * Call Recordings row id is greater than this (the last row that existed when the campaign started),
   * so earlier same-day calls from other campaigns are never pulled in.
   */
  startRowId?: number
  /** Match outbound calls by agent (+ date window). Defaults to the campaign agent when no callIds. */
  matchAgent?: string
  notes: string
  /** Voicemail drops completed by vm_drop.py for this campaign (shows the "VM - dropped" badge). */
  vmDroppedCount?: number
  /** ISO time of the latest voicemail drop for this campaign. */
  vmDroppedAt?: string
}

export const CAMPAIGNS_KEY = 'stu25_campaigns_v1'

export type CampaignsLocalState = {
  /** Campaigns created on this device. */
  added: Campaign[]
  /** Edits to synced or auto-grouped campaigns, keyed by id. */
  edits: Record<string, Partial<Campaign>>
  /** Synced campaigns removed on this device. */
  deleted: string[]
}

const EMPTY_STATE: CampaignsLocalState = { added: [], edits: {}, deleted: [] }

export const SEED_CAMPAIGNS: Campaign[] = ((seedJson as { campaigns?: Campaign[] }).campaigns ?? []).map(normalizeCampaign)

export function normalizeAgent(value: unknown): CampaignAgent {
  const v = String(value ?? '').trim().toLowerCase()
  if (v === 'kelly') return 'Kelly'
  if (v === 'war') return 'War'
  return 'Team'
}

export function normalizeStatus(value: unknown): CampaignStatus {
  const v = String(value ?? '').trim().toLowerCase()
  // Pending = created / queued / being run right now. "active", "running", "in_progress" all display as Pending.
  if (['pending', 'active', 'running', 'in_progress', 'in progress', 'in-progress', 'started'].includes(v)) return 'Pending'
  // Finalizing = calling finished; recordings uploading to Drive / syncing to Baserow.
  if (['finalizing', 'finalising', 'uploading', 'finalizing_uploads'].includes(v)) return 'Finalizing'
  if (v === 'planned') return 'Planned'
  return 'Completed'
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

export function normalizeCampaign(raw: Partial<Campaign> & Record<string, unknown>): Campaign {
  const callIds = Array.isArray(raw.callIds)
    ? raw.callIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    : undefined
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? 'Campaign'),
    agent: normalizeAgent(raw.agent),
    status: normalizeStatus(raw.status),
    date: String(raw.date ?? ''),
    endDate: raw.endDate ? String(raw.endDate) : undefined,
    targetCalls: num(raw.targetCalls),
    leadsGenerated: num(raw.leadsGenerated),
    bookingsGenerated: num(raw.bookingsGenerated),
    summary: String(raw.summary ?? ''),
    callIds: callIds && callIds.length > 0 ? callIds : undefined,
    startRowId: Number.isFinite(Number(raw.startRowId)) && Number(raw.startRowId) > 0 ? Number(raw.startRowId) : undefined,
    matchAgent: raw.matchAgent ? String(raw.matchAgent) : undefined,
    notes: String(raw.notes ?? ''),
    vmDroppedCount: Number(raw.vmDroppedCount) > 0 ? Math.floor(Number(raw.vmDroppedCount)) : undefined,
    vmDroppedAt: raw.vmDroppedAt ? String(raw.vmDroppedAt) : undefined,
  }
}

const VM_DROPPED_RE = /\b(?:vm_dropped|voicemail_dropped|voicemail_drop_delivered|outcome\s*=\s*vm_drop(?:ped|_completed)?|voicemail\s+dropped|vm\s+drop(?:ped)?)\b/i
const VM_DROPPED_FALSE_RE = /\b(?:vm_dropped|voicemail_dropped)\s*=\s*false\b/i
const SUMMARY_VM_DROPS_RE = /\b(\d+)\s+(?:voicemail|vm)\s+drops?\b/i
const VM_COMPANION_RE = /\b(?:outcome\s*=\s*vm_drop(?:_completed)?|vm_agent\s*=)\b/i
const TWILIO_REC_RE = /\btwilio_recording\s*=\s*(RE[a-zA-Z0-9]+)/i
const DRIVE_URL_RE = /^https?:\/\/(?:drive\.google\.com|docs\.google\.com)\//i

/** True when a Baserow 1398839 row is a companion vm_drop.py call (not a primary campaign lead dial). */
export function isVmDropCompanionRow(row: BaserowRow): boolean {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  if (/\bbridge\s*=/i.test(notes)) return false
  return VM_COMPANION_RE.test(notes)
}

/** True when a primary call row recorded a Twilio Recording SID (RE...) expected on Google Drive. */
export function hasTwilioRecordingSid(row: BaserowRow): boolean {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  return TWILIO_REC_RE.test(notes)
}

/** True when a call row already has a verified Google Drive Recording_URL in Baserow. */
export function hasDriveRecordingUrl(row: BaserowRow): boolean {
  const url = field(row, 'Recording_URL', 'recording_url', 'Audio_URL', 'Drive_URL', 'Public_URL', 'URL').trim()
  return DRIVE_URL_RE.test(url)
}

/** True when a Call Recordings row was a completed voicemail drop (Notes/Status/Outcome contain vm_dropped / voicemail_drop_delivered / VM Drop). */
export function isVmDroppedCall(row: BaserowRow): boolean {
  const text = [
    field(row, 'Summary', 'summary'),
    field(row, 'Notes', 'notes'),
    field(row, 'Status', 'status'),
    field(row, 'Outcome', 'outcome', 'Call_Outcome'),
  ].join(' ; ')
  if (VM_DROPPED_FALSE_RE.test(text)) return false
  return VM_DROPPED_RE.test(text)
}

/** Number of dropped voicemails for a campaign: live Baserow call rows tagged as VM drop, with fallback to campaign.vmDroppedCount or summary text. */
export function campaignVmDroppedCount(campaign: {
  vmDroppedCount?: number
  vmDroppedAt?: string
  summary?: string
  calls: BaserowRow[]
}): number {
  const fromRows = campaign.calls.filter(isVmDroppedCall).length
  const fromCampaign =
    Number(campaign.vmDroppedCount) > 0
      ? Math.floor(Number(campaign.vmDroppedCount))
      : campaign.vmDroppedAt
        ? 1
        : 0
  const sm = campaign.summary ? SUMMARY_VM_DROPS_RE.exec(campaign.summary) : null
  const fromSummary = sm ? Math.floor(Number(sm[1])) : 0
  if (fromRows > 0) return Math.max(fromRows, fromCampaign)
  return Math.max(fromCampaign, fromSummary)
}

export function readCampaignsState(): CampaignsLocalState {
  try {
    const raw = window.localStorage.getItem(CAMPAIGNS_KEY)
    if (!raw) return EMPTY_STATE
    const parsed = JSON.parse(raw) as Partial<CampaignsLocalState>
    return {
      added: Array.isArray(parsed.added) ? parsed.added.map((c) => normalizeCampaign(c)) : [],
      edits: parsed.edits && typeof parsed.edits === 'object' ? parsed.edits : {},
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted.map(String) : [],
    }
  } catch {
    return EMPTY_STATE
  }
}

export function writeCampaignsState(state: CampaignsLocalState) {
  try {
    window.localStorage.setItem(CAMPAIGNS_KEY, JSON.stringify(state))
  } catch {
    // Storage may be unavailable (private mode); keep in-memory state.
  }
}

export function isOutboundCall(row: BaserowRow): boolean {
  return field(row, 'Direction', 'direction').toLowerCase().includes('outbound')
}

/** Parse Recorded_At the same way the Calls tab displays it (naive timestamps = local/Pacific wall clock). */
export function recordedTime(row: BaserowRow): number | null {
  const raw = field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at')
  if (!raw) return null
  const t = new Date(raw).getTime()
  return Number.isNaN(t) ? null : t
}

export function recordedPacificDate(row: BaserowRow): string {
  const t = recordedTime(row)
  return t == null ? '' : pacificDateKey(new Date(t))
}

export function formatCampaignDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || 'Undated'
  const [y, m, d] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

export function isPlayableRecording(row: BaserowRow): boolean {
  const url = field(row, 'Recording_URL', 'recording_url', 'Audio_URL', 'Drive_URL', 'Public_URL', 'URL')
  return /^https?:\/\//i.test(url.trim())
}

function last10(value: string): string {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

function rowPhone10(row: BaserowRow): string {
  return last10(field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone', 'phone_e164'))
}

function callAgent(row: BaserowRow): string {
  return field(row, 'Agent', 'agent').trim() || 'Team'
}

export type CampaignLiveProgress = {
  /** Base status from campaigns.json / local edits before automatic Baserow derivation. */
  baseStatus: CampaignStatus
  /** True when the displayed status was automatically promoted from live Baserow rows. */
  autoDerivedStatus: boolean
  /** Unique primary campaign calls (excluding separate vm_drop.py companion rows). */
  primaryCalls: number
  /** Target lead count for the campaign. */
  targetCalls: number
  /** Companion vm_drop.py rows attached to this campaign. */
  vmDropRows: number
  /** Primary calls with a Twilio Recording SID (RE...) expected to be uploaded to Google Drive. */
  recordingsExpected: number
  /** Primary calls with a Twilio Recording SID that already have a Google Drive URL in Baserow. */
  recordingsUploaded: number
  /** 0..100 progress percentage for the current stage. */
  percent: number
  /** Human-readable live stage description. */
  stageLabel: string
  /** Most recent call row (primary or VM drop) for the live transmission ticker. */
  latestCall: BaserowRow | null
}

export type CampaignView = Campaign & {
  /** True for batches auto-grouped from outbound recordings by Agent + Pacific date. */
  auto: boolean
  calls: BaserowRow[]
  callsMade: number
  playable: number
  testCalls: number
  /** Leads = interested outcomes (booked / callback / interested) seen on the campaign calls, plus any manual count. */
  leads: number
  /** Bookings attributed to the campaign (manual count or bookings whose phone matches a campaign call). */
  bookings: number
  sortKey: string
  /** Automatic live status & progress derived from Baserow Call Recordings (1398839). */
  liveProgress: CampaignLiveProgress
}

const LEAD_OUTCOME_RE = /\b(booked|booking|callback|call back|interested|lead|follow[- ]?up)\b/i

function outcomeLead(row: BaserowRow): boolean {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  const m = notes.match(/outcome\s*=\s*([^;|\n]+)/i)
  const status = field(row, 'Status', 'status')
  return LEAD_OUTCOME_RE.test((m ? m[1] : '') + ' ' + status)
}

function sortCalls(rows: BaserowRow[]): BaserowRow[] {
  return [...rows].sort((a, b) => {
    const ta = recordedTime(a)
    const tb = recordedTime(b)
    if (ta != null && tb != null && ta !== tb) return tb - ta
    if (ta == null && tb != null) return 1
    if (ta != null && tb == null) return -1
    return b.id - a.id
  })
}

function applyEdits(c: Campaign, edits: Record<string, Partial<Campaign>>): Campaign {
  const patch = edits[c.id]
  return patch ? normalizeCampaign({ ...c, ...patch, id: c.id }) : c
}

/**
 * Build the campaign list: synced campaigns (campaigns.json) + campaigns added on this device,
 * with local edits applied, then auto-grouped historical batches of any outbound calls not
 * already claimed by a structured campaign (grouped by Agent + Pacific date).
 */
export function buildCampaigns(input: {
  recordings: BaserowRow[]
  bookings: BaserowRow[]
  hideTest: boolean
  state: CampaignsLocalState
  seed?: Campaign[]
}): { campaigns: CampaignView[]; outbound: BaserowRow[] } {
  const { hideTest, state } = input
  const seed = input.seed ?? SEED_CAMPAIGNS
  const outboundAll = input.recordings.filter(isOutboundCall)
  const outbound = hideTest ? outboundAll.filter((row) => !isTestRow(row)) : outboundAll
  const bookings = (hideTest ? input.bookings.filter((row) => !isTestRow(row)) : input.bookings).filter(
    (row) => !hasIgnoredStatus(row),
  )

  const structured: Campaign[] = []
  const seen = new Set<string>()
  for (const c of [...seed, ...state.added]) {
    if (!c.id || seen.has(c.id) || state.deleted.includes(c.id)) continue
    seen.add(c.id)
    structured.push(applyEdits(c, state.edits))
  }

  const claimed = new Set<number>()
  const byId = new Map(outbound.map((row) => [row.id, row]))
  const views: CampaignView[] = []

  for (const c of structured) {
    let calls: BaserowRow[] = []
    if (c.callIds && c.callIds.length > 0) {
      calls = c.callIds.map((id) => byId.get(id)).filter((row): row is BaserowRow => Boolean(row))
    } else if (c.status === 'Pending' || c.status === 'Finalizing') {
      // A pending campaign never falls back to "all of this agent's calls today": it takes explicit callIds,
      // or (with startRowId) only this agent's outbound calls on its date recorded after that row.
      if (c.startRowId) {
        const agent = (c.matchAgent || (c.agent === 'Team' ? '' : c.agent)).toLowerCase()
        const from = c.date
        const to = c.endDate || c.date
        calls = outbound.filter((row) => {
          if (claimed.has(row.id) || row.id <= (c.startRowId ?? 0)) return false
          if (agent && callAgent(row).toLowerCase() !== agent) return false
          if (!from) return false
          const d = recordedPacificDate(row)
          return Boolean(d) && d >= from && d <= to
        })
      }
    } else if (c.status !== 'Planned' || c.date) {
      const agent = (c.matchAgent || (c.agent === 'Team' ? '' : c.agent)).toLowerCase()
      const from = c.date
      const to = c.endDate || c.date
      calls = outbound.filter((row) => {
        if (claimed.has(row.id)) return false
        if (agent && callAgent(row).toLowerCase() !== agent) return false
        if (!from) return false
        const d = recordedPacificDate(row)
        return Boolean(d) && d >= from && d <= to
      })
    }
    calls = calls.filter((row) => !claimed.has(row.id))
    for (const row of calls) claimed.add(row.id)
    views.push(toView(c, calls, false, bookings))
  }

  const groups = new Map<string, BaserowRow[]>()
  for (const row of outbound) {
    if (claimed.has(row.id)) continue
    const key = callAgent(row) + '|' + (recordedPacificDate(row) || 'undated')
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }
  for (const [key, calls] of groups) {
    const [agentName, date] = key.split('|')
    const id = 'auto:' + key
    if (state.deleted.includes(id)) continue
    const base: Campaign = {
      id,
      name: agentName + ' Outbound — ' + (date === 'undated' ? 'Undated' : formatCampaignDate(date)),
      agent: normalizeAgent(agentName),
      status: 'Completed',
      date: date === 'undated' ? '' : date,
      targetCalls: calls.length,
      leadsGenerated: 0,
      bookingsGenerated: 0,
      summary: '',
      notes: '',
    }
    views.push(toView(applyEdits(base, state.edits), calls, true, bookings))
  }

  views.sort((a, b) => {
    const rank = (s: CampaignStatus) => (s === 'Pending' || s === 'Active' ? 0 : s === 'Finalizing' ? 1 : s === 'Planned' ? 2 : 3)
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status)
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? 1 : -1
    return a.name.localeCompare(b.name)
  })
  return { campaigns: views, outbound }
}

/**
 * Automatically derive Pending -> Finalizing -> Completed from live Baserow Call Recordings (1398839)
 * so campaigns progress in real time without waiting for a GitHub Pages deploy.
 */
function deriveCampaignProgress(c: Campaign, sorted: BaserowRow[]): { status: CampaignStatus; liveProgress: CampaignLiveProgress } {
  const primary = sorted.filter((row) => !isVmDropCompanionRow(row))
  const vmDropRows = sorted.length - primary.length
  const primaryCalls = primary.length
  const targetCalls = c.targetCalls > 0 ? c.targetCalls : primaryCalls
  // Standing Recording Upload rule (Dec 22, 2026): ONLY wait for Google Drive Recording_URL
  // on calls where a real live human answered — never hold Finalizing open for voicemails,
  // VM drops, or unanswered calls.
  const answeredCalls = primary.filter((row) => classifyCallOutcome(row) === 'answered')
  const recordingsExpected = answeredCalls.length
  const recordingsUploaded = answeredCalls.filter(hasDriveRecordingUrl).length
  const latestCall = sorted[0] ?? null
  const baseStatus = c.status

  let status: CampaignStatus = baseStatus
  let autoDerivedStatus = false

  if (baseStatus === 'Pending' || baseStatus === 'Active') {
    if (targetCalls > 0 && primaryCalls >= targetCalls) {
      if (recordingsExpected > 0 && recordingsUploaded < recordingsExpected) {
        status = 'Finalizing'
        autoDerivedStatus = true
      } else {
        status = 'Completed'
        autoDerivedStatus = true
      }
    }
  } else if (baseStatus === 'Finalizing') {
    if (primaryCalls > 0 && (recordingsExpected === 0 || recordingsUploaded >= recordingsExpected)) {
      if (targetCalls === 0 || primaryCalls >= targetCalls) {
        status = 'Completed'
        autoDerivedStatus = true
      }
    }
  }

  let percent = 0
  let stageLabel = ''

  if (status === 'Pending' || status === 'Active') {
    percent = targetCalls > 0 ? Math.min(99, Math.round((primaryCalls / targetCalls) * 100)) : 0
    stageLabel =
      primaryCalls === 0
        ? `Starting dialer · 0 / ${targetCalls || 0} leads`
        : `Dialing ${primaryCalls} / ${targetCalls} leads`
  } else if (status === 'Finalizing') {
    if (recordingsExpected > 0) {
      percent = Math.min(99, Math.round((recordingsUploaded / recordingsExpected) * 100))
      stageLabel = `Uploading answered recordings · ${recordingsUploaded} / ${recordingsExpected} (${percent}%) verified on Drive`
    } else {
      percent = 100
      stageLabel = 'All leads dialed · 0 human answers to upload'
    }
  } else if (status === 'Completed') {
    percent = 100
    stageLabel =
      recordingsExpected > 0
        ? `${primaryCalls} / ${targetCalls} leads · ${recordingsUploaded} / ${recordingsExpected} answered Drive recordings verified`
        : `${primaryCalls} / ${targetCalls} leads dialed`
  } else {
    percent = 0
    stageLabel = 'Planned'
  }

  return {
    status,
    liveProgress: {
      baseStatus,
      autoDerivedStatus,
      primaryCalls,
      targetCalls,
      vmDropRows,
      recordingsExpected,
      recordingsUploaded,
      percent,
      stageLabel,
      latestCall,
    },
  }
}

function toView(c: Campaign, calls: BaserowRow[], auto: boolean, bookings: BaserowRow[]): CampaignView {
  const sorted = sortCalls(calls)
  const { status, liveProgress } = deriveCampaignProgress(c, sorted)
  // Warren's own test line is never attributed as a generated booking.
  const phones = new Set(sorted.map(rowPhone10).filter((p) => p && !isTestPhone(p)))
  const matchedBookings = bookings.filter((b) => phones.has(rowPhone10(b))).length
  const outcomeLeads = sorted.filter(outcomeLead).length
  const latest = sorted.map(recordedTime).find((t) => t != null)
  return {
    ...c,
    status,
    auto,
    calls: sorted,
    callsMade: liveProgress.primaryCalls,
    playable: sorted.filter(isPlayableRecording).length,
    testCalls: sorted.filter(isTestRow).length,
    leads: Math.max(c.leadsGenerated, outcomeLeads),
    bookings: Math.max(c.bookingsGenerated, auto ? matchedBookings : c.bookingsGenerated || matchedBookings),
    sortKey: (c.date || '0000') + '|' + String(latest ?? 0).padStart(16, '0'),
    liveProgress,
  }
}

export function newCampaignId(): string {
  return 'local:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

// ---------------------------------------------------------------------------
// Call buckets for large campaigns (Prospects / Interested / All)
// ---------------------------------------------------------------------------

export type CallBucket = 'prospect' | 'interested' | 'other'
/** Manual override Warren taps on a call row. */
export type CallTag = 'prospect' | 'interested' | 'none'
export type CallTags = Record<string, CallTag>

export const CALL_TAGS_KEY = 'stu25_campaign_call_tags_v1'

export function readCallTags(): CallTags {
  try {
    const raw = window.localStorage.getItem(CALL_TAGS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: CallTags = {}
    for (const [k, v] of Object.entries(parsed ?? {})) {
      if (v === 'prospect' || v === 'interested' || v === 'none') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export function writeCallTags(tags: CallTags) {
  try {
    window.localStorage.setItem(CALL_TAGS_KEY, JSON.stringify(tags))
  } catch {
    // Storage may be unavailable (private mode); keep in-memory state.
  }
}

/** Raw `outcome=` value from the notes, else the Status field (lower-cased, underscores -> spaces). */
export function callOutcomeText(row: BaserowRow): string {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  const m = notes.match(/outcome\s*=\s*([^;|\n]+)/i)
  const status = field(row, 'Status', 'status')
  return ((m ? m[1] : '') + ' ' + status).toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' ').trim()
}

const PROSPECT_OUTCOME_RE =
  /\b(booked|booking|bookings|callback|prospect|prospects|converted|meeting|meetings|scheduled|appointment|appointments|hot)\b/
const INTERESTED_OUTCOME_RE = /\b(interested|warm|follow up|followup|send link|send info|curious|call back|maybe)\b/
const NEGATIVE_OUTCOME_RE = /\b(not interested|no interest|uninterested|not a prospect)\b/

/** Phone numbers (last 10 digits) of non-ignored CRM bookings, excluding Warren's test line. */
export function bookingPhoneSet(bookings: BaserowRow[]): Set<string> {
  const set = new Set<string>()
  for (const b of bookings) {
    if (hasIgnoredStatus(b)) continue
    const p = rowPhone10(b)
    if (p && !isTestPhone(p)) set.add(p)
  }
  return set
}

/** Automatic bucket from outcome + booking match (before any manual tag). */
export function autoCallBucket(row: BaserowRow, bookingPhones: Set<string>): CallBucket {
  const outcome = callOutcomeText(row)
  const phone = rowPhone10(row)
  if (PROSPECT_OUTCOME_RE.test(outcome) || (phone && bookingPhones.has(phone))) return 'prospect'
  if (NEGATIVE_OUTCOME_RE.test(outcome)) return 'other'
  if (INTERESTED_OUTCOME_RE.test(outcome)) return 'interested'
  return 'other'
}

export function effectiveCallBucket(row: BaserowRow, bookingPhones: Set<string>, tags: CallTags): CallBucket {
  const tag = tags[String(row.id)]
  if (tag === 'prospect' || tag === 'interested') return tag
  if (tag === 'none') return 'other'
  return autoCallBucket(row, bookingPhones)
}

export function callPhone10(row: BaserowRow): string {
  return rowPhone10(row)
}
