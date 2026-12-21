import { cleanToken, fetchTable } from './baserow'
import type { BaserowRow } from '../types'

/**
 * Payments tab data. Payment rows live ONLY in the private Baserow "Payments"
 * table (Stu 25 CRM database 902376). Nothing about who paid is bundled into
 * this public repo. The table id is looked up by name at runtime with the same
 * database token the CRM already uses, so a recreated table still works.
 */
export const PAYMENTS_TABLE_NAME = 'Payments'
export const PAYMENT_LINKS_KEY = 'stu25_payment_links_v1'
export const PAYMENT_LINKS_EVENT = 'stu25-payment-links-changed'

const BASEROW_ORIGIN = 'https://api.baserow.io'

export const PAYMENT_METHODS = ['Zelle', 'Jim.com', 'Cash', 'Card', 'Other'] as const
export const PAYMENT_SERVICES = ['Website ($350)', 'Social Media ($300/mo)', 'Social Media ($250/mo)', 'Custom'] as const
export const COLLECTION_MODES = ['Remote Link After Work', 'In-Person After Preview', 'Other'] as const
export const PAYMENT_STATUSES = ['Paid', 'Pending', 'Partial', 'Refunded'] as const

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

export type Payment = {
  id: number
  paymentId: string
  clientName: string
  businessName: string
  phone: string
  amount: string
  amountNum: number
  method: string
  service: string
  collectionMode: string
  status: string
  paidAt: string
  linkUrl: string
  loggedBy: string
  notes: string
}

export type PaymentInput = {
  clientName: string
  businessName: string
  phone: string
  amount: string
  method: string
  service: string
  collectionMode: string
  status: string
  paidAt?: string
  linkUrl?: string
  loggedBy?: string
  notes: string
}

export type PaymentLinks = { '250': string; '300': string; '350': string }
export const LINK_SLOTS: (keyof PaymentLinks)[] = ['250', '300', '350']

/** Warren's live Jim.com credit-card links (approved Dec 21, 2026). Pre-filled unless overridden with Edit. */
export const DEFAULT_PAYMENT_LINKS: PaymentLinks = {
  '250': 'https://pay.jim.com/warren-anthony-thompson/Ri0x-CQBHxfLaNy-250.00',
  '300': 'https://pay.jim.com/warren-anthony-thompson/Ri0x-FBG42T4ukl-300.00',
  '350': 'https://pay.jim.com/warren-anthony-thompson/Ri0x-a4PJbQSf6i-350.00',
}
export const LINK_SLOT_LABELS: Record<keyof PaymentLinks, string> = {
  '250': 'Social Media Star Package',
  '300': 'Social Media Premium Package',
  '350': 'Website Basic Package',
}

/** True when a payment method is Jim.com (or the legacy "Gym Payments" label). */
export function isJimMethod(m: string): boolean {
  const v = (m ?? '').trim().toLowerCase()
  return v.startsWith('jim') || v.startsWith('gym')
}

export function str(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object' && 'value' in (v as Record<string, unknown>)) return str((v as Record<string, unknown>).value)
  return ''
}

/** "350", "$350", "350.5" -> "350.00" / "350.50". Empty / invalid -> "". */
export function cleanAmount(raw: string): string {
  const n = Number(String(raw ?? '').replace(/[^0-9.\-]/g, ''))
  if (!Number.isFinite(n) || String(raw ?? '').trim() === '') return ''
  return n.toFixed(2)
}

