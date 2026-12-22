import { cleanToken, fetchTable } from './baserow'
import { CONTACTS_EVENT, CONTACTS_KEY, normalizeEmail, normalizePhone } from './contacts'
import type { BaserowRow } from '../types'

/**
 * Contacts sync: the private Baserow "Contacts" table (Stu 25 CRM, database 902376) is the
 * single source of truth for contacts Warren saved himself. The browser localStorage key
 * stu25_contacts_v1 stays as an on-device cache + offline write queue, so every existing
 * synchronous read/write in contacts.ts keeps working unchanged.
 *
 * - Every local change (add / edit / business edit / clear name / delete tombstone) marks the
 *   touched keys dirty and pushes them to Baserow right away.
 * - Every 15s live poll (and on open) pulls the table and rewrites the cache, so a change made
 *   on one PC shows up on the other within ~15 seconds.
 * - One-time migration: on the first successful sync on each PC, every entry still in that
 *   browser's stu25_contacts_v1 (saved contacts, business-only edits, cleared names, delete
 *   tombstones) is merged into Baserow. An entry is uploaded when Baserow has no matching
 *   contact (by Contact_Key, or by normalized phone / email / name) or when the local copy is
 *   newer. Nothing already in Baserow is overwritten by an older local copy, and the original
 *   local data is kept as a backup under stu25_contacts_v1_premigration_backup.
 */

const BASEROW_ORIGIN = 'https://api.baserow.io'
export const CONTACTS_TABLE_NAME = 'Contacts'
const MIGRATED_KEY = 'stu25_contacts_baserow_migrated_v1'
const BACKUP_KEY = 'stu25_contacts_v1_premigration_backup'
const DIRTY_KEY = 'stu25_contacts_dirty_v1'
const TABLE_ID_KEY = 'stu25_contacts_table_id'

type RawMap = Record<string, Record<string, unknown>>

let activeToken = ''
let pushTimer: number | null = null
let syncing: Promise<void> | null = null
let applyingRemote = false

function ls(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = ls()?.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as T
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    ls()?.setItem(key, JSON.stringify(value))
  } catch {
    // ignore
  }
}

function readLocalRaw(): RawMap {
  const parsed = readJson<unknown>(CONTACTS_KEY, {})
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: RawMap = {}
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = v as Record<string, unknown>
  }
  return out
}

function writeLocalRaw(map: RawMap): void {
  applyingRemote = true
  try {
    ls()?.setItem(CONTACTS_KEY, JSON.stringify(map))
  } catch {
    // ignore
  } finally {
    applyingRemote = false
  }
  try {
    window.dispatchEvent(new Event(CONTACTS_EVENT))
  } catch {
    // ignore
  }
}

function readDirty(): Record<string, string> {
  const d = readJson<unknown>(DIRTY_KEY, {})
  return d && typeof d === 'object' && !Array.isArray(d) ? (d as Record<string, string>) : {}
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const ms = (v: unknown) => {
  const t = new Date(str(v)).getTime()
  return Number.isNaN(t) ? 0 : t
}

/** Called by contacts.ts / emails.ts after any local change to stu25_contacts_v1. */
export function noteContactsLocalWrite(before: RawMap | Record<string, unknown>, after: Record<string, unknown>): void {
  if (applyingRemote) return
  const dirty = readDirty()
  const now = new Date().toISOString()
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  let changed = false
  for (const key of keys) {
    const a = JSON.stringify((before as Record<string, unknown>)?.[key] ?? null)
    const b = JSON.stringify(after?.[key] ?? null)
    if (a !== b) {
      dirty[key] = now
      changed = true
    }
  }
  if (!changed) return
  writeJson(DIRTY_KEY, dirty)
  schedulePush()
}

export function snapshotLocalContacts(): Record<string, unknown> {
  return readLocalRaw()
}

function schedulePush(): void {
  if (!activeToken) return
  if (pushTimer != null) window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => {
    pushTimer = null
    void syncContactsWithBaserow(activeToken)
  }, 300)
}

