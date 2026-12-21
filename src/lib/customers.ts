import { TABLES, type BaserowRow } from '../types'
import { cleanToken } from './baserow'
import { pacificDateKey } from './dates'

const BASEROW_ORIGIN = 'https://api.baserow.io'

export type CustomerStatus = 'Active' | 'Paused' | 'Canceled'
export type BillingMethod = 'Jim.com Manual' | 'Helcim Auto' | 'Other'

export type PlanPreset = {
  id: 'star' | 'premium' | 'website' | 'custom'
  label: string
  amount: number
  paymentLink: string
}

export const PLAN_PRESETS: PlanPreset[] = [
  {
    id: 'star',
    label: 'Social Media Star',
    amount: 250,
    paymentLink: 'https://pay.jim.com/warren-anthony-thompson/Ri0x-CQBHxfLaNy-250.00',
  },
  {
    id: 'premium',
    label: 'Social Media Premium',
    amount: 300,
    paymentLink: 'https://pay.jim.com/warren-anthony-thompson/Ri0x-FBG42T4ukl-300.00',
  },
  {
    id: 'website',
    label: 'Website Basic',
    amount: 350,
    paymentLink: 'https://pay.jim.com/warren-anthony-thompson/Ri0x-a4PJbQSf6i-350.00',
  },
]

export const BILLING_METHODS: BillingMethod[] = ['Jim.com Manual', 'Helcim Auto', 'Other']
export const CUSTOMER_STATUSES: CustomerStatus[] = ['Active', 'Paused', 'Canceled']

export type CustomerItem = {
  id: number
  customerName: string
  businessName: string
  phone: string
  email: string
  plan: string
  monthlyAmount: number
  billingMethod: string
  billingDay: string
  nextDueDate: string
  status: CustomerStatus
  startDate: string
  notes: string
  createdAt: string
}

export type CustomerDraft = {
  customerName: string
  businessName: string
  phone: string
  email: string
  plan: string
  monthlyAmount: string | number
  billingMethod: string
  billingDay: string
  nextDueDate: string
  status: CustomerStatus
  startDate: string
  notes: string
}

function str(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object' && 'value' in (value as Record<string, unknown>)) {
    return str((value as Record<string, unknown>).value)
  }
  return ''
}

function num(value: unknown): number {
  const n = Number(String(value ?? '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

function normalizeStatus(raw: string): CustomerStatus {
  const k = raw.trim().toLowerCase()
  if (k === 'paused' || k === 'hold' || k === 'on hold') return 'Paused'
  if (k === 'canceled' || k === 'cancelled' || k === 'inactive') return 'Canceled'
  return 'Active'
}

function normalizeBillingMethod(raw: string): string {
  const k = raw.trim().toLowerCase()
  if (k.includes('helcim')) return 'Helcim Auto'
  if (k.includes('jim') || k.includes('manual')) return 'Jim.com Manual'
  return raw.trim() || 'Jim.com Manual'
}

/**
 * Convert a Baserow Customers (1399624) row into a typed CustomerItem.
 * Returns null for completely blank placeholder rows.
 */
export function toCustomerItem(row: BaserowRow): CustomerItem | null {
  const customerName = str(row['Customer Name'])
  const businessName = str(row['Business Name'])
  const phone = str(row['Phone'])
  const email = str(row['Email'])
  const plan = str(row['Plan'])
  const monthlyAmount = num(row['Monthly Amount'])
  const billingMethod = normalizeBillingMethod(str(row['Billing Method']))
  const billingDay = str(row['Billing Day'])
  const nextDueDate = str(row['Next Due Date'])
  const rawStatus = str(row['Status'])
  const startDate = str(row['Start Date'])
  const notes = str(row['Notes'])
  const createdAt = str(row['Created At'])

  if (!customerName && !businessName && !phone && !email && !plan && monthlyAmount === 0 && !notes) {
    return null
  }

  return {
    id: row.id,
    customerName,
    businessName,
    phone,
    email,
    plan,
    monthlyAmount,
    billingMethod,
    billingDay,
    nextDueDate,
    status: normalizeStatus(rawStatus),
    startDate,
    notes,
    createdAt,
  }
}

export function parseCustomers(rows: BaserowRow[]): CustomerItem[] {
  const items: CustomerItem[] = []
  for (const r of rows) {
    const item = toCustomerItem(r)
    if (item) items.push(item)
  }
  return items.sort((a, b) => {
    const aDue = a.nextDueDate || '9999-99-99'
    const bDue = b.nextDueDate || '9999-99-99'
    if (aDue !== bDue) return aDue.localeCompare(bDue)
    return (a.customerName || a.businessName).localeCompare(b.customerName || b.businessName)
  })
}

/** Days until YYYY-MM-DD from Pacific today (negative = past due). Null if invalid. */
export function daysUntilDate(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((dateStr || '').trim())
  if (!m) return null
  const today = pacificDateKey()
  const tm = /^(\d{4})-(\d{2})-(\d{2})/.exec(today)
  if (!tm) return null
  const targetUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const todayUtc = Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]))
  return Math.round((targetUtc - todayUtc) / 86_400_000)
}

