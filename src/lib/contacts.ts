import { field, isTestRow } from './fields'
import type { BaserowRow, CrmData } from '../types'

export const CONTACTS_KEY = 'stu25_contacts_v1'
export const CONTACTS_EVENT = 'stu25-contacts-changed'

export type Contact = {
  /** Normalized phone key (last 10 digits), or "name:<lowercase name>" when there is no phone. */
  phone: string
  /** Phone as originally seen, for display / tel: links. */
  phoneRaw: string
  name: string
  business: string
  relationship: string
  notes: string
  updatedAt: string
  /** Manually added or edited by Warren (vs auto-surfaced from CRM rows). */
  custom: boolean
  /** The saved caller name was explicitly cleared inline. */
  clearedName?: boolean
}

export type ContactMap = Record<string, Contact>

/** Last 10 digits (drops a leading US "1"). Returns '' when there are fewer than 7 digits. */
export function normalizePhone(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length < 7) return ''
  return digits.length >= 10 ? digits.slice(-10) : digits
}

export function formatPhone(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (ten.length === 10) return '(' + ten.slice(0, 3) + ') ' + ten.slice(3, 6) + '-' + ten.slice(6)
  return (phone ?? '').trim()
}

export function smsHref(phone: string): string | null {
  const digits = (phone ?? '').replace(/[^\d+]/g, '')
  if (digits.replace(/\D/g, '').length < 7) return null
  return 'sms:' + digits
}

function cleanContact(key: string, raw: unknown): Contact | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    phone: key,
    phoneRaw: str(obj.phoneRaw) || (key.startsWith('name:') ? '' : key),
    name: str(obj.name),
    business: str(obj.business),
    relationship: str(obj.relationship),
    notes: str(obj.notes),
    updatedAt: str(obj.updatedAt),
    custom: obj.custom !== false,
    clearedName: obj.clearedName === true,
  }
}

export function readContacts(): ContactMap {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: ContactMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const contact = cleanContact(key, value)
      // Entries without a name are "forgotten" overrides (deleted contacts) and are skipped,
      // unless the name was explicitly cleared inline (clearedName), which hides the row's own name.
      if (contact && (contact.name.trim() || contact.clearedName)) out[key] = contact
    }
    return out
  } catch {
    return {}
  }
}

function readRawContacts(): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    // Ignore corrupt storage.
  }
  return {}
}

function writeRawContacts(map: Record<string, unknown>): void {
  try {
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(map))
  } catch {
    // Storage full / blocked: keep going with in-memory state.
  }
  try {
    window.dispatchEvent(new Event(CONTACTS_EVENT))
  } catch {
    // Ignore.
  }
}

export function saveContact(contact: Contact): ContactMap {
  const raw = readRawContacts()
  raw[contact.phone] = { ...contact, custom: true, updatedAt: new Date().toISOString() }
  writeRawContacts(raw)
  return readContacts()
}

/**
 * Remove a saved contact. If the same phone also appears in CRM rows, keep a
 * nameless tombstone so the auto-surfaced copy does not pop straight back.
 */
export function deleteContact(key: string, keepTombstone: boolean): ContactMap {
  const raw = readRawContacts()
  if (keepTombstone) {
    raw[key] = { phone: key, name: '', deleted: true, updatedAt: new Date().toISOString() }
  } else {
    delete raw[key]
  }
  writeRawContacts(raw)
  return readContacts()
}

export type BusinessTable = 'leads' | 'bookings' | 'callbacks' | 'recordings'

/** Row key for business-name overrides, e.g. "leads:12". */
export function businessRowKey(table: BusinessTable, rowId: number): string {
  return table + ':' + rowId
}

/** Contact-store key for a row: normalized phone, or a row key when the row has no usable phone. */
export function contactBusinessKeyFor(table: BusinessTable, rowId: number, phone: string): string {
  return normalizePhone(phone) || businessRowKey(table, rowId)
}

/** Business name saved on the phone-linked contact, or '' when none. */
export function contactBusinessFor(contacts: ContactMap, phone: string): string {
  const key = normalizePhone(phone)
  if (!key) return ''
  return contacts[key]?.business?.trim() ?? ''
}

/**
 * Save a corrected business name on the phone-linked contact (stu25_contacts_v1).
 * A contact that has no name yet takes the business as its name so the entry is
 * kept (nameless entries are treated as deleted contacts).
 */
/** Business saved for a contact key, read from raw storage (entries with no name count too). */
export function rawContactBusiness(key: string): string {
  const entry = readRawContacts()[key] as Record<string, unknown> | undefined
  return entry && typeof entry.business === 'string' ? entry.business.trim() : ''
}

