import { TABLES, type BaserowRow } from '../types'
import { cleanToken } from './baserow'
import { daysUntilDate, matchPaymentLinkForPlan, PLAN_PRESETS } from './customers'
import { createOutboxRow } from './emails'

const BASEROW_ORIGIN = 'https://api.baserow.io'

export type InvoiceStatus = 'Draft' | 'Sent' | 'Paid' | 'Overdue'

export const JIM_PAYMENT_LINKS = PLAN_PRESETS.map((p) => ({
  id: p.id,
  label: p.label,
  amount: p.amount,
  url: p.paymentLink,
}))

export type InvoiceItem = {
  id: number
  invoiceNumber: string
  customerName: string
  businessName: string
  customerEmail: string
  customerPhone: string
  plan: string
  amount: number
  paymentLink: string
  dueDate: string
  status: InvoiceStatus
  sentAt: string
  paidAt: string
  notes: string
  createdAt: string
}

export type InvoiceDraft = {
  invoiceNumber: string
  customerName: string
  businessName: string
  customerEmail: string
  customerPhone: string
  plan: string
  amount: string | number
  paymentLink: string
  dueDate: string
  status: InvoiceStatus
  sentAt?: string
  paidAt?: string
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

function normalizeInvoiceStatus(raw: string): InvoiceStatus {
  const k = raw.trim().toLowerCase()
  if (k === 'paid') return 'Paid'
  if (k === 'sent') return 'Sent'
  if (k === 'overdue') return 'Overdue'
  return 'Draft'
}

export function toInvoiceItem(row: BaserowRow): InvoiceItem | null {
  const invoiceNumber = str(row['Invoice Number'])
  const customerName = str(row['Customer Name'])
  const businessName = str(row['Business Name'])
  const customerEmail = str(row['Customer Email'])
  const customerPhone = str(row['Customer Phone'])
  const plan = str(row['Plan'])
  const amount = num(row['Amount'])
  const paymentLink = str(row['Payment Link'])
  const dueDate = str(row['Due Date'])
  const rawStatus = str(row['Status'])
  const sentAt = str(row['Sent At'])
  const paidAt = str(row['Paid At'])
  const notes = str(row['Notes'])
  const createdAt = str(row['Created At'])

  if (!invoiceNumber && !customerName && !businessName && !customerEmail && amount === 0 && !plan) {
    return null
  }

  return {
    id: row.id,
    invoiceNumber: invoiceNumber || 'INV-' + row.id,
    customerName,
    businessName,
    customerEmail,
    customerPhone,
    plan,
    amount,
    paymentLink,
    dueDate,
    status: normalizeInvoiceStatus(rawStatus),
    sentAt,
    paidAt,
    notes,
    createdAt,
  }
}

export function parseInvoices(rows: BaserowRow[]): InvoiceItem[] {
  const items: InvoiceItem[] = []
  for (const r of rows) {
    const item = toInvoiceItem(r)
    if (item) items.push(item)
  }
  return items.sort((a, b) => {
    const tA = b.createdAt || b.sentAt || b.dueDate || ''
    const tB = a.createdAt || a.sentAt || a.dueDate || ''
    if (tA !== tB) return tA.localeCompare(tB)
    return b.id - a.id
  })
}

/** Effective display status: a Sent invoice past its Due Date surfaces as Overdue. */
export function effectiveInvoiceStatus(item: InvoiceItem): InvoiceStatus {
  if (item.status === 'Paid' || item.status === 'Draft') return item.status
  if (item.status === 'Overdue') return 'Overdue'
  const diff = daysUntilDate(item.dueDate)
  if (diff !== null && diff < 0) return 'Overdue'
  return 'Sent'
}

export function isInvoiceDueSoon(item: InvoiceItem, days = 7): boolean {
  const st = effectiveInvoiceStatus(item)
  if (st === 'Paid') return false
  const diff = daysUntilDate(item.dueDate)
  return diff !== null && diff <= days
}

/** Auto-generate the next clean invoice number, e.g. INV-2026-001. */
export function nextInvoiceNumber(existing: InvoiceItem[]): string {
  const year = new Date().getFullYear()
  const prefix = 'INV-' + year + '-'
  let maxSeq = 0
  for (const inv of existing) {
    const m = /^INV-(d{4})-(d+)$/i.exec((inv.invoiceNumber || '').trim())
    if (m && Number(m[1]) === year) {
      const seq = Number(m[2])
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq
    }
  }
  return prefix + String(maxSeq + 1).padStart(3, '0')
}

export function buildInvoiceEmail(draft: {
  invoiceNumber: string
  customerName: string
  businessName: string
  plan: string
  amount: number
  dueDate: string
  paymentLink: string
}): { subject: string; body: string } {
  const amountStr = Number.isFinite(draft.amount) ? '$' + draft.amount.toFixed(2) : '$0.00'
  const planLabel = draft.plan.trim() || 'Stu 25 Services'
  const firstName = (draft.customerName || '').trim().split(/\s+/)[0] || 'there'
  const link = draft.paymentLink.trim() || matchPaymentLinkForPlan(draft.plan, draft.amount)
  const dueLine = draft.dueDate.trim() ? 'Due Date: ' + draft.dueDate.trim() : 'Due Date: Upon receipt'
  const businessLine = draft.businessName.trim() ? 'Business: ' + draft.businessName.trim() + '\n' : ''

  const subject =
    'Invoice ' +
    (draft.invoiceNumber.trim() || 'Stu 25') +
    ' — ' +
    planLabel +
    ' (' +
    amountStr +
    ')'

  const body = [
    'Hi ' + firstName + ',',
    '',
    'Here is your upcoming Stu 25 invoice. You can pay securely in one tap using the link below:',
    '',
    'Invoice #: ' + (draft.invoiceNumber.trim() || 'Stu 25'),
    ...(businessLine ? [businessLine.trim()] : []),
    'Plan: ' + planLabel,
    'Amount Due: ' + amountStr,
    dueLine,
    '',
    'Pay online here:',
    link,
    '',
    'Reply directly to this email if you have any questions — appreciate you working with us!',
    '',
    'Warren Thompson',
    'Head of Operations',
    'Stu 25 (stu25.com)',
  ].join('\n')

  return { subject, body }
}

function toBaserowPayload(draft: Partial<InvoiceDraft>, includeCreatedAt = false): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (draft.invoiceNumber !== undefined) payload['Invoice Number'] = draft.invoiceNumber.trim()
  if (draft.customerName !== undefined) payload['Customer Name'] = draft.customerName.trim()
  if (draft.businessName !== undefined) payload['Business Name'] = draft.businessName.trim()
  if (draft.customerEmail !== undefined) payload['Customer Email'] = draft.customerEmail.trim()
  if (draft.customerPhone !== undefined) payload['Customer Phone'] = draft.customerPhone.trim()
  if (draft.plan !== undefined) payload['Plan'] = draft.plan.trim()
  if (draft.amount !== undefined) payload['Amount'] = num(draft.amount)
  if (draft.paymentLink !== undefined) {
    const cleanUrl = draft.paymentLink.trim()
    payload['Payment Link'] = cleanUrl
  }
  if (draft.dueDate !== undefined) payload['Due Date'] = draft.dueDate.trim()
  if (draft.status !== undefined) payload['Status'] = draft.status
  if (draft.sentAt !== undefined) payload['Sent At'] = draft.sentAt.trim()
  if (draft.paidAt !== undefined) payload['Paid At'] = draft.paidAt.trim()
  if (draft.notes !== undefined) payload['Notes'] = draft.notes.trim()
  if (includeCreatedAt) payload['Created At'] = new Date().toISOString()
  return payload
}

