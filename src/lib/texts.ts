import { cleanToken, fetchTable } from './baserow'
import type { BaserowRow } from '../types'
import { extractTextMedia, stripMediaMarkers, type TextMedia } from './textMedia'

export type { TextMedia } from './textMedia'

/**
 * Texts tab data. Google Voice (323) 559-3526 text messages live ONLY in the private
 * Baserow "Text Messages" table; nothing about Warren's texts is bundled into this
 * public repo. The table id is looked up by name at runtime with the CRM's database token.
 */
export const TEXTS_TABLE_NAME = 'Text Messages'
/** Private Baserow Text Messages table (Stu 25 CRM database 902376). */
export const TEXTS_TABLE_ID = 1399328
export const TEXT_STATE_KEY = 'stu25_text_state_v1'
export const TEXT_STATE_EVENT = 'stu25-text-state-changed'

const BASEROW_ORIGIN = 'https://api.baserow.io'

export type TextItem = {
  id: number
  messageId: string
  threadPhone: string
  contactName: string
  businessName: string
  direction: 'inbound' | 'outbound'
  body: string
  sentAt: string
  status: string
  source: string
  notes: string
  /** Original Notes value from Baserow (preserving any [[mms-media]] markers for safe PATCHes). */
  rawNotes?: string
  /** MMS image attachments (empty for plain texts). */
  media: TextMedia[]
}

export type TextThread = {
  phone: string
  contactName: string
  businessName: string
  messages: TextItem[]
  last: TextItem
  unread: number
}

/** Local mirror of read/unread choices so taps feel instant and survive a failed Baserow write. */
export type TextLocalState = { status: Record<string, string> }
export const EMPTY_TEXT_STATE: TextLocalState = { status: {} }

function str(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object' && 'value' in (v as Record<string, unknown>)) return str((v as Record<string, unknown>).value)
  return ''
}

export function normalizePhone(raw: string): string {
  const d = (raw || '').replace(/\D/g, '')
  if (!d) return (raw || '').trim()
  if (d.length === 10) return '+1' + d
  if (d.length === 11 && d.startsWith('1')) return '+' + d
  return '+' + d
}

export function formatPhone(phone: string): string {
  const d = (phone || '').replace(/\D/g, '')
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d
  if (ten.length === 10) return '(' + ten.slice(0, 3) + ') ' + ten.slice(3, 6) + '-' + ten.slice(6)
  return phone
}

export async function findTextsTableId(rawToken: string): Promise<number | null> {
  const token = cleanToken(rawToken)
  const response = await fetch(BASEROW_ORIGIN + '/api/database/tables/all-tables/', {
    headers: { Authorization: 'Token ' + token },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow table lookup failed (' + response.status + ').')
  const tables = (await response.json()) as { id: number; name: string }[]
  const hit = Array.isArray(tables)
    ? tables.find((t) => (t.name ?? '').trim().toLowerCase() === TEXTS_TABLE_NAME.toLowerCase())
    : undefined
  return hit ? hit.id : null
}

export function toTextItem(row: BaserowRow): TextItem {
  const direction = str(row.Direction).toLowerCase().startsWith('out') ? 'outbound' : 'inbound'
  const status = str(row.Status).toLowerCase() || (direction === 'outbound' ? 'read' : 'unread')
  return {
    id: row.id,
    messageId: str(row.Message_ID) || 'row-' + row.id,
    threadPhone: normalizePhone(str(row.Thread_Phone)),
    contactName: str(row.Contact_Name),
    businessName: str(row.Business_Name),
    direction,
    body: typeof row.Body === 'string' ? row.Body.replace(/\r\n/g, '\n').trim() : str(row.Body),
    sentAt: str(row.Sent_At),
    status,
    source: str(row.Source),
    notes: stripMediaMarkers(str(row.Notes)),
    rawNotes: str(row.Notes),
    media: extractTextMedia(row),
  }
}

export async function fetchTexts(rawToken: string): Promise<{ tableId: number | null; items: TextItem[] }> {
  // Use the known table id 1399328 directly; fall back to a by-name lookup if it is gone.
  let tableId: number | null = TEXTS_TABLE_ID
  let rows: BaserowRow[]
  try {
    rows = await fetchTable(rawToken, tableId)
  } catch (directError) {
    tableId = await findTextsTableId(rawToken)
    if (!tableId) {
      if (directError instanceof Error && /rejected this token|Could not reach/.test(directError.message)) throw directError
      return { tableId: null, items: [] }
    }
    rows = await fetchTable(rawToken, tableId)
  }
  const items = rows.map(toTextItem).filter((item) => item.threadPhone)
  items.sort((a, b) => timeOf(a.sentAt) - timeOf(b.sentAt) || a.id - b.id)
  return { tableId, items }
}

export async function patchTextStatus(rawToken: string, tableId: number, rowIds: number[], status: 'Read' | 'Unread'): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  for (let i = 0; i < rowIds.length; i += 100) {
    const items = rowIds.slice(i, i + 100).map((id) => ({ id, Status: status }))
    const response = await fetch(
      BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/batch/?user_field_names=true',
      {
        method: 'PATCH',
        headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
        cache: 'no-store',
      },
    )
    if (!response.ok) throw new Error('Baserow update failed (' + response.status + ').')
  }
}

export async function patchTextNotes(rawToken: string, tableId: number, rowId: number, notes: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/' + rowId + '/?user_field_names=true',
    {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Notes: notes }),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow update failed (' + response.status + ').')
}