/**
 * Save a corrected business name on the phone-linked contact (stu25_contacts_v1)
 * without changing the contact's saved caller name. A contact that does not exist
 * yet is stored with an empty name; such business-only entries are read by
 * business lookups but never treated as a saved caller name.
 */
export function saveContactBusiness(key: string, phoneRaw: string, business: string): void {
  const raw = readRawContacts()
  const prev = raw[key] as Record<string, unknown> | undefined
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const deleted = Boolean(prev && prev.deleted === true)
  raw[key] = {
    phone: key,
    phoneRaw: str(prev?.phoneRaw) || phoneRaw,
    name: deleted ? '' : str(prev?.name),
    business,
    relationship: str(prev?.relationship),
    notes: str(prev?.notes),
    updatedAt: new Date().toISOString(),
    custom: prev ? prev.custom !== false : true,
    ...(deleted ? { deleted: true } : {}),
    ...(prev && prev.clearedName === true && !str(prev?.name).trim() ? { clearedName: true } : {}),
  }
  writeRawContacts(raw)
}

/** Business names saved on contacts, keyed like contacts (includes business-only entries). */
export function readContactBusinesses(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(readRawContacts())) {
    const b = value && typeof value === 'object' ? (value as Record<string, unknown>).business : ''
    if (typeof b === 'string' && b.trim()) out[key] = b.trim()
  }
  return out
}

/** Contact name saved for a phone number, or '' when none. */
export function contactNameFor(contacts: ContactMap, phone: string): string {
  const key = normalizePhone(phone)
  if (!key) return ''
  return contacts[key]?.name?.trim() ?? ''
}

export function rowPhone(row: BaserowRow): string {
  return field(row, 'Phone', 'phone', 'Caller_Phone', 'caller_phone', 'phone_e164', 'Recipient_Phone')
}

export type DerivedContact = Contact & {
  calls: number
  lastCall: string
  lastCallMs: number | null
  isTest: boolean
  saved: boolean
  sources: string[]
}

function parseTime(raw: string): number | null {
  if (!raw) return null
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw
  const t = new Date(normalized).getTime()
  return Number.isNaN(t) ? null : t
}

function isGenericName(name: string): boolean {
  return !name || /^(unknown|unknown caller|unnamed|inbound call|outbound call|call)\b/i.test(name.trim())
}

/** Caller name written into call Notes as "caller=..." (inbound calls often store it there). */
export function callerFromNotes(raw: string): string {
  const m = raw.match(/(?:^|[;|\n]\s*)caller(?:_name)?\s*=\s*([^;|\n]+)/i)
  const value = m ? m[1].trim() : ''
  return /\bRE[0-9a-f]{6,}\b|\/workspace\//i.test(value) ? '' : value
}

export function isInboundCall(row: BaserowRow): boolean {
  const direction = field(row, 'Direction', 'direction').toLowerCase()
  if (direction) return direction.includes('inbound') || direction === 'in'
  // No Direction stored: inbound rooms are named "...-in-...".
  return /(^|[-_])in[-_]/i.test(field(row, 'Call_SID', 'call_sid'))
}

type Seen = {
  key: string
  phoneRaw: string
  label: string
  business: string
  source: 'Calls' | 'Bookings' | 'Callbacks'
  test: boolean
  timeRaw: string
}

/**
 * Build the Contacts list: saved contacts plus distinct named callers/businesses
 * from Calls, Bookings and Callbacks, merged by normalized phone number.
 */
