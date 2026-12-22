import { isInboundCall, type ContactMap } from './contacts'
import { field, isTestRow } from './fields'
import { formatPhone, normalizePhone, timeOf, type TextItem } from './texts'
import type { BaserowRow } from '../types'

export type AutoAgent = 'Kelly' | 'War'

export type AutoReplyStatus = 'active' | 'paused' | 'opted_out'

export type AutoReplyThread = {
  phone: string
  displayName: string
  businessName: string
  contactName: string
  agent: AutoAgent
  status: AutoReplyStatus
  paused: boolean
  optedOut: boolean
  messages: TextItem[]
  last: TextItem
  latestRow: TextItem
  autoReplyCount: number
  inboundCount: number
  matchedCallAgent: AutoAgent | null
  isTest: boolean
}

const AUTO_AGENT_RE = /\bauto_agent\s*=\s*(kelly|war)\b/i
const CAMPAIGN_SMS_RE = /\bcampaign_sms\s*=\s*true\b/i
const PAUSED_FLAG_RE = /\bauto_reply_paused\s*=\s*(true|false)\b/gi

const OPT_OUT_KEYWORDS =
  /^\s*(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|opt\s*out|optout)\b[\s.!]*$/i
const OPT_OUT_PHRASES =
  /\b(wrong\s+(number|person)|remove\s+me|take\s+me\s+off|do\s*n[o\u2019']?t\s+(text|contact|message|call)|stop\s+(texting|messaging|contacting|calling)|leave\s+me\s+alone|unsubscribe|lose\s+my\s+number|quit\s+texting|opt\s*out)\b/i
const FOOTER_LINE =
  /^\s*(please\s+)?(reply|text|txt|respond( with)?|send)\s+\W*stop\b.*$|^.*\b(you may|you can)\s+(reply|respond|text).*\bstop\b.*$|^\s*(reply|text)\s+(help|stop).*$|\bto\s+(unsubscribe|opt[\s-]*out|stop receiving)\b.*$/i

export function extractAutoAgent(notes: string): AutoAgent | null {
  const m = (notes || '').match(AUTO_AGENT_RE)
  if (!m) return null
  return m[1].toLowerCase() === 'kelly' ? 'Kelly' : 'War'
}

export function isCampaignSmsRow(item: TextItem): boolean {
  const n = item.rawNotes ?? item.notes ?? ''
  return Boolean(extractAutoAgent(n) || CAMPAIGN_SMS_RE.test(n))
}

export function extractAutoReplyPaused(notes: string): boolean | null {
  const src = notes || ''
  let last: boolean | null = null
  for (const m of src.matchAll(PAUSED_FLAG_RE)) {
    last = m[1].toLowerCase() === 'true'
  }
  return last
}

/**
 * Update or append auto_reply_paused=true|false in a Baserow Text Messages Notes field,
 * preserving all existing notes and any [[mms-media]] markers.
 */
export function upsertAutoReplyPausedNote(existingNotes: string, paused: boolean): string {
  const flag = 'auto_reply_paused=' + (paused ? 'true' : 'false')
  const trimmed = (existingNotes || '').trim()
  if (!trimmed) return flag
  if (/\bauto_reply_paused\s*=\s*(true|false)\b/i.test(trimmed)) {
    return trimmed.replace(/\bauto_reply_paused\s*=\s*(true|false)\b/gi, flag)
  }
  return trimmed + '; ' + flag
}

function stripComplianceFooters(body: string): string {
  return (body || '')
    .split(/\r?\n/)
    .filter((line) => !FOOTER_LINE.test(line))
    .join('\n')
    .trim()
}

export function isOptOutMessage(body: string): boolean {
  const clean = stripComplianceFooters(body)
  if (!clean) return false
  return OPT_OUT_KEYWORDS.test(clean) || OPT_OUT_PHRASES.test(clean)
}

export function isThreadOptedOut(messages: TextItem[]): boolean {
  for (const m of messages) {
    if (/\bopted_out\s*=\s*true\b/i.test(m.rawNotes ?? m.notes ?? '')) return true
    if (m.direction === 'inbound' && isOptOutMessage(m.body)) return true
  }
  return false
}

export function isThreadPaused(messages: TextItem[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const val = extractAutoReplyPaused(messages[i].rawNotes ?? messages[i].notes ?? '')
    if (val !== null) return val
  }
  return false
}

type OutboundCallMatch = {
  agent: AutoAgent
  businessName: string
  timestamp: number
  isTest: boolean
}

function indexOutboundCampaignCalls(allRecordings: BaserowRow[]): Map<string, OutboundCallMatch> {
  const map = new Map<string, OutboundCallMatch>()
  for (const row of allRecordings) {
    if (isInboundCall(row)) continue
    const rawAgent = field(row, 'Agent', 'agent').trim().toLowerCase()
    const agent: AutoAgent | null =
      rawAgent.includes('kelly') ? 'Kelly' : rawAgent.includes('war') ? 'War' : null
    if (!agent) continue
    const rawPhone = field(row, 'Caller_Phone', 'caller_phone', 'Phone', 'phone')
    const phone = normalizePhone(rawPhone)
    if (!phone || phone.replace(/\D/g, '').length < 10) continue
    const ts = timeOf(field(row, 'Timestamp', 'timestamp', 'Recorded_At', 'recorded_at'))
    const prev = map.get(phone)
    if (!prev || ts >= prev.timestamp) {
      map.set(phone, {
        agent,
        businessName: field(row, 'Business_Name', 'business_name'),
        timestamp: ts,
        isTest: isTestRow(row),
      })
    }
  }
  return map
}

export function buildAutoReplyThreads(
  textMessages: TextItem[],
  allRecordings: BaserowRow[],
  contacts: ContactMap = {},
  hideTest = false,
): AutoReplyThread[] {
  const callIndex = indexOutboundCampaignCalls(allRecordings)
  const grouped = new Map<string, TextItem[]>()

  for (const item of textMessages) {
    const phone = normalizePhone(item.threadPhone)
    if (!phone) continue
    const list = grouped.get(phone) ?? []
    list.push(item)
    grouped.set(phone, list)
  }

  const threads: AutoReplyThread[] = []

  for (const [phone, messages] of grouped) {
    messages.sort((a, b) => timeOf(a.sentAt) - timeOf(b.sentAt) || a.id - b.id)

    const hasAutoTag = messages.some(isCampaignSmsRow)
    const hasInbound = messages.some((m) => m.direction === 'inbound')
    const callMatch = callIndex.get(phone) ?? null

    // Include if tagged with auto_agent/campaign_sms OR inbound SMS from a War/Kelly outbound campaign lead
    if (!hasAutoTag && !(hasInbound && callMatch)) continue

    const isTest = Boolean(callMatch?.isTest)
    if (hideTest && isTest && !hasAutoTag) continue

    let taggedAgent: AutoAgent | null = null
    let businessName = ''
    let contactName = ''
    let autoReplyCount = 0
    let inboundCount = 0

    for (const m of messages) {
      if (m.direction === 'inbound') inboundCount += 1
      if (m.direction === 'outbound' && isCampaignSmsRow(m)) autoReplyCount += 1
      const a = extractAutoAgent(m.rawNotes ?? m.notes ?? '')
      if (a) taggedAgent = a
      if (m.businessName) businessName = m.businessName
      if (m.contactName) contactName = m.contactName
    }

    const contactEntry = contacts[phone]
    if (!businessName && contactEntry?.business) businessName = contactEntry.business
    if (!businessName && callMatch?.businessName) businessName = callMatch.businessName
    if (!contactName && contactEntry?.name) contactName = contactEntry.name

    const displayName = businessName || contactName || formatPhone(phone)
    const agent: AutoAgent = taggedAgent ?? callMatch?.agent ?? 'War'
    const optedOut = isThreadOptedOut(messages)
    const paused = isThreadPaused(messages)
    const status: AutoReplyStatus = optedOut ? 'opted_out' : paused ? 'paused' : 'active'
    const last = messages[messages.length - 1]

    threads.push({
      phone,
      displayName,
      businessName,
      contactName,
      agent,
      status,
      paused,
      optedOut,
      messages,
      last,
      latestRow: last,
      autoReplyCount,
      inboundCount,
      matchedCallAgent: callMatch?.agent ?? null,
      isTest,
    })
  }

  threads.sort((a, b) => timeOf(b.last.sentAt) - timeOf(a.last.sentAt) || b.last.id - a.last.id)
  return threads
}
