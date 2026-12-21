import { useEffect, useMemo, useState } from 'react'
import {
  addOneMonth,
  daysUntilDate,
  formatCurrency,
  isDueWithinDays,
  matchPaymentLinkForPlan,
  updateCustomer,
  type CustomerItem,
} from '../lib/customers'
import { pacificDateKey } from '../lib/dates'
import {
  JIM_PAYMENT_LINKS,
  buildInvoiceEmail,
  createInvoice,
  effectiveInvoiceStatus,
  isInvoiceDueSoon,
  nextInvoiceNumber,
  queueInvoiceEmail,
  updateInvoice,
  type InvoiceItem,
  type InvoiceStatus,
} from '../lib/invoices'
import type { BaserowRow } from '../types'

type FilterKey = 'All' | 'Due Soon' | 'Draft' | 'Sent' | 'Paid' | 'Overdue'

type Props = {
  token: string
  demo: boolean
  customers: CustomerItem[]
  invoices: InvoiceItem[]
  prefillCustomer?: CustomerItem | null
  onPrefillHandled?: () => void
  onUpsertInvoiceLocal: (row: BaserowRow) => void
  onUpsertCustomerLocal: (row: BaserowRow) => void
  onQueuedEmail?: () => void
}

type ComposerState = {
  editingId: number | null
  customerId: string
  invoiceNumber: string
  customerName: string
  businessName: string
  customerEmail: string
  customerPhone: string
  plan: string
  amount: string
  paymentLink: string
  dueDate: string
  notes: string
  emailSubject: string
  emailBody: string
  emailTouched: boolean
}

function makeComposerFromCustomer(c: CustomerItem, invoices: InvoiceItem[]): ComposerState {
  const invoiceNumber = nextInvoiceNumber(invoices)
  const paymentLink = matchPaymentLinkForPlan(c.plan, c.monthlyAmount)
  const dueDate = c.nextDueDate || pacificDateKey()
  const generated = buildInvoiceEmail({
    invoiceNumber,
    customerName: c.customerName,
    businessName: c.businessName,
    plan: c.plan,
    amount: c.monthlyAmount,
    dueDate,
    paymentLink,
  })
  return {
    editingId: null,
    customerId: String(c.id),
    invoiceNumber,
    customerName: c.customerName,
    businessName: c.businessName,
    customerEmail: c.email,
    customerPhone: c.phone,
    plan: c.plan || 'Social Media Star',
    amount: String(c.monthlyAmount || 250),
    paymentLink,
    dueDate,
    notes: '',
    emailSubject: generated.subject,
    emailBody: generated.body,
    emailTouched: false,
  }
}

function makeBlankComposer(invoices: InvoiceItem[]): ComposerState {
  const invoiceNumber = nextInvoiceNumber(invoices)
  const defaultLink = JIM_PAYMENT_LINKS[0].url
  const dueDate = pacificDateKey()
  const generated = buildInvoiceEmail({
    invoiceNumber,
    customerName: '',
    businessName: '',
    plan: 'Social Media Star',
    amount: 250,
    dueDate,
    paymentLink: defaultLink,
  })
  return {
    editingId: null,
    customerId: '',
    invoiceNumber,
    customerName: '',
    businessName: '',
    customerEmail: '',
    customerPhone: '',
    plan: 'Social Media Star',
    amount: '250',
    paymentLink: defaultLink,
    dueDate,
    notes: '',
    emailSubject: generated.subject,
    emailBody: generated.body,
    emailTouched: false,
  }
}

function makeComposerFromInvoice(inv: InvoiceItem): ComposerState {
  const link = inv.paymentLink || matchPaymentLinkForPlan(inv.plan, inv.amount)
  const generated = buildInvoiceEmail({
    invoiceNumber: inv.invoiceNumber,
    customerName: inv.customerName,
    businessName: inv.businessName,
    plan: inv.plan,
    amount: inv.amount,
    dueDate: inv.dueDate,
    paymentLink: link,
  })
  return {
    editingId: inv.id,
    customerId: '',
    invoiceNumber: inv.invoiceNumber,
    customerName: inv.customerName,
    businessName: inv.businessName,
    customerEmail: inv.customerEmail,
    customerPhone: inv.customerPhone,
    plan: inv.plan,
    amount: String(inv.amount || 0),
    paymentLink: link,
    dueDate: inv.dueDate || pacificDateKey(),
    notes: inv.notes,
    emailSubject: generated.subject,
    emailBody: generated.body,
    emailTouched: false,
  }
}