export function buildContacts(data: CrmData, saved: ContactMap, hideTest: boolean): DerivedContact[] {
  const raw = readRawContacts()
  const seen: Seen[] = []

  const collect = (
    row: BaserowRow,
    source: Seen['source'],
    name: string,
    business: string,
    timeRaw: string,
  ) => {
    const test = isTestRow(row)
    if (hideTest && test) return
    const phoneRaw = rowPhone(row)
    const phoneKey = normalizePhone(phoneRaw)
    const label = !isGenericName(name) ? name : !isGenericName(business) ? business : ''
    const key = phoneKey || (label ? 'name:' + label.toLowerCase() : '')
    if (!key) return
    seen.push({ key, phoneRaw, label, business, source, test, timeRaw })
  }

  for (const row of data.recordings) {
    collect(
      row,
      'Calls',
      field(row, 'Caller_Name', 'caller_name') || callerFromNotes(field(row, 'Notes', 'notes', 'Summary', 'summary')),
      field(row, 'Business_Name', 'business_name'),
      field(row, 'Recorded_At', 'recorded_at', 'Timestamp', 'timestamp'),
    )
  }
  for (const row of data.bookings) {
    collect(
      row,
      'Bookings',
      field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name'),
      field(row, 'Business_Name', 'business_name'),
      field(row, 'Created_At', 'created_at'),
    )
  }
  for (const row of data.callbacks) {
    collect(
      row,
      'Callbacks',
      field(row, 'Caller_Name', 'caller_name'),
      field(row, 'Business_Name', 'business_name'),
      field(row, 'Created_At', 'created_at'),
    )
  }

  const map = new Map<string, DerivedContact>()
  const ensure = (key: string, phoneRaw: string): DerivedContact => {
    let entry = map.get(key)
    if (!entry) {
      entry = {
        phone: key,
        phoneRaw,
        name: '',
        business: '',
        relationship: '',
        notes: '',
        updatedAt: '',
        custom: false,
        calls: 0,
        lastCall: '',
        lastCallMs: null,
        isTest: true,
        saved: false,
        sources: [],
      }
      map.set(key, entry)
    }
    if (!entry.phoneRaw && phoneRaw) entry.phoneRaw = phoneRaw
    return entry
  }

  const tombstoned = (key: string) => {
    const tomb = raw[key] as Record<string, unknown> | undefined
    return Boolean(
      tomb && typeof tomb === 'object' && (tomb.deleted === true || tomb.clearedName === true) && !(saved[key] && saved[key].name.trim()),
    )
  }

  // Pass 1: create contacts for keys that have a real name somewhere.
  for (const item of seen) {
    if (!item.label || tombstoned(item.key)) continue
    const entry = ensure(item.key, item.phoneRaw)
    if (!entry.name) entry.name = item.label
  }
  for (const contact of Object.values(saved)) {
    const entry = ensure(contact.phone, contact.phoneRaw)
    entry.name = contact.name
    entry.saved = true
    entry.custom = contact.custom
    entry.isTest = false
    if (contact.business) entry.business = contact.business
    entry.relationship = contact.relationship
    entry.notes = contact.notes
    entry.updatedAt = contact.updatedAt
  }

  // Pass 2: attach business, sources, call counts and last call date.
  for (const item of seen) {
    const entry = map.get(item.key)
    if (!entry) continue
    if (!entry.business && item.business && item.business !== entry.name) entry.business = item.business
    if (!entry.sources.includes(item.source)) entry.sources.push(item.source)
    if (!entry.saved || item.source) entry.isTest = entry.isTest && item.test
    if (item.source === 'Calls') {
      entry.calls += 1
      const ms = parseTime(item.timeRaw)
      if (ms != null && (entry.lastCallMs == null || ms > entry.lastCallMs)) {
        entry.lastCallMs = ms
        entry.lastCall = item.timeRaw
      }
    }
  }

  return [...map.values()]
    .filter((entry) => entry.name.trim())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export const NAME_QUEUE_KEY = 'stu25_contact_name_queue_v1'

/** Pending Baserow Business_Name writes: recording row id -> new name. */
export function readNameQueue(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(NAME_QUEUE_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v
      }
      return out
    }
  } catch {
    // Ignore corrupt storage.
  }
  return {}
}

export function writeNameQueue(queue: Record<string, string>): void {
  try {
    localStorage.setItem(NAME_QUEUE_KEY, JSON.stringify(queue))
  } catch {
    // Ignore.
  }
}

/**
 * Clear a saved caller name inline. Stored as a nameless entry flagged clearedName,
 * so the name saved in the CRM rows does not come back as the displayed name.
 */
export function clearContactName(key: string, phoneRaw: string): ContactMap {
  const raw = readRawContacts()
  const prev = raw[key] as Record<string, unknown> | undefined
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  raw[key] = {
    phone: key,
    phoneRaw: str(prev?.phoneRaw) || phoneRaw,
    name: '',
    clearedName: true,
    business: str(prev?.business),
    relationship: str(prev?.relationship),
    notes: str(prev?.notes),
    updatedAt: new Date().toISOString(),
    custom: true,
  }
  writeRawContacts(raw)
  return readContacts()
}

/** True when the caller name for this phone was explicitly cleared. */
export function contactNameCleared(contacts: ContactMap, phone: string): boolean {
  const key = normalizePhone(phone)
  if (!key) return false
  const c = contacts[key] as (Contact & { clearedName?: boolean }) | undefined
  return Boolean(c && c.clearedName && !c.name.trim())
}
