import snapshotJson from '../data/billsSnapshot.json'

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
}

export const BILLS_KEY = 'stu25_bills_v1'
export const BILLS_SNAPSHOT = snapshotJson as BillsSnapshot

export const CATEGORY_LABELS: Record<BillCategory, string> = {
  api: 'API Budgets',
  resets: 'Resets & Plans',
  tools: 'Other Tools & Outstanding Bills',
}

const EMPTY_STATE: BillsLocalState = { edits: {}, added: [], deleted: [] }

export function readBillsState(): BillsLocalState {
  try {
    const raw = localStorage.getItem(BILLS_KEY)
    if (!raw) return EMPTY_STATE
    const parsed = JSON.parse(raw) as Partial<BillsLocalState>
    return {
      edits: parsed.edits && typeof parsed.edits === 'object' ? parsed.edits : {},
      added: Array.isArray(parsed.added) ? parsed.added : [],
      deleted: Array.isArray(parsed.deleted) ? parsed.deleted : [],
    }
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
      if ('amount' in edit && item.amountLabel === 'Prepaid added') merged.amountLabel = 'Remaining'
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

