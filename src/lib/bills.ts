import snapshotJson from '../data/billsSnapshot.json'
import { GEMINI_VERIFIED_AT } from './geminiBurn'

export type BillCategory = 'api' | 'resets' | 'tools'

export type BillItem = {
  id: string
  name: string
  category: BillCategory
  kind?: string
  plan?: string
  /** Remaining balance / prepaid / last invoice amount. null = unknown. */
  amount?: number | null
  amountLabel?: string
  currency?: string
  usagePercent?: number | null
  usageLabel?: string
  dateLabel?: string
  /** ISO date (YYYY-MM-DD) or ISO datetime. */
  date?: string
  /** Optional pre-formatted date text (used when no local edit overrides date). */
  dateText?: string
  status?: string
  notes?: string
  source?: string
  verified?: boolean
  needsEdit?: boolean
  /** Known monthly recurring cost, if verified. */
  monthly?: number | null
  checkedLabel?: string
  custom?: boolean
  /** Gemini: time of the verified GCP balance this entry reflects. */
  verifiedAt?: string
  prepaidAdded?: number
  prepaidUsed?: number
  topups?: { amount: number; date: string }[]
  autoReload?: boolean
}

export type BillsSnapshot = {
  version: number
  syncedAt: string
  syncedLabel: string
  items: BillItem[]
}

export type BillEdit = Partial<
  Pick<BillItem, 'name' | 'category' | 'plan' | 'amount' | 'date' | 'status' | 'notes'>
>

export type BillsLocalState = {
  edits: Record<string, BillEdit>
  added: BillItem[]
  deleted: string[]
  /** When each edit was saved (ISO). Missing = saved before edit times were recorded. */
  editedAt?: Record<string, string>
  /** Versioned one-time migrations already applied on this browser. */
  migrations?: string[]
}

export const BILLS_KEY = 'stu25_bills_v1'
export const BILLS_SNAPSHOT = snapshotJson as BillsSnapshot

export const CATEGORY_LABELS: Record<BillCategory, string> = {
  api: 'API Budgets',
  resets: 'Resets & Plans',
  tools: 'Other Tools & Outstanding Bills',
}

const EMPTY_STATE: BillsLocalState = { edits: {}, added: [], deleted: [] }

/**
 * One-time migration (Dec 22, 2026): the Gemini API entry was corrected to the verified
 * GCP prepaid balance of $15.65 (checked Dec 22, 2026 8:03 AM PT). A Gemini edit saved on
 * this browser before that check (no recorded edit time, or an earlier one) is stale and
 * is dropped so the verified value shows. Edits saved after the check are kept.
 */
export const GEMINI_BALANCE_MIGRATION = 'gemini_verified_2026-12-22T08:03'

/** Latest verified GCP balance time: the synced Gemini item verifiedAt, else the built-in fallback. */
export function geminiSnapshotVerifiedAt(snapshot: BillsSnapshot = BILLS_SNAPSHOT): string {
  const item = snapshot.items.find((i) => i.id === 'gemini')
  const v = item?.verifiedAt
  return v && Number.isFinite(new Date(v).getTime()) ? v : GEMINI_VERIFIED_AT
}

function migrateGeminiBalance(state: BillsLocalState, verifiedAt: string = geminiSnapshotVerifiedAt()): { state: BillsLocalState; changed: boolean } {
  // Checked on every load: a Gemini edit saved before the latest synced verified balance is
  // stale and is dropped, so newer Google Cloud Billing syncs always show through.
  const migrationKey = 'gemini_verified_' + verifiedAt
  const done = state.migrations ?? []
  const next: BillsLocalState = {
    ...state,
    edits: { ...state.edits },
    migrations: done.includes(migrationKey) ? [...done] : [...done, migrationKey],
  }
  let changed = (next.migrations ?? []).length !== done.length
  const edit = state.edits.gemini
  if (edit) {
    const at = state.editedAt?.gemini ? new Date(state.editedAt.gemini).getTime() : NaN
    const stale = !Number.isFinite(at) || at < new Date(verifiedAt).getTime()
    if (stale) {
      changed = true
      delete next.edits.gemini
      if (state.editedAt) {
        next.editedAt = { ...state.editedAt }
        delete next.editedAt.gemini
      }
    }
  }
  return { state: changed ? next : state, changed }
}

