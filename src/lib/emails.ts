import { cleanToken, fetchTable } from './baserow'
import { CONTACTS_EVENT, CONTACTS_KEY } from './contacts'
import type { BaserowRow, CrmData } from '../types'

/**
 * Email tab data. Emails live ONLY in the private Baserow "Emails" table; nothing
 * about Warren's inbox is bundled into this public repo. The table id is looked up
 * by name at runtime with the same database token the CRM already uses.
 */
export const EMAILS_TABLE_NAME = 'Emails'
export const EMAIL_STATE_KEY = 'stu25_email_state_v1'
export const EMAIL_STATE_EVENT = 'stu25-email-state-changed'
export const EMAIL_CONTACTS_KEY = 'stu25_email_contacts_v1'

const BASEROW_ORIGIN = 'https://api.baserow.io'
const GENERIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com',
  'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'aol.com', 'proton.me', 'protonmail.com',
  'comcast.net', 'att.net', 'sbcglobal.net', 'cox.net', 'verizon.net', 'mail.com', 'gmx.com',
  'craigslist.org', 'stu25.com', 'signwell.com', 'google.com',
])

export type EmailNetwork = 'In-Network' | 'Out-of-Network'

export type EmailItem = {
  id: number
  threadId: string
  subject: string
  fromName: string
  fromEmail: string
  toEmail: string
  snippet: string
  receivedAt: string
  direction: 'inbound' | 'outbound'
  network: EmailNetwork
  matchedEntity: string
  status: string
  gmailUrl: string
}

/** Local mirror so taps feel instant and survive a failed Baserow write. */
export type EmailLocalState = {
  status: Record<string, string>
  network: Record<string, EmailNetwork>
}

export const EMPTY_EMAIL_STATE: EmailLocalState = { status: {}, network: {} }

function str(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object' && 'value' in (v as Record<string, unknown>)) return str((v as Record<string, unknown>).value)
  return ''
}

export async function findEmailsTableId(rawToken: string): Promise<number | null> {
  const token = cleanToken(rawToken)
  const response = await fetch(BASEROW_ORIGIN + '/api/database/tables/all-tables/', {
    headers: { Authorization: 'Token ' + token },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow table lookup failed (' + response.status + ').')
  const tables = (await response.json()) as { id: number; name: string }[]
  const hit = Array.isArray(tables)
    ? tables.find((t) => (t.name ?? '').trim().toLowerCase() === EMAILS_TABLE_NAME.toLowerCase())
    : undefined
  return hit ? hit.id : null
}

export function toEmailItem(row: BaserowRow): EmailItem {
  const threadId = str(row.Thread_ID)
  const direction = str(row.Direction).toLowerCase() === 'outbound' ? 'outbound' : 'inbound'
  const network = str(row.Network).toLowerCase().startsWith('in') ? 'In-Network' : 'Out-of-Network'
  const url = str(row.Gmail_URL)
  return {
    id: row.id,
    threadId,
    subject: str(row.Subject) || '(no subject)',
    fromName: str(row.From_Name),
    fromEmail: str(row.From_Email).toLowerCase(),
    toEmail: str(row.To_Email).toLowerCase(),
    snippet: str(row.Snippet),
    receivedAt: str(row.Received_At),
    direction,
    network,
    matchedEntity: str(row.Matched_Entity),
    status: str(row.Status).toLowerCase() || 'read',
    gmailUrl: /^https:\/\/mail\.google\.com\//.test(url)
      ? url
      : 'https://mail.google.com/mail/u/0/#inbox/' + encodeURIComponent(threadId),
  }
}

export async function fetchEmails(rawToken: string): Promise<{ tableId: number | null; items: EmailItem[] }> {
  const tableId = await findEmailsTableId(rawToken)
  if (!tableId) return { tableId: null, items: [] }
  const rows = await fetchTable(rawToken, tableId)
  const items = rows.map(toEmailItem).filter((item) => item.threadId)
  items.sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''))
  return { tableId, items }
}

