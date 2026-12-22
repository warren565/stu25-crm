import { TEST_PHONE_LAST10, field, isTestRow } from './fields'
import { noteContactsLocalWrite, snapshotLocalContacts } from './contactsRemote'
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
  const before = snapshotLocalContacts()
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
  noteContactsLocalWrite(before, map)
}

export function saveContact(contact: Contact): ContactMap {
  const raw = readRawContacts()
  const prev = raw[contact.phone] as Record<string, unknown> | undefined
  const keepCleared = Boolean(prev && prev.businessCleared === true && !contact.business.trim())
  raw[contact.phone] = {
    ...contact,
    custom: true,
    updatedAt: new Date().toISOString(),
    ...(keepCleared ? { businessCleared: true } : {}),
  }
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
    businessCleared: !business.trim(),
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
  /** Email address when the contact came from Emails / SignWell / Leads (may be the only identifier). */
  email?: string
}

function parseTime(raw: string): number | null {
  if (!raw) return null
  const normalized = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw.replace(' ', 'T') + 'Z' : raw
  const t = new Date(normalized).getTime()
  return Number.isNaN(t) ? null : t
}

function isGenericName(name: string): boolean {
  return (
    !name ||
    /^(unknown|unknown caller|unnamed|inbound call|outbound call|call)\b/i.test(name.trim()) ||
    /^(not found|n\/a|none|-)$/i.test(name.trim())
  )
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

export function normalizeEmail(email: string): string {
  const e = (email ?? '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''
}

/** Extra CRM sources that are loaded outside CrmData (Texts and Emails live in their own private tables). */
export type ContactExtras = {
  texts?: { threadPhone: string; contactName: string; businessName: string; sentAt: string; status?: string; source?: string }[]
  emails?: {
    fromName: string
    fromEmail: string
    toEmail: string
    direction: string
    matchedEntity: string
    receivedAt: string
    status?: string
  }[]
}

export type ContactSourceName = 'Customers' | 'Texts' | 'Bookings' | 'Callbacks' | 'Calls' | 'Emails' | 'SignWell' | 'Invoices'

type Seen = {
  key: string
  phoneRaw: string
  email: string
  /** A person's name (caller / contact / recipient). */
  person: string
  business: string
  source: ContactSourceName
  test: boolean
  timeRaw: string
  ms: number | null
}

const WARREN_EMAILS = /^(warren@|noreply|no-reply|donotreply)/i

/**
 * Build the Contacts list: the unified source of truth for every person/business in the CRM.
 * Includes only people Warren entered manually (+ Add Contact) plus people/businesses he has
 * actually interacted with: Texts, Bookings, Callbacks, Calls (AI phone calls), Emails,
 * SignWell Documents, Customers and Invoices, merged by normalized phone (or email when a
 * row has no phone). Cold Las Vegas Leads are never added as Contacts; a lead only fills in
 * a missing business name or email for a contact that already qualified. Test contacts are never dropped: they are flagged isTest and shown
 * with a Test badge. A name Warren saved/edited on the contact always wins over row names,
 * so stale names never come back.
 */
export function buildContacts(
  data: CrmData,
  saved: ContactMap,
  _hideTest: boolean,
  extras: ContactExtras = {},
): DerivedContact[] {
  const raw = readRawContacts()
  const seen: Seen[] = []

  // Email -> phone links, so email-only rows (Emails, SignWell) merge into the phone contact.
  const emailToPhone = new Map<string, string>()
  const linkEmail = (email: string, phone: string) => {
    const e = normalizeEmail(email)
    const p = normalizePhone(phone)
    if (e && p && !emailToPhone.has(e)) emailToPhone.set(e, p)
  }
  for (const row of data.bookings) linkEmail(field(row, 'Email', 'email'), rowPhone(row))
  for (const row of data.callbacks) linkEmail(field(row, 'Email', 'email'), rowPhone(row))
  for (const row of data.leads) {
    linkEmail(field(row, 'email'), field(row, 'phone_e164', 'phone'))
  }

  const collect = (opts: {
    phoneRaw: string
    email?: string
    person: string
    business: string
    source: ContactSourceName
    test: boolean
    timeRaw: string
  }) => {
    const phoneRaw = opts.phoneRaw ?? ''
    const phoneKey = normalizePhone(phoneRaw)
    const email = normalizeEmail(opts.email ?? '')
    const person = !isGenericName(opts.person) ? opts.person.trim() : ''
    const business = !isGenericName(opts.business) ? opts.business.trim() : ''
    let key = phoneKey
    let rawPhone = phoneRaw
    if (!key && email && emailToPhone.has(email)) {
      key = emailToPhone.get(email) as string
      rawPhone = key
    }
    if (!key && email) key = 'email:' + email
    if (!key) {
      const label = person || business
      if (!label) return
      key = 'name:' + label.toLowerCase()
    }
    seen.push({
      key,
      phoneRaw: rawPhone,
      email,
      person,
      business,
      source: opts.source,
      test: opts.test || (phoneKey ? phoneKey === TEST_PHONE_LAST10 : false),
      timeRaw: opts.timeRaw,
      ms: parseTime(opts.timeRaw),
    })
  }

  for (const row of data.customers ?? []) {
    const cName = field(row, 'Customer Name')
    const cBiz = field(row, 'Business Name')
    const cPhone = field(row, 'Phone')
    const cEmail = field(row, 'Email')
    if (!cName && !cBiz && !cPhone && !cEmail) continue
    collect({
      phoneRaw: cPhone,
      email: cEmail,
      person: cName,
      business: cBiz,
      source: 'Customers',
      test: isTestRow(row),
      timeRaw: field(row, 'Created At'),
    })
  }
  for (const t of extras.texts ?? []) {
    collect({
      phoneRaw: t.threadPhone,
      person: t.contactName,
      business: t.businessName,
      source: 'Texts',
      test: false,
      timeRaw: t.sentAt,
    })
  }
  for (const row of data.bookings) {
    collect({
      phoneRaw: rowPhone(row),
      email: field(row, 'Email', 'email'),
      person: field(row, 'Customer_Name', 'customer_name', 'Caller_Name', 'caller_name'),
      business: field(row, 'Business_Name', 'business_name'),
      source: 'Bookings',
      test: isTestRow(row),
      timeRaw: field(row, 'Created_At', 'created_at'),
    })
  }
  for (const row of data.callbacks) {
    collect({
      phoneRaw: rowPhone(row),
      email: field(row, 'Email', 'email'),
      person: field(row, 'Caller_Name', 'caller_name'),
      business: field(row, 'Business_Name', 'business_name'),
      source: 'Callbacks',
      test: isTestRow(row),
      timeRaw: field(row, 'Created_At', 'created_at'),
    })
  }
  for (const row of data.recordings) {
    collect({
      phoneRaw: rowPhone(row),
      person:
        field(row, 'Caller_Name', 'caller_name') || callerFromNotes(field(row, 'Notes', 'notes', 'Summary', 'summary')),
      business: field(row, 'Business_Name', 'business_name'),
      source: 'Calls',
      test: isTestRow(row),
      timeRaw: field(row, 'Recorded_At', 'recorded_at', 'Timestamp', 'timestamp'),
    })
  }
  for (const e of extras.emails ?? []) {
    const inbound = e.direction !== 'outbound'
    const addr = inbound ? e.fromEmail : e.toEmail
    if (!inbound && !e.matchedEntity && !normalizeEmail(addr)) continue
    if (WARREN_EMAILS.test(normalizeEmail(addr)) && !e.matchedEntity) continue
    const fromName = inbound && !/@/.test(e.fromName) ? e.fromName : ''
    collect({
      phoneRaw: '',
      email: addr,
      person: e.matchedEntity ? '' : fromName,
      business: e.matchedEntity || '',
      source: 'Emails',
      test: /\btest\b/i.test(e.status ?? ''),
      timeRaw: e.receivedAt,
    })
  }
  for (const row of data.documents) {
    collect({
      phoneRaw: field(row, 'Recipient_Phone', 'Phone', 'phone'),
      email: field(row, 'Recipient_Email', 'recipient_email'),
      person: field(row, 'Recipient_Name', 'recipient_name'),
      business: '',
      source: 'SignWell',
      test: isTestRow(row),
      timeRaw: field(row, 'Sent_At', 'sent_at'),
    })
  }
  // Invoices (1399625): a billed client is a real contact.
  for (const row of data.invoices ?? []) {
    const iName = field(row, 'Customer Name')
    const iBiz = field(row, 'Business Name')
    const iPhone = field(row, 'Customer Phone')
    const iEmail = field(row, 'Customer Email')
    if (!iName && !iBiz && !iPhone && !iEmail) continue
    collect({
      phoneRaw: iPhone,
      email: iEmail,
      person: iName,
      business: iBiz,
      source: 'Invoices',
      test: isTestRow(row),
      timeRaw: field(row, 'Created At'),
    })
  }
  // Las Vegas Leads (1398836) are cold prospects: they never create a Contact on their own.
  // They are only used below as a read-only lookup to fill in missing business / email.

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
        isTest: false,
        saved: false,
        sources: [],
        email: '',
      }
      map.set(key, entry)
    }
    if (!entry.phoneRaw && phoneRaw) entry.phoneRaw = phoneRaw
    return entry
  }

  const rawEntry = (key: string) => {
    const v = raw[key]
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined
  }
  const tombstoned = (key: string) => {
    const tomb = rawEntry(key)
    return Boolean(
      tomb && (tomb.deleted === true || tomb.clearedName === true) && !(saved[key] && saved[key].name.trim()),
    )
  }

  // Group rows per contact.
  const groups = new Map<string, Seen[]>()
  for (const item of seen) {
    const arr = groups.get(item.key) ?? []
    arr.push(item)
    groups.set(item.key, arr)
  }

  const newestFirst = (a: Seen, b: Seen) => (b.ms ?? -Infinity) - (a.ms ?? -Infinity)

  for (const [key, items] of groups) {
    const sorted = [...items].sort(newestFirst)
    const person = sorted.find((i) => i.person)?.person ?? ''
    const business = sorted.find((i) => i.business)?.business ?? ''
    // Only surface a contact that is named, or active in a conversation (texts, bookings,
    // callbacks, calls, emails, SignWell). Bare lead rows with no name are skipped.
    // Every remaining source is a real interaction (leads are no longer collected).
    const active = items.length > 0
    if (!person && !business && !active) continue
    const entry = ensure(key, sorted.find((i) => i.phoneRaw)?.phoneRaw ?? '')
    entry.email = sorted.find((i) => i.email)?.email ?? ''
    if (!tombstoned(key)) {
      entry.name = person || business
    }
    if (business && business !== entry.name) entry.business = business
    // Test only when every row behind the contact is a Test row.
    entry.isTest = items.every((i) => i.test)
    for (const i of items) {
      if (!entry.sources.includes(i.source)) entry.sources.push(i.source)
      if (i.source === 'Calls') {
        entry.calls += 1
        if (i.ms != null && (entry.lastCallMs == null || i.ms > entry.lastCallMs)) {
          entry.lastCallMs = i.ms
          entry.lastCall = i.timeRaw
        }
      }
    }
    if (!entry.name && !tombstoned(key)) {
      // Active but unnamed: show the phone / email so Warren can name it.
      entry.name = key.startsWith('email:') ? key.slice(6) : entry.phoneRaw ? formatPhone(entry.phoneRaw) : ''
    }
  }

  // Read-only lead enrichment: fill a blank business / email from a matching lead row.
  const leadByPhone = new Map<string, { business: string; email: string }>()
  const leadByEmail = new Map<string, { business: string; email: string }>()
  for (const row of data.leads) {
    const business = field(row, 'business_name', 'Business_Name')
    const email = normalizeEmail(field(row, 'email'))
    const phone = normalizePhone(field(row, 'phone_e164', 'phone', 'Phone'))
    const info = { business: !isGenericName(business) ? business.trim() : '', email }
    if (phone && !leadByPhone.has(phone)) leadByPhone.set(phone, info)
    if (email && !leadByEmail.has(email)) leadByEmail.set(email, info)
  }
  for (const [key, entry] of map) {
    const lead =
      leadByPhone.get(key) ??
      (entry.email ? leadByEmail.get(entry.email) : undefined) ??
      (key.startsWith('email:') ? leadByEmail.get(key.slice(6)) : undefined)
    if (!lead) continue
    if (!entry.business && lead.business && lead.business !== entry.name) entry.business = lead.business
    if (!entry.email && lead.email) entry.email = lead.email
    if (!entry.name && !tombstoned(key) && entry.business) entry.name = entry.business
  }

  const sourceOrder: ContactSourceName[] = ['Customers', 'Texts', 'Bookings', 'Callbacks', 'Calls', 'Emails', 'SignWell', 'Invoices']
  for (const entry of map.values()) {
    entry.sources.sort((a, b) => sourceOrder.indexOf(a as ContactSourceName) - sourceOrder.indexOf(b as ContactSourceName))
  }

  // Saved / edited contacts override row names (Contacts is the source of truth).
  for (const contact of Object.values(saved)) {
    const entry = ensure(contact.phone, contact.phoneRaw)
    if (contact.name.trim()) entry.name = contact.name
    else if (contact.clearedName) entry.name = ''
    entry.saved = true
    entry.custom = contact.custom
    if (contact.business) entry.business = contact.business
    entry.relationship = contact.relationship
    entry.notes = contact.notes
    entry.updatedAt = contact.updatedAt
  }
  // Explicitly cleared names stay cleared; explicitly cleared businesses stay cleared.
  for (const [key, entry] of map) {
    const r = rawEntry(key)
    if (!r) continue
    if (r.clearedName === true && !(typeof r.name === 'string' && r.name.trim())) {
      entry.name = entry.phoneRaw ? formatPhone(entry.phoneRaw) : key.startsWith('email:') ? key.slice(6) : ''
      entry.saved = true
    }
    if (r.businessCleared === true) entry.business = ''
  }

  // Warren's final rule: Contacts only lists people he entered or saved himself in the CRM:
  // + Add Contact, a name he saved/edited in Texts or Contacts (stored on this device), and
  // customers he entered in the Customers tab. Emails, SignWell, Calls, Bookings, Callbacks,
  // Leads, Invoices and unedited Texts never create a Contacts row; they only add activity
  // (sources, call counts, last call) to a contact that is already saved.
  const isDeleted = (key: string) => {
    const r = rawEntry(key)
    return Boolean(r && r.deleted === true)
  }
  return [...map.values()]
    .filter((entry) => {
      if (isDeleted(entry.phone)) return false
      const savedByUser = entry.saved && Boolean(entry.name.trim() || entry.business.trim())
      const fromCustomers = entry.sources.includes('Customers')
      if (!savedByUser && !fromCustomers) return false
      if (savedByUser) return true
      return isRealContactName(entry.name) || isRealContactName(entry.business)
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/**
 * A "real" contact name / business: non-empty, not a placeholder (Unknown, Unnamed, N/A, -),
 * and not just a phone number such as "+1 (844) 996-3776" or "(774) 322-9360".
 */
export function isRealContactName(value: string | undefined): boolean {
  const t = (value ?? '').trim()
  if (!t) return false
  if (/^(unknown|unknown caller|unnamed|unnamed customer|n\/a|na|none|null|no name|-|--|—)$/i.test(t)) return false
  const digits = t.replace(/\D/g, '')
  if (digits.length >= 7 && /^[+\d\s().\-]+$/.test(t)) return false
  return true
}

/**
 * Warren's Contacts rule: keep only contacts with a real first AND last name.
 * Rejects emails, URLs/domains, phone numbers, single words, business-only labels and
 * automated / system senders. Accepts "First Last", "Last, First" and "First M. Last".
 */
const NON_PERSON_PHRASES =
  /\b(no[\s-]?reply|do[\s-]?not[\s-]?reply|donotreply|support|customer service|service team|team|craigslist|signwell|clark county|st\.? clair|mailer[\s-]?daemon|postmaster|google voice|baserow|notification|notifications|alert|alerts|billing|invoice|invoices|newsletter|admin|automated|via|tpo|warren creative)\b/i

const BUSINESS_WORDS =
  /\b(llc|inc|corp|corporation|company|co|djs|dj|salon|cafe|yoga|mobile|studio|services|group|agency|realty|realtor|law|dental|clinic|church|school|central|solutions|media|marketing|digital|consulting|supply|trading|finance|mortgage)\b/i

export function hasFirstAndLastName(name: string | undefined): boolean {
  const raw = (name ?? '').trim()
  if (!raw) return false
  if (raw.includes('@')) return false
  if (/https?:\/\/|www\./i.test(raw)) return false
  if (/\.(com|us|gov|org|net|io|co|info|biz)\b/i.test(raw)) return false
  if (!isRealContactName(raw)) return false
  if (NON_PERSON_PHRASES.test(raw) || BUSINESS_WORDS.test(raw)) return false
  if (/\d/.test(raw)) return false

  let ordered = raw
  // "Last, First" -> "First Last"
  const comma = /^([^,]+),\s*([^,]+)$/.exec(raw)
  if (comma && !/,.*,/.test(raw)) ordered = comma[2].trim() + ' ' + comma[1].trim()
  if (raw.includes(',') && !comma) return false

  const tokens = ordered
    .split(/\s+/)
    .map((t) => t.replace(/^[^A-Za-z]+|[^A-Za-z.]+$/g, ''))
    .filter((t) => t && /[A-Za-z]/.test(t))
  if (tokens.length < 2) return false
  const word = /^[A-Za-z][A-Za-z'.-]*$/
  return word.test(tokens[0]) && word.test(tokens[1])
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
    ...(prev && prev.businessCleared === true ? { businessCleared: true } : {}),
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

/** True when the business name for this contact key was explicitly cleared inline. */
export function contactBusinessCleared(key: string): boolean {
  const entry = readRawContacts()[key] as Record<string, unknown> | undefined
  return Boolean(entry && entry.businessCleared === true)
}