function statusBadgeTone(st: InvoiceStatus): string {
  if (st === 'Paid') return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
  if (st === 'Sent') return 'border-sky-500/40 bg-sky-500/15 text-sky-300'
  if (st === 'Overdue') return 'border-rose-500/40 bg-rose-500/15 text-rose-200'
  return 'border-zinc-600 bg-zinc-800 text-zinc-300'
}

function findMatchingCustomer(inv: InvoiceItem, customers: CustomerItem[]): CustomerItem | undefined {
  const email = inv.customerEmail.trim().toLowerCase()
  const name = inv.customerName.trim().toLowerCase()
  const biz = inv.businessName.trim().toLowerCase()
  return customers.find((c) => {
    if (email && c.email.trim().toLowerCase() === email) return true
    if (name && c.customerName.trim().toLowerCase() === name) return true
    if (biz && c.businessName.trim().toLowerCase() === biz) return true
    return false
  })
}

export function InvoicesView({
  token,
  demo,
  customers,
  invoices,
  prefillCustomer,
  onPrefillHandled,
  onUpsertInvoiceLocal,
  onUpsertCustomerLocal,
  onQueuedEmail,
}: Props) {
  const [filter, setFilter] = useState<FilterKey>('All')
  const [query, setQuery] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [composer, setComposer] = useState<ComposerState>(() => makeBlankComposer(invoices))
  const [submitting, setSubmitting] = useState<'draft' | 'send' | null>(null)
  const [composerError, setComposerError] = useState('')
  const [notice, setNotice] = useState('')
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [bumpOffer, setBumpOffer] = useState<{ customer: CustomerItem; nextDate: string } | null>(null)
  const [bumping, setBumping] = useState(false)

  useEffect(() => {
    if (!prefillCustomer) return
    setComposer(makeComposerFromCustomer(prefillCustomer, invoices))
    setComposerError('')
    setComposerOpen(true)
    onPrefillHandled?.()
  }, [prefillCustomer, invoices, onPrefillHandled])

  const dueSoonCustomers = useMemo(
    () =>
      customers
        .filter((c) => c.status === 'Active' && isDueWithinDays(c.nextDueDate, 7))
        .sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || '')),
    [customers],
  )

  const filterCounts = useMemo(() => {
    let dueSoon = 0
    let draft = 0
    let sent = 0
    let paid = 0
    let overdue = 0
    for (const inv of invoices) {
      const st = effectiveInvoiceStatus(inv)
      if (isInvoiceDueSoon(inv, 7)) dueSoon += 1
      if (st === 'Draft') draft += 1
      else if (st === 'Sent') sent += 1
      else if (st === 'Paid') paid += 1
      else if (st === 'Overdue') overdue += 1
    }
    return { All: invoices.length, 'Due Soon': dueSoon, Draft: draft, Sent: sent, Paid: paid, Overdue: overdue }
  }, [invoices])

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase()
    return invoices.filter((inv) => {
      const st = effectiveInvoiceStatus(inv)
      if (filter === 'Due Soon' && !isInvoiceDueSoon(inv, 7)) return false
      if (filter !== 'All' && filter !== 'Due Soon' && st !== filter) return false
      if (!q) return true
      const hay = [inv.invoiceNumber, inv.customerName, inv.businessName, inv.customerEmail, inv.plan, inv.notes]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [invoices, filter, query])

  function updateComposerFields(patch: Partial<ComposerState>) {
    setComposer((prev) => {
      const next = { ...prev, ...patch }
      if (!next.emailTouched) {
        const gen = buildInvoiceEmail({
          invoiceNumber: next.invoiceNumber,
          customerName: next.customerName,
          businessName: next.businessName,
          plan: next.plan,
          amount: Number(next.amount) || 0,
          dueDate: next.dueDate,
          paymentLink: next.paymentLink,
        })
        next.emailSubject = gen.subject
        next.emailBody = gen.body
      }
      return next
    })
  }

  function handleSelectCustomer(customerId: string) {
    if (!customerId) {
      updateComposerFields({ customerId: '' })
      return
    }
    const found = customers.find((c) => String(c.id) === customerId)
    if (!found) return
    const link = matchPaymentLinkForPlan(found.plan, found.monthlyAmount)
    updateComposerFields({
      customerId,
      customerName: found.customerName,
      businessName: found.businessName,
      customerEmail: found.email,
      customerPhone: found.phone,
      plan: found.plan || 'Social Media Star',
      amount: String(found.monthlyAmount || 250),
      paymentLink: link,
      dueDate: found.nextDueDate || pacificDateKey(),
    })
  }

  function openNewComposer() {
    setComposer(makeBlankComposer(invoices))
    setComposerError('')
    setComposerOpen(true)
  }

  function openFromCustomer(c: CustomerItem) {
    setComposer(makeComposerFromCustomer(c, invoices))
    setComposerError('')
    setComposerOpen(true)
  }

  function openResend(inv: InvoiceItem) {
    setComposer(makeComposerFromInvoice(inv))
    setComposerError('')
    setComposerOpen(true)
  }

  function resetEmailPreview() {
    setComposer((prev) => {
      const gen = buildInvoiceEmail({
        invoiceNumber: prev.invoiceNumber,
        customerName: prev.customerName,
        businessName: prev.businessName,
        plan: prev.plan,
        amount: Number(prev.amount) || 0,
        dueDate: prev.dueDate,
        paymentLink: prev.paymentLink,
      })
      return { ...prev, emailSubject: gen.subject, emailBody: gen.body, emailTouched: false }
    })
  }

  async function saveOrSend(mode: 'draft' | 'send') {
    if (submitting) return
    if (!composer.customerName.trim() && !composer.businessName.trim()) {
      setComposerError('Enter a Customer Name or Business Name.')
      return
    }
    if (mode === 'send' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(composer.customerEmail.trim())) {
      setComposerError('Enter a valid Customer Email address to send the invoice.')
      return
    }
    setComposerError('')
    setSubmitting(mode)
    const nowIso = new Date().toISOString()
    const status: InvoiceStatus = mode === 'send' ? 'Sent' : 'Draft'

    try {
      if (demo || !token) {
        const syntheticId = composer.editingId ?? Math.max(2000, ...invoices.map((i) => i.id)) + 1
        onUpsertInvoiceLocal({
          id: syntheticId,
          'Invoice Number': composer.invoiceNumber.trim() || nextInvoiceNumber(invoices),
          'Customer Name': composer.customerName.trim(),
          'Business Name': composer.businessName.trim(),
          'Customer Email': composer.customerEmail.trim(),
          'Customer Phone': composer.customerPhone.trim(),
          Plan: composer.plan.trim(),
          Amount: Number(composer.amount) || 0,
          'Payment Link': composer.paymentLink.trim(),
          'Due Date': composer.dueDate.trim(),
          Status: status,
          'Sent At': mode === 'send' ? nowIso : '',
          'Paid At': '',
          Notes: composer.notes.trim(),
          'Created At': nowIso,
        })
        setNotice(
          mode === 'send'
            ? 'Invoice marked Sent in Demo Mode (no real email sent).'
            : 'Invoice draft saved in Demo Mode.',
        )
        setComposerOpen(false)
        return
      }

      const payload = {
        invoiceNumber: composer.invoiceNumber.trim() || nextInvoiceNumber(invoices),
        customerName: composer.customerName.trim(),
        businessName: composer.businessName.trim(),
        customerEmail: composer.customerEmail.trim(),
        customerPhone: composer.customerPhone.trim(),
        plan: composer.plan.trim(),
        amount: Number(composer.amount) || 0,
        paymentLink: composer.paymentLink.trim(),
        dueDate: composer.dueDate.trim(),
        status,
        sentAt: mode === 'send' ? nowIso : '',
        notes: composer.notes.trim(),
      }

      if (mode === 'send') {
        await queueInvoiceEmail(token, {
          toEmail: composer.customerEmail.trim(),
          subject: composer.emailSubject,
          body: composer.emailBody,
          matchedEntity: composer.businessName.trim() || composer.customerName.trim(),
        })
        onQueuedEmail?.()
      }

      const savedRow = composer.editingId
        ? await updateInvoice(token, composer.editingId, payload)
        : await createInvoice(token, payload)

      onUpsertInvoiceLocal(savedRow)
      setNotice(
        mode === 'send'
          ? 'Invoice ' + payload.invoiceNumber + ' sent! Queued in warren@stu25.com outbox.'
          : 'Invoice ' + payload.invoiceNumber + ' saved as Draft.',
      )
      setComposerOpen(false)
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Unable to save or send invoice.')
    } finally {
      setSubmitting(null)
    }
  }

  async function handleMarkPaid(inv: InvoiceItem) {
    const nowIso = new Date().toISOString()
    try {
      if (demo || !token) {
        onUpsertInvoiceLocal({
          id: inv.id,
          'Invoice Number': inv.invoiceNumber,
          'Customer Name': inv.customerName,
          'Business Name': inv.businessName,
          'Customer Email': inv.customerEmail,
          'Customer Phone': inv.customerPhone,
          Plan: inv.plan,
          Amount: inv.amount,
          'Payment Link': inv.paymentLink,
          'Due Date': inv.dueDate,
          Status: 'Paid',
          'Sent At': inv.sentAt,
          'Paid At': nowIso,
          Notes: inv.notes,
          'Created At': inv.createdAt,
        })
      } else {
        const updated = await updateInvoice(token, inv.id, { status: 'Paid', paidAt: nowIso })
        onUpsertInvoiceLocal(updated)
      }
      setNotice('Invoice ' + inv.invoiceNumber + ' marked Paid.')
      const matched = findMatchingCustomer(inv, customers)
      if (matched) {
        const baseDate = matched.nextDueDate || inv.dueDate || pacificDateKey()
        setBumpOffer({ customer: matched, nextDate: addOneMonth(baseDate) })
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not mark invoice as paid.')
    }
  }

  async function handleConfirmBump() {
    if (!bumpOffer || bumping) return
    setBumping(true)
    const { customer, nextDate } = bumpOffer
    try {
      if (demo || !token) {
        onUpsertCustomerLocal({
          id: customer.id,
          'Customer Name': customer.customerName,
          'Business Name': customer.businessName,
          Phone: customer.phone,
          Email: customer.email,
          Plan: customer.plan,
          'Monthly Amount': customer.monthlyAmount,
          'Billing Method': customer.billingMethod,
          'Billing Day': customer.billingDay,
          'Next Due Date': nextDate,
          Status: customer.status,
          'Start Date': customer.startDate,
          Notes: customer.notes,
          'Created At': customer.createdAt,
        })
      } else {
        const updated = await updateCustomer(token, customer.id, { nextDueDate: nextDate })
        onUpsertCustomerLocal(updated)
      }
      setNotice(
        'Updated ' + (customer.customerName || customer.businessName) + ' Next Due Date to ' + nextDate + '.',
      )
      setBumpOffer(null)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not update customer next due date.')
    } finally {
      setBumping(false)
    }
  }

  async function handleCopyLink(inv: InvoiceItem) {
    const link = inv.paymentLink || matchPaymentLinkForPlan(inv.plan, inv.amount)
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopiedId(inv.id)
      window.setTimeout(() => setCopiedId((cur) => (cur === inv.id ? null : cur)), 1800)
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }

  return (
    <section className="min-w-0 space-y-4">
      {/* Due Within 7 Days strip */}
      <div className="min-w-0 overflow-hidden rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-amber-200">
              Due Within 7 Days ({dueSoonCustomers.length})
            </h2>
            <p className="text-xs text-amber-100/75">
              Send Jim.com recurring invoices 1 week before due date with one tap.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewComposer}
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-emerald-500 px-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            + New Invoice
          </button>
        </div>

        {dueSoonCustomers.length === 0 ? (
          <p className="mt-3 text-xs text-amber-100/70">
            No active recurring customers are due within the next 7 days.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {dueSoonCustomers.map((c) => {
              const diff = daysUntilDate(c.nextDueDate)
              const timing =
                diff === null
                  ? c.nextDueDate
                  : diff < 0
                    ? Math.abs(diff) + 'd overdue'
                    : diff === 0
                      ? 'Due today'
                      : 'Due in ' + diff + 'd'
              return (
                <div
                  key={c.id}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-zinc-950/70 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {c.customerName || c.businessName}
                    </p>
                    <p className="truncate text-xs text-zinc-400">
                      {c.plan || 'Recurring'} · {formatCurrency(c.monthlyAmount)} · {timing} ({c.nextDueDate})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFromCustomer(c)}
                    className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 px-3 text-xs font-semibold text-zinc-950 hover:bg-amber-300"
                  >
                    Create Invoice
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {notice ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-xs font-semibold text-emerald-300">
            Dismiss
          </button>
        </div>
      ) : null}

      {bumpOffer ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-sky-400/40 bg-sky-500/15 px-4 py-3 text-sm text-sky-100 sm:flex-row sm:items-center sm:justify-between">
          <span>
            Bump <strong>{bumpOffer.customer.customerName || bumpOffer.customer.businessName}</strong>&apos;s Next Due
            Date +1 month to <strong>{bumpOffer.nextDate}</strong>?
          </span>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled={bumping}
              onClick={() => void handleConfirmBump()}
              className="min-h-10 rounded-xl bg-sky-400 px-3.5 text-xs font-semibold text-zinc-950 disabled:opacity-60"
            >
              {bumping ? 'Updating...' : 'Bump +1 Month'}
            </button>
            <button
              type="button"
              onClick={() => setBumpOffer(null)}
              className="min-h-10 rounded-xl border border-sky-300/40 px-3 text-xs font-semibold text-sky-100"
            >
              Skip
            </button>
          </div>
        </div>
      ) : null}

      {/* Filters + Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2">
          {(['All', 'Due Soon', 'Draft', 'Sent', 'Paid', 'Overdue'] as FilterKey[]).map((key) => {
            const active = filter === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  'inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold ' +
                  (active ? 'bg-white text-zinc-950' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700')
                }
              >
                {key}
                <span
                  className={
                    'ml-1.5 rounded-full px-1.5 text-[10px] font-bold ' +
                    (active ? 'bg-zinc-950/15 text-zinc-950' : 'bg-zinc-900 text-zinc-400')
                  }
                >
                  {filterCounts[key]}
                </span>
              </button>
            )
          })}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search invoices..."
          className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 md:w-56 sm:text-sm"
        />
      </div>

      {/* Invoice list */}
      {filteredInvoices.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center">
          <p className="text-base font-semibold text-white">No invoices in this view</p>
          <p className="mt-1 text-sm text-zinc-400">
            Create an invoice from a recurring customer above or start a new custom invoice.
          </p>
          <button
            type="button"
            onClick={openNewComposer}
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
          >
            + New Invoice
          </button>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredInvoices.map((inv) => {
            const st = effectiveInvoiceStatus(inv)
            return (
              <article key={inv.id} className="min-w-0 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                      {inv.invoiceNumber}
                    </p>
                    <h3 className="mt-0.5 truncate text-base font-semibold text-white">
                      {inv.customerName || inv.businessName || 'Unnamed Client'}
                    </h3>
                    {inv.businessName && inv.businessName !== inv.customerName ? (
                      <p className="truncate text-sm text-zinc-400">{inv.businessName}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-base font-bold text-white">{formatCurrency(inv.amount)}</span>
                    <span
                      className={
                        'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ' +
                        statusBadgeTone(st)
                      }
                    >
                      {st}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-300">
                  {inv.plan ? (
                    <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1">{inv.plan}</span>
                  ) : null}
                  {inv.dueDate ? (
                    <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1">
                      Due: {inv.dueDate}
                    </span>
                  ) : null}
                  {inv.customerEmail ? (
                    <span className="max-w-full truncate rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-400">
                      {inv.customerEmail}
                    </span>
                  ) : null}
                </div>

                {inv.notes ? (
                  <p className="mt-2.5 line-clamp-2 text-xs leading-5 text-zinc-400">{inv.notes}</p>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {st !== 'Paid' ? (
                    <button
                      type="button"
                      onClick={() => void handleMarkPaid(inv)}
                      className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-3.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
                    >
                      Mark Paid
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openResend(inv)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200 hover:bg-sky-500/25"
                  >
                    {st === 'Draft' ? 'Send' : 'Resend'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(inv)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm font-semibold text-zinc-200 hover:border-zinc-500"
                  >
                    {copiedId === inv.id ? 'Copied!' : 'Copy Link'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* + New Invoice Composer Modal */}
      {composerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Invoice Composer"
        >
          <div className="max-h-[92svh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {composer.editingId ? 'Edit / Resend Invoice' : 'New Invoice'}
                </h2>
                <p className="text-xs text-zinc-400">
                  Sends automatically from warren@stu25.com via your CRM email outbox.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="min-h-10 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {/* Pick from Customers */}
              {customers.length > 0 ? (
                <label className="block text-xs font-medium text-zinc-300">
                  Pick from Customers (optional auto-fill)
                  <select
                    value={composer.customerId}
                    onChange={(e) => handleSelectCustomer(e.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  >
                    <option value="">-- Custom client details --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.customerName || c.businessName}
                        {c.businessName && c.businessName !== c.customerName ? ' (' + c.businessName + ')' : ''} —{' '}
                        {formatCurrency(c.monthlyAmount)}/mo
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs font-medium text-zinc-300">
                  Invoice #
                  <input
                    type="text"
                    value={composer.invoiceNumber}
                    onChange={(e) => updateComposerFields({ invoiceNumber: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Amount ($)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={composer.amount}
                    onChange={(e) => updateComposerFields({ amount: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Due Date
                  <input
                    type="date"
                    value={composer.dueDate}
                    onChange={(e) => updateComposerFields({ dueDate: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Customer Name
                  <input
                    type="text"
                    value={composer.customerName}
                    onChange={(e) => updateComposerFields({ customerName: e.target.value })}
                    placeholder="Client name"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Business Name
                  <input
                    type="text"
                    value={composer.businessName}
                    onChange={(e) => updateComposerFields({ businessName: e.target.value })}
                    placeholder="Business name"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Customer Email
                  <input
                    type="email"
                    value={composer.customerEmail}
                    onChange={(e) => updateComposerFields({ customerEmail: e.target.value })}
                    placeholder="client@business.com"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Plan
                  <input
                    type="text"
                    value={composer.plan}
                    onChange={(e) => updateComposerFields({ plan: e.target.value })}
                    placeholder="Social Media Star"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              {/* One-tap Jim.com Payment Link picker */}
              <div>
                <p className="text-xs font-medium text-zinc-300">One-Tap Jim.com Payment Link</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {JIM_PAYMENT_LINKS.map((p) => {
                    const selected = composer.paymentLink === p.url
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          updateComposerFields({
                            plan: p.label,
                            amount: String(p.amount),
                            paymentLink: p.url,
                          })
                        }
                        className={
                          'min-h-9 rounded-xl border px-3 text-xs font-semibold ' +
                          (selected
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-500')
                        }
                      >
                        {p.label} ({formatCurrency(p.amount)})
                      </button>
                    )
                  })}
                </div>
                <input
                  type="url"
                  value={composer.paymentLink}
                  onChange={(e) => updateComposerFields({ paymentLink: e.target.value })}
                  placeholder="https://pay.jim.com/..."
                  className="mt-2 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                />
              </div>

              {/* Email Preview */}
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    Invoice Email Preview
                  </p>
                  {composer.emailTouched ? (
                    <button
                      type="button"
                      onClick={resetEmailPreview}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                    >
                      Reset email text
                    </button>
                  ) : null}
                </div>

                <label className="mt-2 block text-xs font-medium text-zinc-400">
                  Subject
                  <input
                    type="text"
                    value={composer.emailSubject}
                    onChange={(e) =>
                      setComposer((prev) => ({ ...prev, emailSubject: e.target.value, emailTouched: true }))
                    }
                    className="mt-1 min-h-10 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>

                <label className="mt-2 block text-xs font-medium text-zinc-400">
                  Body
                  <textarea
                    rows={9}
                    value={composer.emailBody}
                    onChange={(e) =>
                      setComposer((prev) => ({ ...prev, emailBody: e.target.value, emailTouched: true }))
                    }
                    className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 font-sans text-base leading-6 text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              {composerError ? (
                <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                  {composerError}
                </p>
              ) : null}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-sm font-semibold text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void saveOrSend('draft')}
                  className="min-h-11 rounded-xl border border-zinc-600 bg-zinc-800 px-4 text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-60"
                >
                  {submitting === 'draft' ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void saveOrSend('send')}
                  className="min-h-11 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {submitting === 'send' ? 'Sending...' : 'Send Invoice Email'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