async function findContactsTableId(token: string): Promise<number | null> {
  const cached = Number(ls()?.getItem(TABLE_ID_KEY) ?? '')
  if (Number.isFinite(cached) && cached > 0) return cached
  const response = await fetch(BASEROW_ORIGIN + '/api/database/tables/all-tables/', {
    headers: { Authorization: 'Token ' + token },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow table lookup failed (' + response.status + ').')
  const tables = (await response.json()) as { id: number; name: string }[]
  const hit = Array.isArray(tables)
    ? tables.find((t) => (t.name ?? '').trim().toLowerCase() === CONTACTS_TABLE_NAME.toLowerCase())
    : undefined
  if (hit) {
    try {
      ls()?.setItem(TABLE_ID_KEY, String(hit.id))
    } catch {
      // ignore
    }
    return hit.id
  }
  return null
}

function rowToEntry(row: BaserowRow): { key: string; entry: Record<string, unknown> } | null {
  const key = str(row.Contact_Key).trim()
  if (!key) return null
  const entry: Record<string, unknown> = {
    phone: key,
    phoneRaw: str(row.Phone),
    name: str(row.Name),
    business: str(row.Business),
    relationship: str(row.Relationship),
    notes: str(row.Notes),
    updatedAt: str(row.Updated_At),
    custom: row.Custom !== false,
  }
  const email = str(row.Email)
  if (email) entry.email = email
  if (row.Cleared_Name === true) entry.clearedName = true
  if (row.Deleted === true) entry.deleted = true
  if (row.Business_Cleared === true) entry.businessCleared = true
  return { key, entry }
}

function entryToRow(key: string, entry: Record<string, unknown>, source: string): Record<string, unknown> {
  const email =
    normalizeEmail(str(entry.email)) ||
    (key.startsWith('email:') ? key.slice(6) : key.startsWith('name:email:') ? key.slice(11) : '')
  return {
    Name: str(entry.name),
    Contact_Key: key,
    Phone: str(entry.phoneRaw) || (/^\d{7,}$/.test(key) ? key : ''),
    Business: str(entry.business),
    Email: email,
    Relationship: str(entry.relationship),
    Notes: str(entry.notes),
    Source: source,
    Custom: entry.custom !== false,
    Cleared_Name: entry.clearedName === true,
    Deleted: entry.deleted === true,
    Business_Cleared: entry.businessCleared === true,
    Updated_At: str(entry.updatedAt) || new Date().toISOString(),
  }
}

/** Dedup identity: normalized phone, else email, else lowercase name. */
function identityOf(key: string, entry: Record<string, unknown>): string {
  if (/^\d{7,}$/.test(key)) return 'p:' + (normalizePhone(key) || key)
  const p = normalizePhone(str(entry.phoneRaw))
  if (p) return 'p:' + p
  const email =
    normalizeEmail(str(entry.email)) ||
    (key.startsWith('email:') ? key.slice(6).toLowerCase() : key.startsWith('name:email:') ? key.slice(11).toLowerCase() : '')
  if (email) return 'e:' + email
  if (key.startsWith('name:')) return 'n:' + key.slice(5).trim().toLowerCase()
  const n = str(entry.name).trim().toLowerCase()
  return n ? 'n:' + n : 'k:' + key
}

async function send(token: string, method: string, path: string, body?: unknown): Promise<Response> {
  const response = await fetch(BASEROW_ORIGIN + path, {
    method,
    headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow Contacts ' + method + ' failed (' + response.status + ').')
  return response
}

async function createRows(token: string, tableId: number, items: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100).map((it) => ({ ...it, Created_At: new Date().toISOString() }))
    await send(token, 'POST', '/api/database/rows/table/' + tableId + '/batch/?user_field_names=true', { items: chunk })
  }
}

async function updateRows(token: string, tableId: number, items: (Record<string, unknown> & { id: number })[]): Promise<void> {
  for (let i = 0; i < items.length; i += 100) {
    await send(token, 'PATCH', '/api/database/rows/table/' + tableId + '/batch/?user_field_names=true', {
      items: items.slice(i, i + 100),
    })
  }
}

/**
 * Pull Baserow Contacts, push pending local changes, run the one-time per-PC migration,
 * then refresh the local cache from Baserow. Safe to call often; concurrent calls share one run.
 */
export function syncContactsWithBaserow(rawToken: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) return Promise.resolve()
  activeToken = token
  if (syncing) return syncing
  syncing = doSync(token).finally(() => {
    syncing = null
  })
  return syncing
}

async function doSync(token: string): Promise<void> {
  let tableId: number | null
  try {
    tableId = await findContactsTableId(token)
  } catch {
    return
  }
  if (!tableId) return

  let rows: BaserowRow[]
  try {
    rows = await fetchTable(token, tableId)
  } catch {
    return
  }

  // Remote state, keyed by Contact_Key (newest row wins if duplicates ever exist).
  const remote = new Map<string, { id: number; entry: Record<string, unknown> }>()
  for (const row of rows) {
    const parsed = rowToEntry(row)
    if (!parsed) continue
    const prev = remote.get(parsed.key)
    if (!prev || ms(parsed.entry.updatedAt) >= ms(prev.entry.updatedAt)) remote.set(parsed.key, { id: row.id, entry: parsed.entry })
  }
  const remoteByIdentity = new Map<string, string>()
  for (const [key, r] of remote) {
    const id = identityOf(key, r.entry)
    if (!remoteByIdentity.has(id)) remoteByIdentity.set(id, key)
  }

  const migrated = ls()?.getItem(MIGRATED_KEY) === '1'
  const local = readLocalRaw()
  const dirty = readDirty()

  const creates: Record<string, unknown>[] = []
  const updates: (Record<string, unknown> & { id: number })[] = []
  const deletes: number[] = []
  const pushedDirty = new Map<string, string>()

  const consider = (key: string, entry: Record<string, unknown>, source: string, dedupe: boolean) => {
    let targetKey = key
    let target = remote.get(key)
    if (!target && dedupe) {
      const matchKey = remoteByIdentity.get(identityOf(key, entry))
      if (matchKey) {
        targetKey = matchKey
        target = remote.get(matchKey)
      }
    }
    if (!target) {
      creates.push(entryToRow(key, entry, source))
      remote.set(key, { id: -1, entry })
      remoteByIdentity.set(identityOf(key, entry), key)
      return
    }
    if (ms(entry.updatedAt) > ms(target.entry.updatedAt)) {
      if (target.id > 0) updates.push({ id: target.id, ...entryToRow(targetKey, entry, source) })
      remote.set(targetKey, { id: target.id, entry: { ...entry, phone: targetKey } })
    }
  }

  if (!migrated) {
    // Keep the untouched pre-migration copy of this PC's contacts.
    if (ls()?.getItem(BACKUP_KEY) == null) {
      try {
        ls()?.setItem(BACKUP_KEY, ls()?.getItem(CONTACTS_KEY) ?? '{}')
      } catch {
        // ignore
      }
    }
    for (const [key, entry] of Object.entries(local)) consider(key, entry, 'Migrated from this device', true)
  }

  // Local edits not yet confirmed in Baserow (made on this PC, possibly offline).
  for (const [key, at] of Object.entries(dirty)) {
    const entry = local[key]
    if (!entry) {
      // Hard-removed locally (delete without tombstone): remove the Baserow row too.
      const target = remote.get(key)
      if (target && target.id > 0 && ms(at) >= ms(target.entry.updatedAt)) {
        deletes.push(target.id)
        remote.delete(key)
      }
      pushedDirty.set(key, at)
      continue
    }
    const target = remote.get(key)
    const row = entryToRow(key, entry, 'Saved in CRM')
    if (!target) {
      creates.push(row)
      remote.set(key, { id: -1, entry })
    } else if (target.id < 0) {
      // Already queued for creation by the migration step above.
    } else if (target.id > 0 && ms(entry.updatedAt) >= ms(target.entry.updatedAt)) {
      updates.push({ id: target.id, ...row })
      remote.set(key, { id: target.id, entry })
    } else if (target.id > 0) {
      // Baserow has a newer edit from the other PC: that one wins.
    }
    pushedDirty.set(key, at)
  }

  try {
    if (creates.length) await createRows(token, tableId, creates)
    if (updates.length) await updateRows(token, tableId, updates)
    for (const id of deletes) await send(token, 'DELETE', '/api/database/rows/table/' + tableId + '/' + id + '/')
  } catch {
    return // keep dirty flags; retry on the next poll
  }

  // Clear only the dirty marks we processed (a new edit during the sync stays dirty).
  const currentDirty = readDirty()
  for (const [key, at] of pushedDirty) if (currentDirty[key] === at) delete currentDirty[key]
  writeJson(DIRTY_KEY, currentDirty)

  if (!migrated) {
    try {
      ls()?.setItem(MIGRATED_KEY, '1')
    } catch {
      // ignore
    }
  }

  // Refresh cache from Baserow (re-read after writes so newly created rows get their ids).
  let fresh: BaserowRow[]
  try {
    fresh = creates.length || updates.length || deletes.length ? await fetchTable(token, tableId) : rows
  } catch {
    return
  }
  const next: RawMap = {}
  const newest = new Map<string, Record<string, unknown>>()
  for (const row of fresh) {
    const parsed = rowToEntry(row)
    if (!parsed) continue
    const prev = newest.get(parsed.key)
    if (!prev || ms(parsed.entry.updatedAt) >= ms(prev.updatedAt)) newest.set(parsed.key, parsed.entry)
  }
  for (const [k, v] of newest) next[k] = v
  // Keep un-pushed local edits visible until they reach Baserow.
  const stillDirty = readDirty()
  const localNow = readLocalRaw()
  for (const key of Object.keys(stillDirty)) {
    if (localNow[key]) next[key] = localNow[key]
    else delete next[key]
  }
  if (JSON.stringify(next) !== JSON.stringify(localNow)) writeLocalRaw(next)
}