export function readTextState(): TextLocalState {
  try {
    const parsed = JSON.parse(localStorage.getItem(TEXT_STATE_KEY) ?? '{}') as Partial<TextLocalState>
    return { status: parsed && typeof parsed.status === 'object' && parsed.status ? parsed.status : {} }
  } catch {
    return { status: {} }
  }
}

export function writeTextState(state: TextLocalState): void {
  try {
    localStorage.setItem(TEXT_STATE_KEY, JSON.stringify(state))
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event(TEXT_STATE_EVENT))
  } catch {
    // ignore
  }
}

export function effectiveStatus(item: TextItem, state: TextLocalState): string {
  return (state.status[item.messageId] ?? item.status).toLowerCase()
}

/** Only inbound texts count as unread. */
export function isUnreadText(item: TextItem, state: TextLocalState): boolean {
  return item.direction === 'inbound' && effectiveStatus(item, state) !== 'read'
}

export function countUnreadTexts(items: TextItem[], state: TextLocalState): number {
  return items.filter((i) => isUnreadText(i, state)).length
}

export function timeOf(iso: string): number {
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? 0 : t
}

export function groupThreads(items: TextItem[], state: TextLocalState): TextThread[] {
  const map = new Map<string, TextItem[]>()
  for (const item of items) {
    const arr = map.get(item.threadPhone) ?? []
    arr.push(item)
    map.set(item.threadPhone, arr)
  }
  const threads: TextThread[] = []
  for (const [phone, messages] of map) {
    messages.sort((a, b) => timeOf(a.sentAt) - timeOf(b.sentAt) || a.id - b.id)
    let contactName = ''
    let businessName = ''
    for (let i = messages.length - 1; i >= 0; i--) {
      if (!contactName && messages[i].contactName) contactName = messages[i].contactName
      if (!businessName && messages[i].businessName) businessName = messages[i].businessName
    }
    threads.push({
      phone,
      contactName,
      businessName,
      messages,
      last: messages[messages.length - 1],
      unread: messages.filter((m) => isUnreadText(m, state)).length,
    })
  }
  threads.sort((a, b) => timeOf(b.last.sentAt) - timeOf(a.last.sentAt))
  return threads
}

export function threadTitle(thread: TextThread): string {
  return thread.businessName || thread.contactName || formatPhone(thread.phone)
}

export function formatTextTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const now = new Date()
  const sameDay = d.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' }) === now.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' })
  if (sameDay) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(d)
  }
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }).format(d)
}

export function formatBubbleTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d) + ' PT'
  )
}

/* ------------------------------------------------------------------------------------------
 * In-CRM sending. Send in the CRM writes an outbound row with Status "Outbox_Pending" and
 * Source "crm_outbox" to the private Text Messages table; the outbox sender picks it up and
 * texts it from Google Voice (323) 559-3526, then updates Status to Sent / Failed / Blocked.
 * ---------------------------------------------------------------------------------------- */

export const CRM_FROM_NUMBER = '(323) 559-3526'
/** WAR-119: marks a human-typed CRM reply. Never contains auto_reply_paused, so auto-replies stay as they are. */
export const MANUAL_CRM_REPLY_NOTE =
  'manual_crm_reply=true; Queued manually from Stu 25 CRM for Google Voice (323) 559-3526'

export type OutboundTextInput = {
  threadPhone: string
  contactName: string
  businessName: string
  body: string
}

