import { useCallback, useEffect, useMemo, useState } from 'react'
import { EditableName } from '../components/EditableName'
import {
  COLLECTION_MODES,
  LINK_SLOTS,
  LINK_SLOT_LABELS,
  PAYMENT_LINKS_EVENT,
  PAYMENT_METHODS,
  PAYMENT_SERVICES,
  cleanAmount,
  copyText,
  createPayment,
  fetchPayments,
  formatPaidAt,
  isJimMethod,
  money,
  patchPayment,
  readPaymentLinks,
  writePaymentLinks,
  type Payment,
  type PaymentInput,
  type PaymentLinks,
} from '../lib/payments'

type Props = {
  token: string
  demo?: boolean
}

type Filter = 'all' | 'paid' | 'pending' | 'zelle' | 'gym' | 'cash'

const PAGE = 25

const EMPTY_FORM: PaymentInput = {
  clientName: '',
  businessName: '',
  phone: '',
  amount: '350',
  method: 'Zelle',
  service: 'Website ($350)',
  collectionMode: 'Remote Link After Work',
  status: 'Paid',
  notes: '',
}

function statusClass(status: string): string {
  if (status === 'Paid') return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
  if (status === 'Pending') return 'border-amber-400/50 bg-amber-400/15 text-amber-200'
  if (status === 'Partial') return 'border-sky-500/40 bg-sky-500/10 text-sky-300'
  return 'border-zinc-600 bg-zinc-800 text-zinc-300'
}