export async function createInvoice(rawToken: string, draft: InvoiceDraft): Promise<BaserowRow> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.invoices + '/?user_field_names=true',
    {
      method: 'POST',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(toBaserowPayload(draft, true)),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow could not save this invoice (' + response.status + ').')
  return (await response.json()) as BaserowRow
}

export async function updateInvoice(
  rawToken: string,
  rowId: number,
  patch: Partial<InvoiceDraft>,
): Promise<BaserowRow> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const response = await fetch(
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.invoices + '/' + rowId + '/?user_field_names=true',
    {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(toBaserowPayload(patch, false)),
      cache: 'no-store',
    },
  )
  if (!response.ok) throw new Error('Baserow could not update this invoice (' + response.status + ').')
  return (await response.json()) as BaserowRow
}

/**
 * Queue the invoice email in Baserow Emails (1399311) with Status "Outbox_Pending"
 * using the exact same outbox schema as the Emails tab composer, so the live
 * email outbox webhook sends it automatically from warren@stu25.com.
 */
export async function queueInvoiceEmail(
  rawToken: string,
  input: {
    toEmail: string
    subject: string
    body: string
    matchedEntity?: string
  },
): Promise<void> {
  const to = input.toEmail.trim()
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error('Enter a valid customer email address before sending.')
  }
  await createOutboxRow(rawToken, TABLES.emails, {
    threadId: 'outbox-' + Date.now() + '-new',
    toEmail: to,
    subject: input.subject.trim() || 'Invoice from Stu 25',
    body: input.body.trim(),
    network: 'In-Network',
    matchedEntity: (input.matchedEntity || '').trim(),
  })
}
