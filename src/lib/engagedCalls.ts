import { field, isTestRow, leadInstagram, leadWebsite } from './fields'
import { classifyCallOutcome, OUTCOME_LABEL, outcomeToken } from './callOutcome'
import { normName, phone10, type ResearchIndex, findResearch } from './websiteResearch'
import { recordingSource } from '../views/RecordingsView'
import type { BaserowRow } from '../types'

/**
 * "45s+ Conversations" (Campaigns sub-section): calls where a prospect talked with War or Kelly
 * for longer than 45 seconds, joined to their Las Vegas Leads row and website-issue research.
 */
export const ENGAGED_MIN_SEC = 45

export type EngagedAgent = 'War' | 'Kelly'

/** War / Warren / Warren 2 -> War, Kelly -> Kelly; Michelle and anything else -> null. */
export function engagedAgent(row: BaserowRow): EngagedAgent | null {
  const a = field(row, 'Agent', 'agent').toLowerCase()
  if (!a || a.includes('michelle')) return null
  if (a.includes('kelly')) return 'Kelly'
  if (a.includes('war')) return 'War'
  return null
}

/** Parse seconds from "123", "123.4", "123s", "2m 03s", "2:03", "1:02:03". Null when unknown. */
export function parseDurationSec(raw: string): number | null {
  const v = (raw || '').trim().toLowerCase()
  if (!v) return null
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v)
  const colon = v.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/)
  if (colon) return Number(colon[1] || 0) * 3600 + Number(colon[2]) * 60 + Number(colon[3])
  const words = v.match(/^(?:(\d+(?:\.\d+)?)\s*m(?:in)?\s*)?(?:(\d+(?:\.\d+)?)\s*s(?:ec)?)?$/)
  if (words && (words[1] || words[2])) return Number(words[1] || 0) * 60 + Number(words[2] || 0)
  const n = Number(v.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

export function callDuration(row: BaserowRow): number | null {
  return parseDurationSec(field(row, 'Duration_Sec', 'duration_sec', 'Duration', 'duration'))
}

export function formatDur(sec: number | null): string {
  if (sec == null) return '—'
  const s = Math.round(sec)
  return Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's'
}

/** Naive Baserow timestamps are UTC. */
export function callTimeMs(row: BaserowRow): number | null {
  const raw = field(row, 'Recorded_At', 'recorded_at', 'Timestamp', 'timestamp')
  if (!raw) return null
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw
  const t = new Date(normalized).getTime()
  return Number.isNaN(t) ? null : t
}

export function callPhone(row: BaserowRow): string {
  return field(row, 'Caller_Phone', 'caller_phone', 'Phone', 'phone', 'phone_e164')
}

export type AudioState = 'ready' | 'uploading' | 'none'

export type EngagedCall = {
  row: BaserowRow
  id: number
  agent: EngagedAgent
  seconds: number
  timeMs: number | null
  business: string
  phone: string
  outcome: string
  audio: AudioState
  source: ReturnType<typeof recordingSource>
  transcript: string
  summary: string
  lead: BaserowRow | null
  email: string
  website: string
  address: string
  category: string
  instagram: string
  leadNotes: string
  problem: string
  problemSource: string
  severity: string
  isTest: boolean
  /** True when the call outcome says a live person talked (not voicemail / IVR / non-human). */
  conversation: boolean
}

export type LeadIndex = { byId: Map<number, BaserowRow>; byPhone: Map<string, BaserowRow>; byName: Map<string, BaserowRow> }

export function buildLeadIndex(leads: BaserowRow[]): LeadIndex {
  const byId = new Map<number, BaserowRow>()
  const byPhone = new Map<string, BaserowRow>()
  const byName = new Map<string, BaserowRow>()
  for (const lead of leads) {
    byId.set(lead.id, lead)
    for (const key of ['phone', 'Phone', 'phone_e164']) {
      const p = phone10(field(lead, key))
      if (p.length === 10 && !byPhone.has(p)) byPhone.set(p, lead)
    }
    const n = normName(field(lead, 'business_name', 'Business_Name'))
    if (n && !byName.has(n)) byName.set(n, lead)
  }
  return { byId, byPhone, byName }
}

function leadRowHint(notes: string): number | null {
  const m = /lead_row\s*=\s*(\d+)/i.exec(notes)
  return m ? Number(m[1]) : null
}

export function matchLead(row: BaserowRow, index: LeadIndex): BaserowRow | null {
  const hint = leadRowHint(field(row, 'Notes', 'notes'))
  if (hint != null && index.byId.has(hint)) {
    const lead = index.byId.get(hint) as BaserowRow
    // Trust lead_row only when the phone agrees (or the call has no phone).
    const lp = phone10(field(lead, 'phone', 'Phone', 'phone_e164'))
    const cp = phone10(callPhone(row))
    if (!cp || !lp || lp === cp) return lead
  }
  const p = phone10(callPhone(row))
  if (p.length === 10) {
    const hit = index.byPhone.get(p)
    if (hit) return hit
  }
  const n = normName(field(row, 'Business_Name', 'business_name'))
  if (n) {
    const hit = index.byName.get(n)
    if (hit) return hit
  }
  return null
}

/** Pull the transcript text out of Notes ("...; transcript: War: ... | Callee: ..."). */
export function extractTranscript(notes: string): string {
  const m = /transcript\s*:\s*([\s\S]*)$/i.exec(notes || '')
  return m ? m[1].trim() : ''
}

const NON_CONVERSATION = /\b(vm dropped|voicemail|voice mail|not answered|ivr|non human|no answer|busy|failed)\b/

/** A live conversation recorded in the last 2 hours with no Drive link yet is still uploading. */
function isRecent(row: BaserowRow): boolean {
  const t = callTimeMs(row)
  return t != null && Date.now() - t < 2 * 3600 * 1000
}

function isConversation(row: BaserowRow): boolean {
  const token = outcomeToken(row)
  if (token && NON_CONVERSATION.test(token)) return false
  return classifyCallOutcome(row) === 'answered'
}

function cleanEmail(v: string): string {
  const t = (v || '').trim()
  if (!t || /^(not found|none|n\/a|no|unknown)$/i.test(t)) return ''
  return t
}

function leadSocialNote(lead: BaserowRow | null): string {
  if (!lead) return ''
  const notes = field(lead, 'notes', 'Notes')
  const m = /(no instagram[^.]*|no facebook[^.]*|instagram posts found[^.]*|latest instagram post[^.]*|links no instagram[^.]*|not active on (instagram|social)[^.]*|inactive[^.]*instagram[^.]*|no website[^.]*|website (is )?(down|broken|outdated)[^.]*|outdated[^.]*|copyright[^.]*|ssl[^.]*|404[^.]*|privacy policy[^.]*|missing[^.]*|broken[^.]*)/i.exec(notes)
  return m ? m[0].trim() : ''
}

export function buildEngagedCalls(opts: {
  recordings: BaserowRow[]
  leads: BaserowRow[]
  research: ResearchIndex | null
  excludeTest?: boolean
  /** Include voicemail / IVR / non-human calls longer than 45s too. */
  includeNonConversations?: boolean
  /** Always include this Call Recordings row (notification bell "Call Details"), even if under 45s. */
  includeRowId?: number | null
}): EngagedCall[] {
  const index = buildLeadIndex(opts.leads)
  const out: EngagedCall[] = []
  for (const row of opts.recordings) {
    const agent = engagedAgent(row)
    if (!agent) continue
    const seconds = callDuration(row)
    const forced = opts.includeRowId != null && row.id === opts.includeRowId
    if (!forced && (seconds == null || !(seconds > ENGAGED_MIN_SEC))) continue
    const test = isTestRow(row)
    if (opts.excludeTest && test) continue
    const conversation = isConversation(row)
    if (!conversation && !opts.includeNonConversations && !forced) continue
    let source = recordingSource(row)
    const rawUrl = field(row, 'Recording_URL', 'recording_url')
    // Demo Mode sample audio shipped with the CRM (relative path).
    if (source.kind === 'local' && /^\.\/demo-[\w-]+\.(wav|mp3)$/i.test(rawUrl)) {
      source = { kind: 'audio', src: rawUrl, open: rawUrl }
    }
    const audio: AudioState =
      source.kind === 'drive' || source.kind === 'audio'
        ? 'ready'
        : source.kind === 'local' || (conversation && !rawUrl && isRecent(row))
          ? 'uploading'
          : 'none'
    const notes = field(row, 'Notes', 'notes', 'Summary', 'summary')
    const lead = matchLead(row, index)
    const phone = callPhone(row) || (lead ? field(lead, 'phone', 'Phone', 'phone_e164') : '')
    const business = field(row, 'Business_Name', 'business_name') || (lead ? field(lead, 'business_name', 'Business_Name') : '')
    const research = findResearch(opts.research, phone, business)
    let problem = ''
    let problemSource = ''
    let severity = ''
    if (research?.r && research.i) {
      problem = research.i + (research.t ? ' — ' + research.t : '')
      problemSource = 'Website audit'
      severity = research.s || ''
    }
    if (!problem) {
      const social = leadSocialNote(lead)
      if (social) {
        problem = social.charAt(0).toUpperCase() + social.slice(1)
        problemSource = 'Lead notes'
      }
    }
    if (!problem && research?.at && research.at.toLowerCase() === 'low') {
      problem = 'Low social media activity on Instagram / Facebook'
      problemSource = 'Social audit'
    }
    out.push({
      row,
      id: row.id,
      agent,
      seconds: seconds ?? 0,
      timeMs: callTimeMs(row),
      business: business || 'Unknown business',
      phone,
      outcome: OUTCOME_LABEL[classifyCallOutcome(row)],
      audio,
      source,
      transcript: extractTranscript(notes),
      summary: field(row, 'Summary', 'summary'),
      lead,
      email: lead ? cleanEmail(field(lead, 'email', 'Email')) : '',
      website: lead ? leadWebsite(lead) : research?.w || '',
      address: lead ? field(lead, 'address', 'Address') : '',
      category: (lead ? field(lead, 'category', 'Category') : '') || field(row, 'Category', 'category'),
      instagram: lead ? leadInstagram(lead) : '',
      leadNotes: lead ? field(lead, 'notes', 'Notes') : '',
      problem,
      problemSource,
      severity,
      isTest: test,
      conversation,
    })
  }
  return out
}
