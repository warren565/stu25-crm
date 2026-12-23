import { field, isTestRow, leadInstagram, leadWebsite } from './fields'
import { classifyCallOutcome, outcomeToken } from './callOutcome'
import { phone10, findResearch, normName, type ResearchIndex } from './websiteResearch'
import { recordingSource } from '../views/RecordingsView'
import {
  buildLeadIndex,
  callDuration,
  callPhone,
  callTimeMs,
  engagedAgent,
  extractTranscript,
  matchLead,
  type EngagedAgent,
  type LeadIndex,
} from './engagedCalls'
import type { TextItem } from './texts'
import type { BaserowRow } from '../types'

/**
 * Notification bell (WAR-114): prospects on War / Kelly campaign calls (or inbound campaign texts)
 * who asked for, or agreed to, a website preview link / info / follow-up, or requested a callback.
 *
 * Tuned against the live Baserow data (Call Recordings 1398839, Las Vegas Leads 1398836,
 * Text Messages 1399328): voicemails, IVRs, non-human answers, test lines, automated
 * missed-call text-backs, STOP / do-not-call and hard refusals never produce a notification.
 */

export const HANDLED_NOTIFICATIONS_KEY = 'stu25_handled_notifications_v1'
export const HANDLED_NOTIFICATIONS_EVENT = 'stu25-handled-notifications-changed'
export const NOTIFICATION_POLL_MS = 30_000
export const OPEN_ENGAGED_EVENT = 'stu25-open-engaged-call'

export type RequestKind = 'link' | 'service' | 'callback' | 'email' | 'text'

export const REQUEST_LABEL: Record<RequestKind, string> = {
  link: 'Website Link Requested',
  service: 'Service Interested',
  callback: 'Callback Requested',
  email: 'Email Follow-up Requested',
  text: 'Text Follow-up Requested',
}

export type LinkNotification = {
  /** Stable id used for the handled state (e.g. "call:596", "sms:27"). */
  id: string
  source: 'call' | 'sms'
  kind: RequestKind
  agent: EngagedAgent | null
  business: string
  contactName: string
  phone: string
  email: string
  website: string
  instagram: string
  timeMs: number | null
  seconds: number | null
  /** What the prospect asked for (their words) or the tag that flagged it. */
  quote: string
  /** How it was detected (explicit tag / transcript / inbound text). */
  detectedBy: string
  problem: string
  problemSource: string
  driveUrl: string
  recordingRowId: number | null
  isTest: boolean
  /** Playable source for the inline player (same approach as 45s+ Conversations). */
  audioKind: 'drive' | 'audio' | 'pending' | 'none'
  /** Drive preview URL (iframe) or direct audio URL (<audio>). */
  audioSrc: string
  /** Full call transcript (if stored in Notes). */
  transcript: string
  summary: string
}