export function PaymentsView({ token, demo }: Props) {
  const [items, setItems] = useState<Payment[]>([])
  const [tableId, setTableId] = useState<number | null>(null)
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE)
  const [links, setLinks] = useState<PaymentLinks>(readPaymentLinks)
  const [editingSlot, setEditingSlot] = useState<keyof PaymentLinks | null>(null)
  const [slotDraft, setSlotDraft] = useState('')
  const [copiedSlot, setCopiedSlot] = useState<string>('')
  const [logOpen, setLogOpen] = useState(false)
  const [form, setForm] = useState<PaymentInput>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async () => {
    if (demo || !token) {
      setLoading(false)
      setItems([])
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetchPayments(token)
      setTableId(res.tableId)
      setMissing(!res.tableId)
      setItems(res.items)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load payments.')
    } finally {
      setLoading(false)
    }
  }, [token, demo])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const refresh = () => setLinks(readPaymentLinks())
    window.addEventListener(PAYMENT_LINKS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(PAYMENT_LINKS_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const kpis = useMemo(() => {
    const paid = items.filter((p) => p.status === 'Paid')
    const pending = items.filter((p) => p.status === 'Pending' || p.status === 'Partial')
    const byMethod = (m: string) => paid.filter((p) => p.method === m).reduce((s, p) => s + p.amountNum, 0)
    return {
      total: paid.reduce((s, p) => s + p.amountNum, 0),
      paidCount: paid.length,
      pending: pending.reduce((s, p) => s + p.amountNum, 0),
      pendingCount: pending.length,
      zelle: byMethod('Zelle'),
      gym: byMethod('Jim.com'),
      cash: byMethod('Cash'),
    }
  }, [items])

  const counts = useMemo(
    () => ({
      all: items.length,
      paid: items.filter((p) => p.status === 'Paid').length,
      pending: items.filter((p) => p.status === 'Pending' || p.status === 'Partial').length,
      zelle: items.filter((p) => p.method === 'Zelle').length,
      gym: items.filter((p) => p.method === 'Jim.com').length,
      cash: items.filter((p) => p.method === 'Cash').length,
    }),
    [items],
  )

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((p) => {
      if (filter === 'paid' && p.status !== 'Paid') return false
      if (filter === 'pending' && p.status !== 'Pending' && p.status !== 'Partial') return false
      if (filter === 'zelle' && p.method !== 'Zelle') return false
      if (filter === 'gym' && p.method !== 'Jim.com') return false
      if (filter === 'cash' && p.method !== 'Cash') return false
      if (!q) return true
      return [p.clientName, p.businessName, p.phone, p.amount, p.method, p.service, p.collectionMode, p.status, p.notes, p.paymentId]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [items, filter, query])

  useEffect(() => {
    setVisibleCount(PAGE)
  }, [filter, query])

  function startEditSlot(slot: keyof PaymentLinks) {
    setEditingSlot(slot)
    setSlotDraft(links[slot])
  }

  function saveSlot() {
    if (!editingSlot) return
    const v = slotDraft.trim()
    if (v && !/^https:\/\//i.test(v)) {
      setNotice('Payment links must start with https://')
      return
    }
    const next = { ...links, [editingSlot]: v }
    setLinks(next)
    writePaymentLinks(next)
    setEditingSlot(null)
    setNotice('')
  }

  async function copySlot(slot: keyof PaymentLinks) {
    const ok = await copyText(links[slot])
    setCopiedSlot(ok ? slot : 'fail-' + slot)
    window.setTimeout(() => setCopiedSlot(''), 2000)
  }

  function openLog() {
    setForm(EMPTY_FORM)
    setFormError('')
    setLogOpen(true)
  }

  function pickAmount(a: string) {
    const service = a === '350' ? 'Website ($350)' : a === '300' ? 'Social Media ($300/mo)' : 'Social Media ($250/mo)'
    setForm((f) => ({ ...f, amount: a, service }))
  }

  async function submitLog() {
    const amount = cleanAmount(form.amount)
    if (!amount || Number(amount) <= 0) {
      setFormError('Enter an amount, e.g. 350.')
      return
    }
    if (!form.clientName.trim() && !form.businessName.trim()) {
      setFormError('Add a client name or business name.')
      return
    }
    if (!tableId || demo) {
      setFormError(demo ? 'Demo Mode does not write to Baserow.' : 'The private Payments table is not available yet.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const slot = amount === '250.00' ? '250' : amount === '300.00' ? '300' : amount === '350.00' ? '350' : null
      const linkUrl = isJimMethod(form.method) && slot ? links[slot] : ''
      const created = await createPayment(token, tableId, { ...form, amount, linkUrl, loggedBy: 'Warren' })
      setItems((prev) => [created, ...prev])
      setLogOpen(false)
      setNotice('Logged ' + money(created.amountNum) + ' ' + created.method + ' from ' + (created.businessName || created.clientName) + '.')
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not save this payment.')
    } finally {
      setSaving(false)
    }
  }

  async function updateRow(p: Payment, patch: Parameters<typeof patchPayment>[3]) {
    if (!tableId || demo) return
    try {
      const updated = await patchPayment(token, tableId, p.id, patch)
      setItems((prev) => prev.map((x) => (x.id === p.id ? updated : x)))
      setNotice('')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Baserow could not update this payment.')
    }
  }

  function markPaid(p: Payment) {
    void updateRow(p, { Status: 'Paid', Paid_At: p.paidAt || new Date().toISOString() })
  }

  function markPending(p: Payment) {
    void updateRow(p, { Status: 'Pending' })
  }

  const pill = (id: Filter, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setFilter(id)}
      aria-pressed={filter === id}
      className={
        'inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold ' +
        (filter === id ? 'border-emerald-400 bg-emerald-500 text-zinc-950' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
      }
    >
      {label} ({counts[id]})
    </button>
  )

  const chip = (active: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ' +
        (active ? 'border-emerald-400 bg-emerald-500 text-zinc-950' : 'border-zinc-700 bg-zinc-950 text-zinc-200')
      }
    >
      {label}
    </button>
  )

  // Compact, evenly aligned action buttons for the Quick Payment Links slots (iPhone 375–390px).
  const slotBtn =
    'inline-flex h-9 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-center text-xs font-bold leading-none'

  const inputCls =
    'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-emerald-400/40'

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Payments</h2>
          <p className="text-xs text-zinc-400">Who paid, how (Zelle · Jim.com · Cash), and how much · private Baserow</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-200"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={openLog}
            className="min-h-11 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-zinc-950"
          >
            + Log Payment
          </button>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">Total Collected</p>
          <p className="mt-1 text-lg font-bold text-white sm:text-2xl">{money(kpis.total)}</p>
        </div>
        <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Paid Count</p>
          <p className="mt-1 text-lg font-bold text-white sm:text-2xl">{kpis.paidCount}</p>
        </div>
        <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-200">Pending</p>
          <p className="mt-1 text-lg font-bold text-white sm:text-2xl">{money(kpis.pending)}</p>
          <p className="text-[11px] text-zinc-400">{kpis.pendingCount} open</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <span className="inline-flex min-h-9 items-center rounded-full border border-violet-400/40 bg-violet-400/10 px-3 text-xs font-bold text-violet-200">
          Zelle {money(kpis.zelle)}
        </span>
        <span className="inline-flex min-h-9 items-center rounded-full border border-sky-400/40 bg-sky-400/10 px-3 text-xs font-bold text-sky-200">
          Jim.com {money(kpis.gym)}
        </span>
        <span className="inline-flex min-h-9 items-center rounded-full border border-lime-400/40 bg-lime-400/10 px-3 text-xs font-bold text-lime-200">
          Cash {money(kpis.cash)}
        </span>
      </div>

      {/* Quick Payment Links */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-2.5">
        <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-zinc-400">Quick Payment Links</p>
        <div className="grid gap-1.5 sm:grid-cols-3">
          {LINK_SLOTS.map((slot) => {
            const url = links[slot]
            return (
              <div key={slot} className="min-w-0 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-2">
                <div className="flex min-w-0 items-baseline gap-2">
                  <p className="shrink-0 text-sm font-bold leading-tight text-white">{'$' + slot + '.00'}</p>
                  <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-zinc-400">{LINK_SLOT_LABELS[slot]}</p>
                </div>
                {editingSlot === slot ? (
                  <div className="mt-1.5 space-y-1.5">
                    <input
                      type="url"
                      inputMode="url"
                      value={slotDraft}
                      onChange={(e) => setSlotDraft(e.target.value)}
                      placeholder="https://…"
                      aria-label={'$' + slot + ' payment link'}
                      className={inputCls}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={saveSlot} className={slotBtn + ' bg-emerald-500 text-zinc-950'}>
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSlot(null)}
                        className={slotBtn + ' border border-zinc-700 bg-zinc-900 text-zinc-200'}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : url ? (
                  <div className="mt-1 min-w-0 space-y-1.5">
                    <p className="min-w-0 truncate text-xs text-zinc-500">{url}</p>
                    <div className="grid grid-cols-3 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copySlot(slot)}
                        className={
                          slotBtn + ' ' +
                          (copiedSlot === slot ? 'bg-emerald-400 text-zinc-950' : 'bg-emerald-500 text-zinc-950')
                        }
                      >
                        {copiedSlot === slot ? '✓ Copied!' : copiedSlot === 'fail-' + slot ? 'Copy failed' : 'Copy URL'}
                      </button>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={'Open ' + LINK_SLOT_LABELS[slot] + ' payment link'}
                        className={slotBtn + ' border border-sky-400/50 bg-sky-400/10 text-sky-200'}
                      >
                        <span>Open</span>
                        <span aria-hidden="true" className="text-[11px] leading-none">↗</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => startEditSlot(slot)}
                        className={slotBtn + ' border border-zinc-700 bg-zinc-900 text-zinc-200'}
                      >
                        <span aria-hidden="true" className="text-[11px] leading-none">✎</span>
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-zinc-500">Not linked yet — tap Edit to paste link once approved</p>
                )}
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] text-zinc-500">Credit card via Jim.com — customer pays exact listed price.</p>
      </div>

      {/* Filters */}
      <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pill('all', 'All')}
        {pill('paid', 'Paid')}
        {pill('pending', 'Pending')}
        {pill('zelle', 'Zelle')}
        {pill('gym', 'Jim.com')}
        {pill('cash', 'Cash')}
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search client, business, phone, notes…"
        aria-label="Search payments"
        className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2 sm:text-sm"
      />

      {notice ? (
        <div className="rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-100">{notice}</div>
      ) : null}
      {error ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">{error}</div>
      ) : null}
      {loading ? <p className="py-10 text-center text-sm text-zinc-400">Loading payments from Baserow…</p> : null}
      {demo ? <p className="py-10 text-center text-sm text-zinc-400">Payments are not shown in Demo Mode.</p> : null}
      {!loading && missing && !demo ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          The private Payments table has not been set up in Baserow yet.
        </p>
      ) : null}
      {!loading && !missing && !demo && list.length === 0 ? (
        <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 px-4 py-8 text-center text-sm text-zinc-400">
          {items.length === 0 ? 'No payments logged yet. Tap + Log Payment to add the first one.' : 'No payments match this filter.'}
        </p>
      ) : null}

      <ul className="space-y-3">
        {list.slice(0, visibleCount).map((p) => (
          <li key={p.id} className="rounded-2xl border border-zinc-700 bg-zinc-900 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white">
                  <EditableName
                    value={p.businessName}
                    emptyLabel={p.clientName ? '' : 'Add business name'}
                    allowEmpty
                    label="Edit business name"
                    onSave={(next) => void updateRow(p, { Business_Name: next })}
                  />
                </div>
                <div className="text-xs text-zinc-300">
                  <EditableName
                    value={p.clientName}
                    emptyLabel="Add client name"
                    allowEmpty
                    label="Edit client name"
                    onSave={(next) => void updateRow(p, { Client_Name: next })}
                  />
                </div>
                {p.phone ? (
                  <a href={'tel:' + p.phone.replace(/[^0-9+]/g, '')} className="text-xs text-zinc-400 underline-offset-2 hover:underline">
                    {p.phone}
                  </a>
                ) : null}
              </div>
              <div className="shrink-0 text-right">
                <div className="text-lg font-bold text-white">
                  <EditableName
                    value={p.amount}
                    label="Edit amount"
                    onSave={(next) => {
                      const a = cleanAmount(next)
                      if (a) void updateRow(p, { Amount: a })
                    }}
                  />
                </div>
                <span className={'mt-1 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ' + statusClass(p.status)}>
                  {p.status}
                </span>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p.method ? (
                <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
                  {p.method}
                </span>
              ) : null}
              {p.service ? (
                <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
                  {p.service}
                </span>
              ) : null}
              {p.collectionMode ? (
                <span className="inline-flex rounded-full border border-zinc-600 bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
                  {p.collectionMode}
                </span>
              ) : null}
              {p.loggedBy ? (
                <span className="inline-flex rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400">
                  Logged by {p.loggedBy}
                </span>
              ) : null}
            </div>
            {p.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-zinc-400">{p.notes}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {p.status !== 'Paid' ? (
                <button
                  type="button"
                  onClick={() => markPaid(p)}
                  className="min-h-10 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-zinc-950"
                >
                  ✓ Mark Paid
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => markPending(p)}
                  className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300"
                >
                  Mark Pending
                </button>
              )}
              {p.linkUrl && /^https:\/\//i.test(p.linkUrl) ? (
                <a
                  href={p.linkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-10 items-center rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200"
                >
                  Payment link
                </a>
              ) : null}
              <span className="ml-auto text-[11px] text-zinc-500">
                {p.paidAt ? formatPaidAt(p.paidAt) : p.paymentId}
              </span>
            </div>
          </li>
        ))}
      </ul>

      {list.length > visibleCount ? (
        <button
          type="button"
          onClick={() => setVisibleCount((v) => v + PAGE)}
          className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-900 text-sm font-semibold text-zinc-200"
        >
          Load more ({list.length - visibleCount} left)
        </button>
      ) : null}

      {/* + Log Payment sheet */}
      {logOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Log payment">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-700 bg-zinc-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">+ Log Payment</h3>
              <button
                type="button"
                onClick={() => setLogOpen(false)}
                className="min-h-10 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm font-semibold text-zinc-200"
              >
                Close
              </button>
            </div>

            <p className="mb-1 text-xs font-semibold text-zinc-400">Amount</p>
            <div className="mb-2 flex flex-wrap gap-2">
              {chip(cleanAmount(form.amount) === '250.00', '$250', () => pickAmount('250'))}
              {chip(cleanAmount(form.amount) === '300.00', '$300', () => pickAmount('300'))}
              {chip(cleanAmount(form.amount) === '350.00', '$350', () => pickAmount('350'))}
            </div>
            <input
              inputMode="decimal"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="Amount"
              aria-label="Amount"
              className={inputCls + ' mb-3'}
            />

            <p className="mb-1 text-xs font-semibold text-zinc-400">Method</p>
            <div className="mb-3 flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((m) => chip(form.method === m, m, () => setForm((f) => ({ ...f, method: m }))))}
            </div>

            <p className="mb-1 text-xs font-semibold text-zinc-400">How collected</p>
            <div className="mb-3 flex flex-wrap gap-2">
              {COLLECTION_MODES.map((m) => chip(form.collectionMode === m, m, () => setForm((f) => ({ ...f, collectionMode: m }))))}
            </div>

            <p className="mb-1 text-xs font-semibold text-zinc-400">Status</p>
            <div className="mb-3 flex flex-wrap gap-2">
              {chip(form.status === 'Paid', 'Paid', () => setForm((f) => ({ ...f, status: 'Paid' })))}
              {chip(form.status === 'Pending', 'Pending', () => setForm((f) => ({ ...f, status: 'Pending' })))}
            </div>

            <p className="mb-1 text-xs font-semibold text-zinc-400">Service</p>
            <select
              value={form.service}
              onChange={(e) => setForm((f) => ({ ...f, service: e.target.value }))}
              aria-label="Service"
              className={inputCls + ' mb-3'}
            >
              {PAYMENT_SERVICES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={form.businessName}
                onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))}
                placeholder="Business name"
                aria-label="Business name"
                className={inputCls}
              />
              <input
                value={form.clientName}
                onChange={(e) => setForm((f) => ({ ...f, clientName: e.target.value }))}
                placeholder="Client name"
                aria-label="Client name"
                className={inputCls}
              />
            </div>
            <input
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="Phone"
              aria-label="Phone"
              className={inputCls + ' mt-2'}
            />
            <textarea
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Notes"
              aria-label="Notes"
              rows={3}
              className={inputCls + ' mt-2 py-2'}
            />

            {formError ? (
              <div className="mt-3 rounded-xl border border-rose-400/40 bg-rose-400/10 px-3 py-2 text-xs text-rose-100">{formError}</div>
            ) : null}

            <button
              type="button"
              disabled={saving}
              onClick={() => void submitLog()}
              className="mt-3 min-h-12 w-full rounded-xl bg-emerald-500 text-sm font-bold text-zinc-950 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Payment'}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