export function newCrmMessageId(): string {
  return `crm-sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export async function createOutboundText(
  rawToken: string,
  tableId: number,
  input: OutboundTextInput,
  messageId = newCrmMessageId(),
): Promise<TextItem> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const payload = {
    Message_ID: messageId,
    Thread_Phone: normalizePhone(input.threadPhone),
    Contact_Name: input.contactName || '',
    Business_Name: input.businessName || '',
    Direction: 'outbound',
    Body: input.body.trim(),
    Sent_At: new Date().toISOString(),
    Status: 'Outbox_Pending',
    Source: 'crm_outbox',
    Notes: MANUAL_CRM_REPLY_NOTE,
  }
  const response = await fetch(BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/?user_field_names=true', {
    method: 'POST',
    headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow could not queue this text (' + response.status + ').')
  return toTextItem((await response.json()) as BaserowRow)
}

export type SendBadge = { label: string; tone: 'pending' | 'sent' | 'failed' } | null

/** Delivery badge for an outbound bubble. Inbound texts get none. */
export function sendBadge(msg: TextItem, sending = false): SendBadge {
  if (msg.direction !== 'outbound') return null
  const s = (msg.status || '').toLowerCase()
  if (sending) return { label: 'Sending…', tone: 'pending' }
  if (s === 'blocked') return { label: 'Blocked', tone: 'failed' }
  if (s.includes('fail') || s.includes('error') || s === 'undelivered') return { label: 'Failed', tone: 'failed' }
  if (s === 'outbox_pending' || s === 'pending' || s === 'queued' || s === 'sending') return { label: 'Queued', tone: 'pending' }
  if (msg.source === 'crm_outbox' || s === 'sent' || s === 'delivered' || s === 'outbox_sent') return { label: 'Sent', tone: 'sent' }
  return null
}

/** Fictional sample conversations for Demo Mode only (555-01xx numbers). Nothing real is bundled. */
export function buildDemoTexts(now = Date.now()): TextItem[] {
  const ago = (mins: number) => new Date(now - mins * 60000).toISOString()
  const mk = (
    id: number,
    phone: string,
    contactName: string,
    businessName: string,
    direction: 'inbound' | 'outbound',
    body: string,
    mins: number,
    status: string,
    notes = '',
  ): TextItem => ({
    id,
    messageId: 'demo-text-' + id,
    threadPhone: normalizePhone(phone),
    contactName,
    businessName,
    direction,
    body,
    sentAt: ago(mins),
    status,
    source: direction === 'outbound' ? 'crm_outbox' : 'google_voice',
    notes,
    rawNotes: notes,
    media: [],
  })
  return [
    mk(1, '(555) 010-1001', 'Sample Owner', 'DEMO Sample Cafe North', 'inbound', 'Hey got a missed call from this number — who is this?', 42, 'read'),
    mk(2, '(555) 010-1001', 'Sample Owner', 'DEMO Sample Cafe North', 'outbound', 'Hey! This is Kelly with Stu 25 in Vegas. We help local spots grow with short-form reels and video — open to a quick 10-min chat with Warren this week?', 40, 'sent', 'auto_agent=Kelly; campaign_sms=true; reply_to_row=1'),
    mk(3, '(555) 010-1001', 'Sample Owner', 'DEMO Sample Cafe North', 'inbound', 'Sure, what days work for Warren?', 18, 'unread'),
    mk(4, '(555) 010-1001', 'Sample Owner', 'DEMO Sample Cafe North', 'outbound', 'Awesome! Warren has slots tomorrow afternoon or Thursday morning — grab any time that fits here: https://calendly.com/stu25', 16, 'outbox_pending', 'auto_agent=Kelly; campaign_sms=true; reply_to_row=3'),
    mk(5, '(555) 010-1002', 'Alex Rivera', 'DEMO Desert Sample Auto', 'inbound', 'Just saw your voicemail about our website. What do you guys do?', 95, 'read'),
    mk(6, '(555) 010-1002', 'Alex Rivera', 'DEMO Desert Sample Auto', 'outbound', 'Hey Alex, this is War with Stu 25. Noticed your current site looks a bit dated on mobile — we build fast modern sites for Vegas shops. Want to hop on a quick call with Warren?', 92, 'sent', 'auto_agent=War; campaign_sms=true; reply_to_row=5'),
    mk(8, '(555) 010-1003', 'Sample Owner', 'DEMO Sample Auto Detail', 'inbound', 'Can you send me the link to the website preview?', 8, 'unread', 'auto_agent=Kelly; campaign_sms=true'),
    mk(7, '(555) 010-2001', 'Demo Customer', 'DEMO Sample Booking', 'outbound', 'Thanks for booking! See you tomorrow at 10 AM.', 30, 'outbox_pending'),
  ]
}