// ------------------------------------------------------------------ handled state
export function readHandledNotifications(): Record<string, number> {
  try {
    const raw = localStorage.getItem(HANDLED_NOTIFICATIONS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export function writeHandledNotifications(state: Record<string, number>): void {
  try {
    localStorage.setItem(HANDLED_NOTIFICATIONS_KEY, JSON.stringify(state))
  } catch {
    // Storage blocked: keep the in-memory state for this session.
  }
  try {
    window.dispatchEvent(new Event(HANDLED_NOTIFICATIONS_EVENT))
  } catch {
    // ignore
  }
}

// ------------------------------------------------------------------ transcript helpers
type Turn = { speaker: 'agent' | 'callee'; text: string }

/** Split "War: ... | Callee: ...; twilio_recording=RE..." into speaker turns. */
export function splitTurns(transcript: string): Turn[] {
  const clean = (transcript || '').replace(/;\s*twilio_recording=\S+.*$/is, '')
  const turns: Turn[] = []
  const re = /(?:^|\|)\s*(War|Warren|Warren 2|Kelly|Agent|Callee|Caller|Customer|Prospect|Human|User)\s*:\s*/gi
  const marks: { speaker: Turn['speaker']; start: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(clean))) {
    const label = m[1].toLowerCase()
    const speaker: Turn['speaker'] = /^(callee|caller|customer|prospect|human|user)$/.test(label) ? 'callee' : 'agent'
    marks.push({ speaker, start: m.index, end: m.index + m[0].length })
  }
  for (let i = 0; i < marks.length; i++) {
    const stop = i + 1 < marks.length ? marks[i + 1].start : clean.length
    const text = clean.slice(marks[i].end, stop).replace(/\|\s*$/, '').trim()
    if (text) turns.push({ speaker: marks[i].speaker, text })
  }
  return turns
}

const VM_IVR_SPEECH =
  /\b(leave (a|your) (brief )?message|after the (tone|beep)|at the tone|please listen (carefully)?|press \d|para espa|our options have (recently )?changed|mailbox|voice ?mail|can'?t take your call|not available to take your call|record your message|office hours are|automated|virtual assistant|thank you for choosing)\b/i

const HARD_NO =
  /\b(not interested|no thank(s| you)|no,? thanks|stop (calling|texting)|don'?t (call|text|contact)|do not (call|text|contact)|take (us|me) off|remove (us|me)|lose my number|unsubscribe)\b/i

const SOFT_DECLINE = /\b(pass on (it|that)|have to pass|i'?ll pass|we'?ll pass|no need|we'?re (all )?(good|fine)|not right now|maybe later|busy today)\b/i

// Callee explicitly asks for a link / preview / info to be sent.
const CALLEE_LINK =
  /\b(send|text|email|shoot|forward|share)\s+(me|us|it|that|the|a|over)?\s*(over\s+)?(the\s+|a\s+|that\s+|your\s+)?(link|preview|demo|mock-?up|sample|example|info|information|details|portfolio)\b|\b(send|text|email) (it|that|me|us) over\b|\bcan (you|i) (send|see|get) (me |us )?(the |a )?(link|preview|demo|mock-?up)\b|\b(what'?s|where'?s) (the|your) (link|website)\b/i

const CALLEE_INTEREST =
  /\b(i'?m|we'?re|i am|we are) (definitely |really |pretty |kind of |sort of )?interested\b|\b(sounds|that sounds) (good|great|interesting)\b.*\b(send|text|email|link)\b|\bhow much (do you|would you|does it|is it|would it) (charge|cost|be)\b|\bwhat (do you|would you) charge\b|\bwhat are your (prices|rates)\b|\b(send|give) (me|us) (a )?(quote|pricing|price)\b/i

const CALLEE_EMAIL = /\b(e-?mail (me|us|it|that)|send (me|us) an e-?mail|my e-?mail is|our e-?mail is)\b|[\w.+-]+@[\w-]+\.[\w.]+|\b\w+ at \w+ dot (com|net|org)\b/i

const CALLEE_TEXT = /\b(text (me|us)|send (me|us) a text|you can text)\b/i

const CALLEE_CALLBACK =
  /\bcall (me |us )?(back|again)\b|\bcallback\b|\btry (back|again)\b|\b(call|try) (us |me )?(tomorrow|later|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|in the morning|in the afternoon|this afternoon|this evening|after \d)\b/i

const AGREE = /\b(yes|yeah|yep|yup|sure|ok|okay|alright|all right|sounds good|go ahead|please do|that works|works for me|fine|of course|absolutely|perfect)\b/i

// Agent offers to send a link / preview / info.
const AGENT_LINK_OFFER =
  /\b(text|send|email|shoot) (you|ya|it|that|the|over)?\s*(over\s+)?(a |the |that )?(link|preview|demo|mock-?up|sample)\b|\bpreview link\b|\blink so you can see\b|\btext it to (you|ya)\b|\bsend (it|that) (to you|over)\b/i

const AGENT_FOLLOWUP_ASK = /\bbetter time\b|\bfollow up\b|\bcall (you|ya) back\b|\bgood time\b|\bwhen (would|is)\b/i

const FUTURE_TIME =
  /\b(today|tomorrow|later|next week|this week|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|in an hour|in a bit|after \d|\d{1,2}(:\d\d)?\s*(am|pm|a\.m\.|p\.m\.)|\d{1,2} o'?clock)\b/i

const TAG_PATTERNS: { kind: RequestKind; re: RegExp }[] = [
  { kind: 'link', re: /\[?\b(link[_ ]requested|preview[_ ]requested|preview[_ ]link[_ ]requested)\b\]?/i },
  { kind: 'email', re: /\[?\bemail[_ ]requested\b\]?/i },
  { kind: 'text', re: /\[?\btext[_ ]requested\b\]?/i },
  { kind: 'callback', re: /\[?\b(callback[_ ]requested|call[_ ]back[_ ]requested)\b\]?|\boutcome\s*=\s*callback\b/i },
  { kind: 'service', re: /\[?\b(service[_ ]requested|interested|booking[_ ]requested)\b\]?|\boutcome\s*=\s*(interested|booked|booking)\b/i },
]

function explicitTag(notes: string): { kind: RequestKind; tag: string } | null {
  // Ignore the transcript body: tags live in the structured notes before "transcript:".
  const head = (notes || '').split(/transcript\s*:/i)[0]
  if (/\bnot[_ ]interested\b/i.test(head) && !/\[link_requested\]/i.test(head)) {
    // "not interested" is a refusal, never a service request.
    const stripped = head.replace(/\bnot[_ ]interested\b/gi, '')
    for (const t of TAG_PATTERNS) {
      const m = t.re.exec(stripped)
      if (m) return { kind: t.kind, tag: m[0] }
    }
    return null
  }
  for (const t of TAG_PATTERNS) {
    const m = t.re.exec(head)
    if (m) return { kind: t.kind, tag: m[0] }
  }
  return null
}

export type TranscriptDetection = { kind: RequestKind; quote: string; detectedBy: string } | null

/** Decide whether a real human conversation shows a link / service / callback request. */
export function detectFromTranscript(transcript: string): TranscriptDetection {
  const turns = splitTurns(transcript)
  if (turns.length === 0) return null
  const calleeTurns = turns.filter((t) => t.speaker === 'callee')
  if (calleeTurns.length === 0) return null
  const calleeAll = calleeTurns.map((t) => t.text).join(' ')
  if (VM_IVR_SPEECH.test(calleeAll)) return null
  if (/\b(opt_out|dnc=yes)\b/i.test(transcript)) return null

  let found: TranscriptDetection = null
  let declinedHard = false
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i]
    if (turn.speaker !== 'callee') continue
    const text = turn.text
    if (HARD_NO.test(text)) {
      declinedHard = true
      continue
    }
    if (CALLEE_LINK.test(text) && !/\b(don'?t|do not|no need to) (send|text|email)\b/i.test(text)) {
      found = { kind: 'link', quote: text, detectedBy: 'Prospect asked for the link' }
      continue
    }
    if (CALLEE_INTEREST.test(text) && !SOFT_DECLINE.test(text)) {
      found = { kind: 'service', quote: text, detectedBy: 'Prospect showed interest' }
      continue
    }
    if (CALLEE_EMAIL.test(text)) {
      found = { kind: 'email', quote: text, detectedBy: 'Prospect offered / asked for email follow-up' }
      continue
    }
    if (CALLEE_TEXT.test(text)) {
      found = { kind: 'text', quote: text, detectedBy: 'Prospect asked to be texted' }
      continue
    }
    if (CALLEE_CALLBACK.test(text)) {
      found = { kind: 'callback', quote: text, detectedBy: 'Prospect asked for a callback' }
      continue
    }
    // Agreement with a follow-up time after the agent offered the link / a follow-up.
    const prevAgent = [...turns.slice(0, i)].reverse().find((t) => t.speaker === 'agent')
    if (prevAgent && FUTURE_TIME.test(text) && (AGENT_LINK_OFFER.test(prevAgent.text) || AGENT_FOLLOWUP_ASK.test(prevAgent.text))) {
      const linkOffered = turns.slice(0, i).some((t) => t.speaker === 'agent' && AGENT_LINK_OFFER.test(t.text))
      found = {
        kind: linkOffered ? 'link' : 'callback',
        quote: text,
        detectedBy: linkOffered ? 'Agreed to a follow-up after the link offer' : 'Prospect agreed to a callback time',
      }
      continue
    }
    // Plain agreement right after the agent offered to send the link.
    if (prevAgent && AGENT_LINK_OFFER.test(prevAgent.text) && AGREE.test(text) && !SOFT_DECLINE.test(text) && text.split(/\s+/).length <= 12) {
      found = { kind: 'link', quote: text, detectedBy: 'Prospect agreed to receive the link' }
      continue
    }
  }
  if (declinedHard) return null
  return found
}

// ------------------------------------------------------------------ SMS helpers
const AUTO_SMS =
  /\b(sorry (we|i) missed your call|missed your call|we missed your call|couldn'?t pick[- ]?up|thank you for (calling|reaching out|contacting)|thanks for (calling|reaching out|contacting)|reply stop|text stop|stop to (end|unsubscribe|opt)|verification code|reminder:|please type a number|reply book|automated|next step is to get you booked|how can (i|we) help( you)?\??|i can book|book a (chair|class|table)|which day works|closed until)\b|\s-\s?mia\b/i

const SMS_STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*[.!]?\s*$/i

const SMS_LINK = /\b(send|text|share) (me|us)?\s*(the |a |that )?(link|preview|demo|mock-?up|sample|examples?|portfolio)\b|\blink\b.*\?|\bcan (i|we) see\b/i
const SMS_INFO = /\b(more info|more information|send (me |us )?(info|details|pricing)|your (pricing|prices|rates)|how much (do you|would you|does it|is it)|tell me more|interested|sounds good|yes,? please)\b/i
const SMS_CALLBACK = /\b(call me|call us|give (me|us) a call|call (me )?back)\b/i

function smsTimeMs(iso: string): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? null : t
}

function selValue(v: unknown): string {
  if (v && typeof v === 'object' && 'value' in (v as Record<string, unknown>)) return String((v as { value: unknown }).value ?? '')
  return typeof v === 'string' ? v : ''
}

function cleanEmail(v: string): string {
  const t = (v || '').trim()
  if (!t || /^(not found|none|n\/a|no|unknown)$/i.test(t)) return ''
  return t
}

function leadProblem(lead: BaserowRow | null, research: ResearchIndex | null, phone: string, business: string) {
  const r = findResearch(research, phone, business)
  if (r?.r && r.i) return { problem: r.i + (r.t ? ' — ' + r.t : ''), source: 'Website audit' }
  if (lead) {
    const notes = field(lead, 'notes', 'Notes')
    const m = /(no website[^.]*|website (is )?(down|broken|outdated)[^.]*|outdated[^.]*|copyright[^.]*|ssl[^.]*|no instagram[^.]*|not active on (instagram|social)[^.]*|broken[^.]*)/i.exec(notes)
    if (m) return { problem: m[0].trim().charAt(0).toUpperCase() + m[0].trim().slice(1), source: 'Lead notes' }
  }
  if (r?.at && r.at.toLowerCase() === 'low') return { problem: 'Low social media activity on Instagram / Facebook', source: 'Social audit' }
  return { problem: '', source: '' }
}

function isDoNotCall(lead: BaserowRow | null): boolean {
  if (!lead) return false
  return /do not call|bad lead/i.test(selValue(lead.War_Status) + ' ' + selValue(lead.Kelly_Status))
}

function audioSource(row: BaserowRow): { kind: LinkNotification['audioKind']; src: string } {
  let src = recordingSource(row)
  const rawUrl = field(row, 'Recording_URL', 'recording_url')
  // Demo Mode sample audio shipped with the CRM (relative path), same as 45s+ Conversations.
  if (src.kind === 'local' && /^\.\/demo-[\w-]+\.(wav|mp3)$/i.test(rawUrl)) {
    src = { kind: 'audio', src: rawUrl, open: rawUrl }
  }
  if (src.kind === 'drive' || src.kind === 'audio') return { kind: src.kind, src: src.src }
  if (src.kind === 'local') return { kind: 'pending', src: '' }
  return { kind: 'none', src: '' }
}

function driveOpenUrl(row: BaserowRow): string {
  const src = recordingSource(row)
  if (src.kind === 'drive' || src.kind === 'audio') return src.open
  return ''
}

function isNonHumanCall(row: BaserowRow): boolean {
  const token = outcomeToken(row)
  if (/\b(vm|voicemail|non human|ivr|no answer|not answered|busy|failed|registered|loop killed)\b/.test(token)) return true
  const notes = field(row, 'Notes', 'notes')
  if (/guard_disconnect=(non_human|loop)/i.test(notes) && !/transcript\s*:/i.test(notes)) return true
  return classifyCallOutcome(row) !== 'answered'
}

function isTestCall(row: BaserowRow): boolean {
  if (isTestRow(row)) return true
  const p = phone10(callPhone(row))
  if (['3235593526', '7252756856', '7029028053'].includes(p)) return true
  return /\btest\b/i.test(field(row, 'Business_Name', 'business_name'))
}

function smsAgent(items: TextItem[], phone: string): EngagedAgent | null {
  for (const t of items) {
    if (phone10(t.threadPhone) !== phone) continue
    const m = /auto_agent\s*=\s*(war|kelly)/i.exec(t.notes || '')
    if (m) return m[1].toLowerCase() === 'kelly' ? 'Kelly' : 'War'
  }
  return null
}

export function buildLinkNotifications(opts: {
  recordings: BaserowRow[]
  leads: BaserowRow[]
  texts: TextItem[]
  research: ResearchIndex | null
  includeTest?: boolean
}): LinkNotification[] {
  const index: LeadIndex = buildLeadIndex(opts.leads)
  const out: LinkNotification[] = []

  // ---- calls
  const optedOutPhones = new Set<string>()
  for (const row of opts.recordings) {
    if (/\b(opt_out=|dnc=yes)\b/i.test(field(row, 'Notes', 'notes'))) optedOutPhones.add(phone10(callPhone(row)))
  }
  for (const row of opts.recordings) {
    const agent = engagedAgent(row)
    if (!agent) continue
    const test = isTestCall(row)
    if (test && !opts.includeTest) continue
    const notes = field(row, 'Notes', 'notes', 'Summary', 'summary')
    const tag = explicitTag(notes + ' ' + field(row, 'Summary', 'summary'))
    let det: TranscriptDetection = null
    if (tag) {
      det = { kind: tag.kind, quote: '', detectedBy: 'Tagged ' + tag.tag }
    } else {
      if (isNonHumanCall(row)) continue
      det = detectFromTranscript(extractTranscript(notes) || field(row, 'Summary', 'summary'))
    }
    if (!det) continue
    const phone = callPhone(row)
    if (optedOutPhones.has(phone10(phone)) && !tag) continue
    const lead = matchLead(row, index)
    if (isDoNotCall(lead) && !tag) continue
    const business = field(row, 'Business_Name', 'business_name') || (lead ? field(lead, 'business_name', 'Business_Name') : '')
    const prob = leadProblem(lead, opts.research, phone, business)
    const transcript = extractTranscript(notes)
    let quote = det.quote
    if (!quote && tag) {
      const lastCallee = splitTurns(transcript).filter((t) => t.speaker === 'callee').pop()
      quote = lastCallee ? lastCallee.text : 'Flagged by the call outcome tag.'
    }
    out.push({
      id: 'call:' + row.id,
      source: 'call',
      kind: det.kind,
      agent,
      business: business || 'Unknown business',
      contactName: '',
      phone: phone || (lead ? field(lead, 'phone', 'Phone', 'phone_e164') : ''),
      email: lead ? cleanEmail(field(lead, 'email', 'Email')) : '',
      website: lead ? leadWebsite(lead) : '',
      instagram: lead ? leadInstagram(lead) : '',
      timeMs: callTimeMs(row),
      seconds: callDuration(row),
      quote: quote.length > 220 ? quote.slice(0, 217) + '…' : quote,
      detectedBy: det.detectedBy,
      problem: prob.problem,
      problemSource: prob.source,
      driveUrl: driveOpenUrl(row),
      recordingRowId: row.id,
      isTest: test,
      audioKind: audioSource(row).kind,
      audioSrc: audioSource(row).src,
      transcript: transcript.replace(/;\s*twilio_recording=\S+.*$/is, '').trim(),
      summary: field(row, 'Summary', 'summary'),
    })
  }

  // ---- inbound SMS from campaign leads
  const calledPhones = new Set<string>()
  for (const row of opts.recordings) {
    if (engagedAgent(row)) calledPhones.add(phone10(callPhone(row)))
  }
  const leadPhones = new Set<string>()
  for (const l of opts.leads) {
    const p = phone10(field(l, 'phone', 'Phone', 'phone_e164'))
    if (p.length === 10) leadPhones.add(p)
  }
  const byPhone = new Map<string, TextItem[]>()
  for (const t of opts.texts) {
    const p = phone10(t.threadPhone)
    if (!byPhone.has(p)) byPhone.set(p, [])
    ;(byPhone.get(p) as TextItem[]).push(t)
  }
  for (const t of opts.texts) {
    if (t.direction !== 'inbound') continue
    const p = phone10(t.threadPhone)
    if (p.length !== 10) continue
    const thread = byPhone.get(p) ?? []
    const campaignThread = thread.some((m) => /campaign_sms=true|auto_agent=/i.test(m.notes || ''))
    if (!calledPhones.has(p) && !campaignThread) continue
    if (!leadPhones.has(p) && !calledPhones.has(p)) continue
    const body = (t.body || '').trim()
    if (!body || SMS_STOP.test(body) || HARD_NO.test(body)) continue
    if (AUTO_SMS.test(body)) continue
    // Skip if the lead opted out later in the thread.
    if (thread.some((m) => m.direction === 'inbound' && SMS_STOP.test(m.body || ''))) continue
    let kind: RequestKind | null = null
    if (SMS_LINK.test(body)) kind = 'link'
    else if (SMS_CALLBACK.test(body)) kind = 'callback'
    else if (SMS_INFO.test(body)) kind = 'service'
    if (!kind) continue
    const test = ['3235593526', '7252756856', '7029028053'].includes(p)
    if (test && !opts.includeTest) continue
    const lead = index.byPhone.get(p) ?? (t.businessName ? index.byName.get(normName(t.businessName)) ?? null : null)
    if (isDoNotCall(lead) || optedOutPhones.has(p)) continue
    const business = t.businessName || (lead ? field(lead, 'business_name', 'Business_Name') : '') || t.contactName
    const prob = leadProblem(lead, opts.research, t.threadPhone, business)
    out.push({
      id: 'sms:' + t.id,
      source: 'sms',
      kind,
      agent: smsAgent(opts.texts, p),
      business: business || 'Unknown business',
      contactName: t.contactName || '',
      phone: t.threadPhone,
      email: lead ? cleanEmail(field(lead, 'email', 'Email')) : '',
      website: lead ? leadWebsite(lead) : '',
      instagram: lead ? leadInstagram(lead) : '',
      timeMs: smsTimeMs(t.sentAt),
      seconds: null,
      quote: body.length > 220 ? body.slice(0, 217) + '…' : body,
      detectedBy: 'Inbound text from a campaign lead',
      problem: prob.problem,
      problemSource: prob.source,
      driveUrl: '',
      recordingRowId: null,
      isTest: test,
      audioKind: 'none',
      audioSrc: '',
      transcript: '',
      summary: '',
    })
  }

  // One notification per business phone: keep the newest.
  const byKey = new Map<string, LinkNotification>()
  for (const n of out) {
    const key = phone10(n.phone) || n.id
    const prev = byKey.get(key)
    if (!prev || (n.timeMs ?? 0) >= (prev.timeMs ?? 0)) byKey.set(key, n)
  }
  return [...byKey.values()].sort((a, b) => (b.timeMs ?? 0) - (a.timeMs ?? 0))
}

// ------------------------------------------------------------------ "Listen / Call Details" jump
export type EngagedFocus = { recordingRowId: number | null; business: string; phone: string; nonce?: number }

let pendingEngagedFocus: EngagedFocus | null = null

/** Remember which call the bell asked to show (Campaigns may not be mounted yet). */
export function setPendingEngagedFocus(focus: EngagedFocus): void {
  pendingEngagedFocus = focus
}

export function takePendingEngagedFocus(): EngagedFocus | null {
  const f = pendingEngagedFocus
  pendingEngagedFocus = null
  return f
}
