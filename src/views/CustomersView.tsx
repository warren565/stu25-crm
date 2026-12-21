import { useMemo, useState } from 'react'
import { TextButton } from '../components/ui'
import type { DerivedContact } from '../lib/contacts'
import {
  BILLING_METHODS,
  CUSTOMER_STATUSES,
  PLAN_PRESETS,
  createCustomer,
  daysUntilDate,
  formatCurrency,
  isDueWithinDays,
  isPastDueDate,
  updateCustomer,
  type CustomerDraft,
  type CustomerItem,
  type CustomerStatus,
} from '../lib/customers'
import { pacificDateKey } from '../lib/dates'
import { telHref } from '../lib/links'
import type { BaserowRow } from '../types'

type FilterStatus = 'Active' | 'Paused' | 'Canceled' | 'All'

type Props = {
  token: string
  demo: boolean
  customers: CustomerItem[]
  contacts: DerivedContact[]
  onUpsertLocal: (row: BaserowRow) => void
  onSendInvoice: (customer: CustomerItem) => void
}

function emptyDraft(): CustomerDraft {
  return {
    customerName: '',
    businessName: '',
    phone: '',
    email: '',
    plan: 'Social Media Star',
    monthlyAmount: 250,
    billingMethod: 'Jim.com Manual',
    billingDay: '1st',
    nextDueDate: pacificDateKey(),
    status: 'Active',
    startDate: pacificDateKey(),
    notes: '',
  }
}

function draftFromCustomer(c: CustomerItem): CustomerDraft {
  return {
    customerName: c.customerName,
    businessName: c.businessName,
    phone: c.phone,
    email: c.email,
    plan: c.plan,
    monthlyAmount: c.monthlyAmount,
    billingMethod: c.billingMethod || 'Jim.com Manual',
    billingDay: c.billingDay,
    nextDueDate: c.nextDueDate,
    status: c.status,
    startDate: c.startDate,
    notes: c.notes,
  }
}

function statusPillTone(status: CustomerStatus): string {
  if (status === 'Active') return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
  if (status === 'Paused') return 'border-amber-500/40 bg-amber-500/15 text-amber-200'
  return 'border-zinc-600 bg-zinc-800 text-zinc-400'
}

function dueBadge(nextDueDate: string, status: CustomerStatus): { label: string; tone: string } | null {
  if (status !== 'Active' || !nextDueDate) return null
  const diff = daysUntilDate(nextDueDate)
  if (diff === null) return null
  if (diff < 0) {
    return {
      label: Math.abs(diff) + 'd past due',
      tone: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
    }
  }
  if (diff === 0) {
    return { label: 'Due today', tone: 'border-amber-400/50 bg-amber-400/20 text-amber-200' }
  }
  if (diff <= 7) {
    return {
      label: 'Due in ' + diff + 'd',
      tone: 'border-amber-400/40 bg-amber-400/15 text-amber-200',
    }
  }
  return null
}