export async function patchEmailRow(
  rawToken: string,
  tableId: number,
  rowId: number,
  patch: Partial<Record<'Status' | 'Network' | 'Matched_Entity', string>>,
): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/' + rowId + '/?user_field_names=true',
    {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow update failed (' + response.status + ').')
}

export function readEmailState(): EmailLocalState {
  try {
    const parsed = JSON.parse(localStorage.getItem(EMAIL_STATE_KEY) ?? '{}') as Partial<EmailLocalState>
    return {
      status: parsed && typeof parsed.status === 'object' && parsed.status ? parsed.status : {},
      network: parsed && typeof parsed.network === 'object' && parsed.network ? parsed.network : {},
    }
  } catch {
    return { status: {}, network: {} }
  }
}

export function writeEmailState(state: EmailLocalState): void {
  try {
    localStorage.setItem(EMAIL_STATE_KEY, JSON.stringify(state))
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event(EMAIL_STATE_EVENT))
  } catch {
    // ignore
  }
}

/** The other party on the thread (who Warren hears from / wrote to). */
export function counterpartyEmails(item: EmailItem): string[] {
  const all = (item.fromEmail + ',' + item.toEmail)
    .split(/[,;\s]+/)
    .map((e) => e.replace(/^'+|'+$/g, '').trim().toLowerCase())
    .filter((e) => e.includes('@'))
  const external = all.filter((e) => !e.endsWith('@stu25.com'))
  if (item.direction === 'outbound') {
    const to = item.toEmail.split(/[,;\s]+/).filter((e) => e.includes('@') && !e.endsWith('@stu25.com'))
    if (to.length) return Array.from(new Set(to))
  }
  if (item.direction === 'inbound' && item.fromEmail && !item.fromEmail.endsWith('@stu25.com')) {
    return [item.fromEmail]
  }
  return Array.from(new Set(external))
}

export function displaySender(item: EmailItem): { name: string; email: string } {
  const email = counterpartyEmails(item)[0] ?? item.fromEmail
  let name = item.direction === 'inbound' ? item.fromName : ''
  if (!name && item.matchedEntity) name = item.matchedEntity
  if (!name) name = email ? email.split('@')[0] : 'Unknown sender'
  return { name, email }
}

// ---------- Contacts cross-check ----------

export type ContactEmailIndex = { emails: Map<string, string>; domains: Map<string, string> }

function addEmail(index: ContactEmailIndex, email: string, label: string) {
  const e = email.trim().toLowerCase()
  if (!e.includes('@')) return
  if (!index.emails.has(e)) index.emails.set(e, label)
  const d = e.split('@')[1]
  if (d && !GENERIC_DOMAINS.has(d) && !index.domains.has(d)) index.domains.set(d, label)
}

function addDomainFromUrl(index: ContactEmailIndex, url: string, label: string) {
  const m = /(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i.exec(url ?? '')
  const d = m ? m[1].toLowerCase() : ''
  if (d && !GENERIC_DOMAINS.has(d) && !index.domains.has(d)) index.domains.set(d, label)
}

/**
 * Emails saved on Contacts (stu25_contacts_v1, any "email" field or "email:<addr>" key)
 * plus emails saved by "+ Move to In-Network" (stu25_email_contacts_v1), plus the
 * CRM lead / booking / SignWell emails and business website domains.
 */
export function buildContactEmailIndex(data: CrmData | null): ContactEmailIndex {
  const index: ContactEmailIndex = { emails: new Map(), domains: new Map() }
  const scan = (key: string) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown
      if (!parsed || typeof parsed !== 'object') return
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (k.startsWith('email:')) addEmail(index, k.slice(6), '')
        if (!v || typeof v !== 'object') continue
        const obj = v as Record<string, unknown>
        const label = str(obj.business) || str(obj.name)
        for (const field of ['email', 'emailAddress', 'emails']) {
          const val = obj[field]
          if (typeof val === 'string') for (const e of val.split(/[,;\s]+/)) addEmail(index, e, label)
          if (Array.isArray(val)) for (const e of val) if (typeof e === 'string') addEmail(index, e, label)
        }
      }
    } catch {
      // ignore corrupt storage
    }
  }
  scan(CONTACTS_KEY)
  scan(EMAIL_CONTACTS_KEY)
  if (data) {
    for (const r of data.leads) {
      const label = str(r.business_name)
      for (const e of str(r.email).split(/[,;\s]+/)) addEmail(index, e, label)
      addDomainFromUrl(index, str(r.website), label)
      addDomainFromUrl(index, str(r.website_url), label)
    }
    for (const r of data.bookings) {
      const label = str(r.Business_Name) || str(r.Caller_Name)
      for (const e of str(r.Email).split(/[,;\s]+/)) addEmail(index, e, label)
    }
    for (const r of data.documents) {
      const label = str(r.Recipient_Name)
      for (const e of str(r.Recipient_Email).split(/[,;\s]+/)) addEmail(index, e, label)
    }
  }
  // Fill labels for email-only contact keys with the address itself.
  for (const [e, label] of index.emails) if (!label) index.emails.set(e, e)
  return index
}