export function readBillsState(snapshot?: BillsSnapshot): BillsLocalState {
  try {
    const raw = localStorage.getItem(BILLS_KEY)
    if (!raw) return EMPTY_STATE
    const parsed = JSON.parse(raw) as Partial<BillsLocalState>
    const state: BillsLocalState = {
      edits: parsed.edits && typeof parsed.edits === 'object' ? parsed.edits : {},
      added: Array.isArray(parsed.added) ? parsed.added : [],
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
    }
    if (parsed.editedAt && typeof parsed.editedAt === 'object') state.editedAt = parsed.editedAt
    if (Array.isArray(parsed.migrations)) state.migrations = parsed.migrations.filter((m) => typeof m === 'string')
    const migrated = migrateGeminiBalance(state, snapshot ? geminiSnapshotVerifiedAt(snapshot) : undefined)
    if (migrated.changed) writeBillsState(migrated.state)
    return migrated.state
  } catch {
    return EMPTY_STATE
  }
}

export function writeBillsState(state: BillsLocalState): void {
  try {
    localStorage.setItem(BILLS_KEY, JSON.stringify(state))
  } catch {
    // Storage full or blocked: edits stay in memory for this session.
  }
}

export function hasLocalChanges(state: BillsLocalState): boolean {
  return Object.keys(state.edits).length > 0 || state.added.length > 0 || state.deleted.length > 0
}

export type MergedBill = BillItem & { edited: boolean }

export function mergeBills(snapshot: BillsSnapshot, state: BillsLocalState): MergedBill[] {
  const base = [...snapshot.items, ...state.added]
  return base
    .filter((item) => !state.deleted.includes(item.id))
    .map((item) => {
      const edit = state.edits[item.id]
      if (!edit) return { ...item, edited: false }
      const merged: MergedBill = { ...item, ...edit, edited: true }
      // A local date edit replaces any pre-formatted snapshot date text.
      if ('date' in edit) merged.dateText = undefined
      if ('amount' in edit && (item.amountLabel === 'Prepaid added' || item.amountLabel === 'Remaining balance')) merged.amountLabel = 'Remaining'
      if (!merged.needsEdit || (merged.date && merged.status && !/tap Edit/i.test(merged.status))) {
        if ('date' in edit || 'status' in edit) merged.needsEdit = false
      }
      return merged
    })
}

export function formatMoney(value: number | null | undefined, currency = 'USD'): string {
  if (value == null || Number.isNaN(value)) return '—'
  const abs = Math.abs(value)
  const digits = abs > 0 && abs < 1 ? 4 : 2
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: abs < 100 ? 5 : 2,
    }).format(value)
  } catch {
    return '$' + value.toFixed(2)
  }
}

export function formatBillDate(item: Pick<BillItem, 'date' | 'dateText'>): string {
  if (item.dateText) return item.dateText
  const value = item.date
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
  }
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return (
    parsed.toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'America/Los_Angeles',
    }) + ' PT'
  )
}

/** Value for <input type="date"> from stored date. */
export function dateInputValue(value: string | undefined): string {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed)
  return parts
}


/** Validate a bills.json payload fetched at runtime. Returns null when it is not a usable snapshot. */
export function parseBillsSnapshot(data: unknown): BillsSnapshot | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Partial<BillsSnapshot>
  if (!Array.isArray(d.items) || d.items.length === 0) return null
  const items = d.items.filter(
    (i): i is BillItem => !!i && typeof i === 'object' && typeof (i as BillItem).id === 'string' && typeof (i as BillItem).name === 'string',
  )
  if (items.length !== d.items.length) return null
  return {
    version: typeof d.version === 'number' ? d.version : BILLS_SNAPSHOT.version,
    syncedAt: typeof d.syncedAt === 'string' ? d.syncedAt : BILLS_SNAPSHOT.syncedAt,
    syncedLabel: typeof d.syncedLabel === 'string' ? d.syncedLabel : BILLS_SNAPSHOT.syncedLabel,
    items,
  }
}

/** Fetch the latest deployed bills.json, bypassing every cache. Throws on network / HTTP / JSON errors. */
export async function fetchLatestBills(): Promise<BillsSnapshot> {
  const res = await fetch('./bills.json?t=' + Date.now(), { cache: 'no-store' })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw new Error('bad JSON')
  }
  const parsed = parseBillsSnapshot(data)
  if (!parsed) throw new Error('unexpected bills.json format')
  return parsed
}
