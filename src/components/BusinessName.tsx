import { EditableName } from './EditableName'
import {
  businessRowKey,
  contactBusinessFor,
  contactBusinessCleared,
  contactBusinessKeyFor,
  normalizePhone,
  rowPhone,
  type BusinessTable,
  type ContactMap,
} from '../lib/contacts'
import { field } from '../lib/fields'
import type { BaserowRow } from '../types'

export type BusinessEditHandler = (table: BusinessTable, row: BaserowRow, business: string) => void

/** Business names corrected on this device: "table:id" row keys and contact keys. */
export type BusinessOverrides = Record<string, string>

export const BUSINESS_KEY = 'stu25_business_overrides_v1'
export const BUSINESS_EVENT = 'stu25-business-changed'

export function readBusinessOverrides(): BusinessOverrides {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(BUSINESS_KEY) ?? '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: BusinessOverrides = {}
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

export function writeBusinessOverrides(map: BusinessOverrides): void {
  try {
    localStorage.setItem(BUSINESS_KEY, JSON.stringify(map))
  } catch {
    // Storage full / blocked.
  }
  try {
    window.dispatchEvent(new Event(BUSINESS_EVENT))
  } catch {
    // Ignore.
  }
}

/** Business name stored in Baserow for a row (Leads use lowercase business_name). */
export function rowBusinessName(table: BusinessTable, row: BaserowRow): string {
  const raw = table === 'leads' ? field(row, 'business_name', 'Business_Name') : field(row, 'Business_Name', 'business_name')
  return raw.trim()
}

/**
 * Business name to show for a row, in priority order:
 * 1. a business saved on the phone-linked contact (Contacts tab / contact edits),
 * 2. a business corrected on this device for this row or this contact,
 * 3. the Baserow value.
 */
export function displayBusiness(
  table: BusinessTable,
  row: BaserowRow,
  contacts: ContactMap,
  overrides: BusinessOverrides,
): string {
  const phone = rowPhone(row)
  const saved = contactBusinessFor(contacts, phone)
  if (saved) return saved
  const phoneKey = normalizePhone(phone)
  if (phoneKey && contactBusinessCleared(phoneKey)) return ''
  const rowKey = businessRowKey(table, row.id)
  if (rowKey in overrides) return overrides[rowKey]
  const contactKey = contactBusinessKeyFor(table, row.id, phone)
  if (contactKey in overrides) return overrides[contactKey]
  if ('contact:' + contactKey in overrides) return overrides['contact:' + contactKey]
  return rowBusinessName(table, row)
}

/** Same lookup for a contact (Contacts tab), falling back to the derived business. */
export function displayContactBusiness(
  contactKey: string,
  derived: string,
  contacts: ContactMap,
  overrides: BusinessOverrides,
): string {
  const saved = contacts[contactKey]?.business?.trim()
  if (saved) return saved
  if (contactBusinessCleared(contactKey)) return ''
  const key = 'contact:' + contactKey
  if (key in overrides) return overrides[key]
  return derived
}

export function phoneOf(row: BaserowRow): string {
  return normalizePhone(rowPhone(row))
}

type Props = {
  table: BusinessTable
  row: BaserowRow
  contacts: ContactMap
  overrides: BusinessOverrides
  onEdit?: BusinessEditHandler
  className?: string
  /** Show a muted "Add business name" when the row has no business yet. */
  showWhenEmpty?: boolean
}

/** "Business: <name>" line with double-click / pencil inline editing. */
export function BusinessNameLine({
  table,
  row,
  contacts,
  overrides,
  onEdit,
  className = 'text-sm text-zinc-300',
  showWhenEmpty = true,
}: Props) {
  const value = displayBusiness(table, row, contacts, overrides)
  if (!value && (!showWhenEmpty || !onEdit)) return null
  return (
    <p className={'flex flex-wrap items-center gap-1 ' + className}>
      <span className="text-zinc-500">Business:</span>
      {onEdit ? (
        <EditableName
          value={value}
          emptyLabel="Add business name"
          allowEmpty
          label="Edit business name"
          onSave={(next) => onEdit(table, row, next)}
        />
      ) : (
        <span>{value}</span>
      )}
    </p>
  )
}