export function CustomersView({
  token,
  demo,
  customers,
  contacts,
  onUpsertLocal,
  onSendInvoice,
}: Props) {
  const [filter, setFilter] = useState<FilterStatus>('Active')
  const [query, setQuery] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState<CustomerDraft>(emptyDraft)
  const [contactSearch, setContactSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [formError, setFormError] = useState('')

  const kpis = useMemo(() => {
    const active = customers.filter((c) => c.status === 'Active')
    const mrr = active.reduce((sum, c) => sum + (Number.isFinite(c.monthlyAmount) ? c.monthlyAmount : 0), 0)
    const dueSoon = active.filter((c) => isDueWithinDays(c.nextDueDate, 7)).length
    const jimCount = active.filter((c) => c.billingMethod.toLowerCase().includes('jim')).length
    const helcimCount = active.filter((c) => c.billingMethod.toLowerCase().includes('helcim')).length
    return { activeCount: active.length, mrr, dueSoon, jimCount, helcimCount }
  }, [customers])

  const countsByStatus = useMemo(
    () => ({
      Active: customers.filter((c) => c.status === 'Active').length,
      Paused: customers.filter((c) => c.status === 'Paused').length,
      Canceled: customers.filter((c) => c.status === 'Canceled').length,
      All: customers.length,
    }),
    [customers],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return customers.filter((c) => {
      if (filter !== 'All' && c.status !== filter) return false
      if (!q) return true
      const hay = [c.customerName, c.businessName, c.phone, c.email, c.plan, c.billingMethod, c.notes]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [customers, filter, query])

  const contactChoices = useMemo(() => {
    const q = contactSearch.trim().toLowerCase()
    const list = contacts.filter((c) => !c.isTest)
    if (!q) return list.slice(0, 12)
    return list
      .filter((c) =>
        [c.name, c.business, c.phoneRaw, c.email].join(' ').toLowerCase().includes(q),
      )
      .slice(0, 12)
  }, [contacts, contactSearch])

  function openAdd() {
    setEditingId(null)
    setDraft(emptyDraft())
    setContactSearch('')
    setFormError('')
    setModalOpen(true)
  }

  function openEdit(c: CustomerItem) {
    setEditingId(c.id)
    setDraft(draftFromCustomer(c))
    setContactSearch('')
    setFormError('')
    setModalOpen(true)
  }

  function pickContact(c: DerivedContact) {
    setDraft((prev) => ({
      ...prev,
      customerName: c.name || prev.customerName,
      businessName: c.business || prev.businessName,
      phone: c.phoneRaw || prev.phone,
      email: c.email || prev.email,
    }))
    setContactSearch('')
  }

  function applyPlanPreset(preset: { label: string; amount: number } | 'custom') {
    if (preset === 'custom') {
      setDraft((prev) => ({ ...prev, plan: '' }))
      return
    }
    setDraft((prev) => ({
      ...prev,
      plan: preset.label,
      monthlyAmount: preset.amount,
    }))
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!draft.customerName.trim() && !draft.businessName.trim()) {
      setFormError('Enter a Customer Name or Business Name.')
      return
    }
    setFormError('')
    setSaving(true)
    try {
      if (demo || !token) {
        const syntheticId = editingId ?? Math.max(1000, ...customers.map((c) => c.id)) + 1
        onUpsertLocal({
          id: syntheticId,
          'Customer Name': draft.customerName.trim(),
          'Business Name': draft.businessName.trim(),
          Phone: draft.phone.trim(),
          Email: draft.email.trim(),
          Plan: draft.plan.trim(),
          'Monthly Amount': Number(draft.monthlyAmount) || 0,
          'Billing Method': draft.billingMethod,
          'Billing Day': draft.billingDay.trim(),
          'Next Due Date': draft.nextDueDate.trim(),
          Status: draft.status,
          'Start Date': draft.startDate.trim(),
          Notes: draft.notes.trim(),
          'Created At': new Date().toISOString(),
        })
        setNotice(editingId ? 'Customer updated in Demo Mode.' : 'Customer added in Demo Mode.')
        setModalOpen(false)
        return
      }

      const savedRow = editingId
        ? await updateCustomer(token, editingId, draft)
        : await createCustomer(token, draft)
      onUpsertLocal(savedRow)
      setNotice(editingId ? 'Customer updated.' : 'Customer added to Baserow.')
      setModalOpen(false)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save customer.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Active Recurring</p>
          <p className="mt-1.5 text-2xl font-bold text-white">{kpis.activeCount}</p>
          <p className="mt-0.5 text-xs text-zinc-500">{customers.length} total customers</p>
        </div>

        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-300">Monthly MRR</p>
          <p className="mt-1.5 text-2xl font-bold text-white">{formatCurrency(kpis.mrr)}</p>
          <p className="mt-0.5 text-xs text-emerald-200/70">Active recurring plans</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Due Within 7 Days</p>
          <p className={'mt-1.5 text-2xl font-bold ' + (kpis.dueSoon > 0 ? 'text-amber-300' : 'text-white')}>
            {kpis.dueSoon}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">Ready to invoice</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Billing Mix</p>
          <p className="mt-1.5 text-lg font-bold text-white">
            {kpis.jimCount} Jim.com <span className="text-zinc-500">·</span> {kpis.helcimCount} Helcim
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">Manual vs Auto</p>
        </div>
      </div>

      {notice ? (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-xs font-semibold text-emerald-300">
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Filter pills + search + Add Customer */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2">
          {(['Active', 'Paused', 'Canceled', 'All'] as FilterStatus[]).map((st) => {
            const active = filter === st
            return (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={
                  'inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-semibold ' +
                  (active ? 'bg-white text-zinc-950' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700')
                }
              >
                {st}
                <span
                  className={
                    'ml-1.5 rounded-full px-1.5 text-[10px] font-bold ' +
                    (active ? 'bg-zinc-950/15 text-zinc-950' : 'bg-zinc-900 text-zinc-400')
                  }
                >
                  {countsByStatus[st]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customers..."
            className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:w-56 sm:text-sm"
          />
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            + Add Customer
          </button>
        </div>
      </div>

      {/* Customer list */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center">
          <p className="text-base font-semibold text-white">No customers match this view</p>
          <p className="mt-1 text-sm text-zinc-400">
            Add your first recurring client to track MRR, due dates, and send 1-tap Jim.com invoices.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
          >
            + Add Customer
          </button>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((c) => {
            const callUrl = telHref(c.phone)
            const due = dueBadge(c.nextDueDate, c.status)
            const pastDue = c.status === 'Active' && isPastDueDate(c.nextDueDate)
            return (
              <article
                key={c.id}
                className={
                  'rounded-2xl border bg-zinc-900 p-4 ' +
                  (pastDue ? 'border-rose-500/40' : 'border-zinc-800')
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-white">
                      {c.customerName || c.businessName || 'Unnamed Customer'}
                    </h3>
                    {c.businessName && c.businessName !== c.customerName ? (
                      <p className="truncate text-sm text-zinc-400">{c.businessName}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-base font-bold text-emerald-300">
                      {formatCurrency(c.monthlyAmount)}/mo
                    </span>
                    <span
                      className={
                        'inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ' +
                        statusPillTone(c.status)
                      }
                    >
                      {c.status}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                  {c.plan ? (
                    <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 font-medium">
                      {c.plan}
                    </span>
                  ) : null}
                  <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1">
                    {c.billingMethod || 'Jim.com Manual'}
                  </span>
                  {c.billingDay ? (
                    <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-400">
                      Bills {c.billingDay}
                    </span>
                  ) : null}
                  {c.nextDueDate ? (
                    <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-300">
                      Next due: {c.nextDueDate}
                    </span>
                  ) : null}
                  {due ? (
                    <span className={'rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ' + due.tone}>
                      {due.label}
                    </span>
                  ) : null}
                </div>

                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                  {c.phone ? <span>{c.phone}</span> : null}
                  {c.email ? <span className="truncate">{c.email}</span> : null}
                </div>

                {c.notes ? (
                  <p className="mt-2.5 line-clamp-2 text-xs leading-5 text-zinc-400">{c.notes}</p>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {callUrl ? (
                    <a
                      href={callUrl}
                      className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                    >
                      Call
                    </a>
                  ) : null}
                  <TextButton
                    phone={c.phone}
                    contactName={c.customerName}
                    businessName={c.businessName}
                  />
                  <button
                    type="button"
                    onClick={() => onSendInvoice(c)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 px-3 text-sm font-semibold text-amber-200 hover:bg-amber-400/25"
                  >
                    Send Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm font-semibold text-zinc-200 hover:border-zinc-500"
                  >
                    Edit
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Customer' : 'Add Customer'}
        >
          <div className="max-h-[92svh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">
                {editingId ? 'Edit Customer' : 'Add Recurring Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-10 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300"
              >
                Close
              </button>
            </div>

            {/* Quick Pick from Contacts */}
            {!editingId && contacts.length > 0 ? (
              <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
                <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
                  Pick from Contacts (auto-fill)
                  <input
                    type="search"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder="Type a contact name, business, or phone..."
                    className="mt-1.5 min-h-10 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-base text-white outline-none placeholder:text-zinc-500 sm:text-sm"
                  />
                </label>
                {contactChoices.length > 0 ? (
                  <div className="mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                    {contactChoices.map((c) => (
                      <button
                        key={c.phone}
                        type="button"
                        onClick={() => pickContact(c)}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-emerald-400/50 hover:text-emerald-200"
                      >
                        {c.name || c.business || c.phoneRaw}
                        {c.business && c.business !== c.name ? ' · ' + c.business : ''}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <form className="mt-4 space-y-3" onSubmit={(e) => void handleSave(e)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Customer Name
                  <input
                    type="text"
                    value={draft.customerName}
                    onChange={(e) => setDraft({ ...draft, customerName: e.target.value })}
                    placeholder="Jane Doe"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Business Name
                  <input
                    type="text"
                    value={draft.businessName}
                    onChange={(e) => setDraft({ ...draft, businessName: e.target.value })}
                    placeholder="Desert Bloom Floral"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Phone
                  <input
                    type="tel"
                    value={draft.phone}
                    onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                    placeholder="(702) 555-0199"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Email
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    placeholder="owner@business.com"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              {/* Plan presets */}
              <div>
                <p className="text-xs font-medium text-zinc-300">Plan Preset</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {PLAN_PRESETS.map((p) => {
                    const selected = draft.plan === p.label && Number(draft.monthlyAmount) === p.amount
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPlanPreset(p)}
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
                  <button
                    type="button"
                    onClick={() => applyPlanPreset('custom')}
                    className="min-h-9 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 hover:border-zinc-500"
                  >
                    Custom
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Plan Name
                  <input
                    type="text"
                    value={draft.plan}
                    onChange={(e) => setDraft({ ...draft, plan: e.target.value })}
                    placeholder="Social Media Star"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Monthly Amount ($)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.monthlyAmount}
                    onChange={(e) => setDraft({ ...draft, monthlyAmount: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs font-medium text-zinc-300">
                  Billing Method
                  <select
                    value={draft.billingMethod}
                    onChange={(e) => setDraft({ ...draft, billingMethod: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  >
                    {BILLING_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Billing Day
                  <input
                    type="text"
                    value={draft.billingDay}
                    onChange={(e) => setDraft({ ...draft, billingDay: e.target.value })}
                    placeholder="1st or 15th"
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Status
                  <select
                    value={draft.status}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value as CustomerStatus })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  >
                    {CUSTOMER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Next Due Date
                  <input
                    type="date"
                    value={draft.nextDueDate}
                    onChange={(e) => setDraft({ ...draft, nextDueDate: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-300">
                  Start Date
                  <input
                    type="date"
                    value={draft.startDate}
                    onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                    className="mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-zinc-300">
                Notes
                <textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder="Billing preferences, package details..."
                  className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-base text-white outline-none focus:border-emerald-400 sm:text-sm"
                />
              </label>

              {formError ? (
                <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                  {formError}
                </p>
              ) : null}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-sm font-semibold text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-11 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-zinc-950 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  )
}