export function contactMatch(item: EmailItem, index: ContactEmailIndex): string {
  for (const e of counterpartyEmails(item)) {
    const hit = index.emails.get(e)
    if (hit) return hit
    const d = e.split('@')[1] ?? ''
    if (d && !GENERIC_DOMAINS.has(d)) {
      const dh = index.domains.get(d)
      if (dh) return dh
    }
  }
  return ''
}

export function effectiveNetwork(
  item: EmailItem,
  state: EmailLocalState,
  index: ContactEmailIndex,
): { network: EmailNetwork; matched: string } {
  const local = state.network[item.threadId]
  const contact = contactMatch(item, index)
  if (item.network === 'In-Network' || local === 'In-Network' || contact) {
    return { network: 'In-Network', matched: item.matchedEntity || contact }
  }
  return { network: 'Out-of-Network', matched: '' }
}

export function effectiveStatus(item: EmailItem, state: EmailLocalState): string {
  return (state.status[item.threadId] ?? item.status ?? '').toLowerCase()
}

export function isReadEmail(item: EmailItem, state: EmailLocalState): boolean {
  const s = effectiveStatus(item, state)
  return s === 'read' || s === 'archived'
}

/** Save a moved sender into Contacts so future emails from them stay In-Network. */
export function saveEmailContact(email: string, name: string, business: string): void {
  const e = email.trim().toLowerCase()
  if (!e.includes('@')) return
  const entry = {
    email: e,
    name: name || e,
    business: business || '',
    relationship: 'Email contact',
    notes: 'Moved to In-Network from the Email tab',
    updatedAt: new Date().toISOString(),
    custom: true,
  }
  for (const key of [EMAIL_CONTACTS_KEY]) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
      const map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      map['email:' + e] = entry
      localStorage.setItem(key, JSON.stringify(map))
    } catch {
      // ignore
    }
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '{}') as Record<string, unknown>
    const map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    // If a saved contact already has this email, leave it. Otherwise add an email-keyed entry.
    const exists = Object.entries(map).some(([k, v]) => {
      if (k === 'email:' + e) return true
      return !!v && typeof v === 'object' && str((v as Record<string, unknown>).email).toLowerCase() === e
    })
    if (!exists) {
      // 'name:' prefix keeps Contacts from showing the key as a phone number.
      map['name:email:' + e] = { ...entry, phone: 'name:email:' + e, phoneRaw: '' }
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(map))
    }
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new Event(CONTACTS_EVENT))
    window.dispatchEvent(new Event(EMAIL_STATE_EVENT))
  } catch {
    // ignore
  }
}

export function formatEmailTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const diff = Date.now() - d.getTime()
  const min = Math.round(diff / 60000)
  if (min >= 0 && min < 60) return min <= 1 ? 'Just now' : min + 'm ago'
  const hr = Math.round(min / 60)
  if (hr < 24) return hr + 'h ago'
  const day = Math.round(hr / 24)
  if (day < 7) return day + 'd ago'
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d) + ' PT'
}