export function isDueWithinDays(dateStr: string, days = 7): boolean {
  const diff = daysUntilDate(dateStr)
  return diff !== null && diff <= days
}

export function isPastDueDate(dateStr: string): boolean {
  const diff = daysUntilDate(dateStr)
  return diff !== null && diff < 0
}

/** Advance a YYYY-MM-DD date by 1 calendar month, clamping end-of-month cleanly. */
export function addOneMonth(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((dateStr || '').trim())
  if (!m) return pacificDateKey()
  const year = Number(m[1])
  const month = Number(m[2]) - 1
  const day = Number(m[3])
  const targetMonth = month + 1
  const targetYear = year + Math.floor(targetMonth / 12)
  const normMonth = targetMonth % 12
  const maxDay = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(day, maxDay)
  return (
    String(targetYear) +
    '-' +
    String(normMonth + 1).padStart(2, '0') +
    '-' +
    String(clampedDay).padStart(2, '0')
  )
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}

export function matchPaymentLinkForPlan(plan: string, amount: number): string {
  const p = (plan || '').toLowerCase()
  if (p.includes('premium') || amount === 300) return PLAN_PRESETS[1].paymentLink
  if (p.includes('website') || amount === 350) return PLAN_PRESETS[2].paymentLink
  if (p.includes('star') || p.includes('social') || amount === 250) return PLAN_PRESETS[0].paymentLink
  return PLAN_PRESETS[0].paymentLink
}

function toBaserowPayload(draft: Partial<CustomerDraft>, includeCreatedAt = false): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (draft.customerName !== undefined) payload['Customer Name'] = draft.customerName.trim()
  if (draft.businessName !== undefined) payload['Business Name'] = draft.businessName.trim()
  if (draft.phone !== undefined) payload['Phone'] = draft.phone.trim()
  if (draft.email !== undefined) payload['Email'] = draft.email.trim()
  if (draft.plan !== undefined) payload['Plan'] = draft.plan.trim()
  if (draft.monthlyAmount !== undefined) {
    const parsed = num(draft.monthlyAmount)
    payload['Monthly Amount'] = parsed
  }
  if (draft.billingMethod !== undefined) payload['Billing Method'] = draft.billingMethod.trim() || 'Jim.com Manual'
  if (draft.billingDay !== undefined) payload['Billing Day'] = draft.billingDay.trim()
  if (draft.nextDueDate !== undefined) payload['Next Due Date'] = draft.nextDueDate.trim()
  if (draft.status !== undefined) payload['Status'] = draft.status
  if (draft.startDate !== undefined) payload['Start Date'] = draft.startDate.trim()
  if (draft.notes !== undefined) payload['Notes'] = draft.notes.trim()
  if (includeCreatedAt) payload['Created At'] = new Date().toISOString()
  return payload
}

export async function createCustomer(rawToken: string, draft: CustomerDraft): Promise<BaserowRow> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.customers + '/?user_field_names=true',
    {
      method: 'POST',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(toBaserowPayload(draft, true)),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow could not save this customer (' + response.status + ').')
  return (await response.json()) as BaserowRow
}

export async function updateCustomer(
  rawToken: string,
  rowId: number,
  patch: Partial<CustomerDraft>,
): Promise<BaserowRow> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.customers + '/' + rowId + '/?user_field_names=true',
    {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(toBaserowPayload(patch, false)),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow could not update this customer (' + response.status + ').')
  return (await response.json()) as BaserowRow
}