export function amountNumber(raw: string): number {
  const n = Number(String(raw ?? '').replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export function money(n: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function normStatus(s: string): string {
  const v = s.trim().toLowerCase()
  if (v === 'paid') return 'Paid'
  if (v === 'pending' || v === 'unpaid') return 'Pending'
  if (v === 'partial') return 'Partial'
  if (v === 'refunded') return 'Refunded'
  return s.trim() || 'Pending'
}

function normMethod(s: string): string {
  const v = s.trim().toLowerCase()
  if (v === 'zelle') return 'Zelle'
  // Legacy rows may still say "Gym Payments"; show them as Jim.com.
  if (v.startsWith('gym') || v.startsWith('jim')) return 'Jim.com'
  if (v === 'cash') return 'Cash'
  if (v === 'card') return 'Card'
  return s.trim()
}

export function toPayment(row: BaserowRow): Payment {
  const amount = str(row.Amount)
  return {
    id: row.id,
    paymentId: str(row.Payment_ID),
    clientName: str(row.Client_Name),
    businessName: str(row.Business_Name),
    phone: str(row.Phone),
    amount: cleanAmount(amount) || amount,
    amountNum: amountNumber(amount),
    method: normMethod(str(row.Method)),
    service: str(row.Service),
    collectionMode: str(row.Collection_Mode),
    status: normStatus(str(row.Status)),
    paidAt: str(row.Paid_At),
    linkUrl: str(row.Payment_Link_URL),
    loggedBy: str(row.Logged_By),
    notes: str(row.Notes),
  }
}

/** Private Baserow Payments table (Stu 25 CRM database 902376). */
export const PAYMENTS_TABLE_ID = 1399312

/** Fallback: discover the Payments table by name, e.g. if it is ever recreated. */
export async function findPaymentsTableId(rawToken: string): Promise<number | null> {
  const token = cleanToken(rawToken)
  const response = await fetch(BASEROW_ORIGIN + '/api/database/tables/all-tables/', {
    headers: { Authorization: 'Token ' + token },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Baserow table lookup failed (' + response.status + ').')
  const tables = (await response.json()) as { id: number; name: string }[]
  const hit = Array.isArray(tables)
    ? tables.find((t) => (t.name ?? '').trim().toLowerCase() === PAYMENTS_TABLE_NAME.toLowerCase())
    : undefined
  return hit ? hit.id : null
}

export async function fetchPayments(rawToken: string): Promise<{ tableId: number | null; items: Payment[] }> {
  // Use the known table id 1399312 directly; fall back to a by-name lookup if it is gone.
  let tableId: number | null = PAYMENTS_TABLE_ID
  let rows: BaserowRow[]
  try {
    rows = await fetchTable(rawToken, tableId)
  } catch (directError) {
    tableId = await findPaymentsTableId(rawToken)
    if (!tableId) {
      if (directError instanceof Error && /rejected this token|Could not reach/.test(directError.message)) throw directError
      return { tableId: null, items: [] }
    }
    rows = await fetchTable(rawToken, tableId)
  }
  const items = rows.map(toPayment)
  items.sort((a, b) => (b.paidAt || '').localeCompare(a.paidAt || '') || b.id - a.id)
  return { tableId, items }
}

function newPaymentId(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    'PAY-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '-' +
    Math.random().toString(36).slice(2, 6).toUpperCase()
  )
}

function toRow(input: PaymentInput): Record<string, string> {
  const status = input.status || 'Paid'
  return {
    Payment_ID: newPaymentId(),
    Client_Name: input.clientName.trim(),
    Business_Name: input.businessName.trim(),
    Phone: input.phone.trim(),
    Amount: cleanAmount(input.amount),
    Method: input.method,
    Service: input.service,
    Collection_Mode: input.collectionMode,
    Status: status,
    Paid_At: input.paidAt ?? (status === 'Paid' ? new Date().toISOString() : ''),
    Payment_Link_URL: (input.linkUrl ?? '').trim(),
    Logged_By: input.loggedBy ?? 'Warren',
    Notes: input.notes.trim(),
  }
}

export async function createPayment(rawToken: string, tableId: number, input: PaymentInput): Promise<Payment> {
  const token = cleanToken(rawToken)
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/?user_field_names=true',
    {
      method: 'POST',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(toRow(input)),
    },
  )
  if (!response.ok) throw new Error('Baserow could not save this payment (' + response.status + ').')
  return toPayment((await response.json()) as BaserowRow)
}

export async function patchPayment(
  rawToken: string,
  tableId: number,
  rowId: number,
  patch: Partial<Record<
    'Client_Name' | 'Business_Name' | 'Phone' | 'Amount' | 'Method' | 'Service' | 'Collection_Mode' |
    'Status' | 'Paid_At' | 'Payment_Link_URL' | 'Logged_By' | 'Notes',
    string
  >>,
): Promise<Payment> {
  const token = cleanToken(rawToken)
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/' + rowId + '/?user_field_names=true',
    {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    },
  )
  if (!response.ok) throw new Error('Baserow could not update this payment (' + response.status + ').')
  return toPayment((await response.json()) as BaserowRow)
}

export function readPaymentLinks(): PaymentLinks {
  // Start from the live Jim.com defaults; a saved https override from Edit wins.
  const empty: PaymentLinks = { ...DEFAULT_PAYMENT_LINKS }
  try {
    const parsed = JSON.parse(localStorage.getItem(PAYMENT_LINKS_KEY) ?? '{}') as Record<string, unknown>
    for (const slot of LINK_SLOTS) {
      const v = parsed?.[slot]
      if (typeof v === 'string' && /^https:\/\//i.test(v.trim())) empty[slot] = v.trim()
    }
  } catch {
    // ignore corrupt storage
  }
  return empty
}

export function writePaymentLinks(links: PaymentLinks): void {
  try {
    localStorage.setItem(PAYMENT_LINKS_KEY, JSON.stringify(links))
    window.dispatchEvent(new Event(PAYMENT_LINKS_EVENT))
  } catch {
    // storage blocked
  }
}

export function formatPaidAt(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d) + ' PT'
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to textarea fallback (iOS)
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
