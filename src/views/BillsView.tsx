import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  geminiSnapshotVerifiedAt,
  BILLS_SNAPSHOT,
  type BillsSnapshot,
  CATEGORY_LABELS,
  dateInputValue,
  fetchLatestBills,
  formatBillDate,
  formatMoney,
  hasLocalChanges,
  mergeBills,
  readBillsState,
  writeBillsState,
  type BillCategory,
  type BillEdit,
  type BillsLocalState,
  type BillItem,
  type MergedBill,
} from '../lib/bills'
import {
  GEMINI_BURN_NOTE,
  GEMINI_PREPAID_ADDED,
  GEMINI_PREPAID_USED,
  geminiVerifiedLabel,
  GEMINI_RATE_PER_MINUTE,
  computeGeminiUsage,
  formatSinceLabel,
  formatUsd2,
  readGeminiBaseline,
  writeGeminiBaseline,
  type GeminiBaseline,
  type GeminiUsage,
} from '../lib/geminiBurn'
import type { BaserowRow } from '../types'
import {
  PersonalBillModal,
  PersonalExpenses,
  newPersonalId,
  personalFromDraft,
  usePersonalBills,
  type ExpenseSection,
  type PersonalBillDraft,
} from './PersonalExpenses'
import { formatSheetMoney, sumPersonal } from '../lib/personalBills'

type SectionFilter = 'all' | ExpenseSection

type Filter = 'all' | BillCategory

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'api', label: 'API Budgets' },
  { id: 'resets', label: 'Subscriptions' },
  { id: 'tools', label: 'Other Bills' },
]

const CATEGORY_ORDER: BillCategory[] = ['api', 'resets', 'tools']

function SummaryTile({ label, value, sub, tone = 'default' }: { label: string; value: string; sub?: string; tone?: 'default' | 'amber' }) {
  return (
    <div className={'rounded-2xl border p-3 ' + (tone === 'amber' ? 'border-amber-400/40 bg-amber-400/10' : 'border-zinc-800 bg-zinc-900')}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-400">{label}</p>
      <p className="mt-1 text-xl font-semibold text-white">{value}</p>
      {sub ? <p className="mt-1 text-[11px] leading-snug text-zinc-400">{sub}</p> : null}
    </div>
  )
}

function geminiTone(remaining: number): { text: string; bar: string } {
  if (remaining < 0.5) return { text: 'text-rose-300', bar: 'bg-rose-500' }
  if (remaining < 1.5) return { text: 'text-amber-200', bar: 'bg-amber-400' }
  return { text: 'text-emerald-300', bar: 'bg-emerald-500' }
}

function GeminiBurnPanel({ usage, verifiedAt }: { usage: GeminiUsage; verifiedAt: string }) {
  const tone = geminiTone(usage.estimatedRemaining)
  const pct = usage.baselineAmount > 0 ? Math.max(0, Math.min(100, (usage.estimatedRemaining / usage.baselineAmount) * 100)) : 0
  const agents = (['War', 'Michelle', 'Kelly'] as const)
    .filter((a) => usage.byAgent[a].calls > 0)
    .map((a) => a + ' ' + usage.byAgent[a].calls)
    .join(' · ')
  return (
    <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <p className="text-[11px] uppercase tracking-wide text-zinc-500">Estimated remaining</p>
      <p className={'text-2xl font-bold ' + tone.text}>
        {formatUsd2(usage.estimatedRemaining)}{' '}
        <span className="text-sm font-semibold text-zinc-400">
          of {formatUsd2(usage.baselineAmount)} {usage.recalibrated ? 'recalibrated' : 'verified ' + geminiVerifiedLabel(verifiedAt)}
        </span>
      </p>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Gemini prepaid remaining">
        <div className={'h-full rounded-full transition-all ' + tone.bar} style={{ width: pct + '%' }} />
      </div>
      <p className="mt-2 text-sm font-semibold text-zinc-100">
        {usage.calls} call{usage.calls === 1 ? '' : 's'} · {usage.minutes.toFixed(1)} min since {formatSinceLabel(usage.sinceMs)} · ~
        {formatUsd2(usage.estimatedSpend)} est. burn
      </p>
      {agents ? <p className="mt-0.5 text-[11px] text-zinc-400">{agents}</p> : null}
      <p className="mt-1 text-[11px] leading-snug text-zinc-500">
        {GEMINI_BURN_NOTE}. Rate: gemini-live-duplex-1 audio session {formatUsd2(GEMINI_RATE_PER_MINUTE)}/min (Google pricing);
        counts War, Michelle &amp; Kelly calls recorded after the balance check (earlier usage is already in the verified balance). Thinking tokens are extra.
      </p>
    </div>
  )
}

function BillCard({
  item,
  onEdit,
  onDelete,
  geminiUsage,
  geminiVerifiedAt,
}: {
  item: MergedBill
  onEdit: () => void
  onDelete?: () => void
  geminiVerifiedAt?: string
  geminiUsage?: GeminiUsage
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const dateText = formatBillDate(item)
  const showAmount = item.amount != null || item.kind === 'bill' || item.kind === 'balance' || item.kind === 'prepaid'
  return (
    <article className="relative rounded-2xl border border-zinc-800 bg-zinc-900 p-4 pb-14">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-base font-semibold text-white">{item.name}</h4>
          {item.plan ? <p className="text-xs text-zinc-400">{item.plan}</p> : null}
        </div>
        {item.edited ? (
          <span className="shrink-0 rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-200">
            Edited
          </span>
        ) : item.verified ? (
          <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
            Verified
          </span>
        ) : (
          <span className="shrink-0 rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
            Set manually
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {showAmount ? (
          <div>
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">{geminiUsage ? (geminiUsage.recalibrated ? 'Recalibrated balance' : item.edited ? 'Edited balance' : 'Verified balance') : item.amountLabel || 'Amount'}</p>
            <p className="text-lg font-semibold text-white">{item.amount == null ? '—' : formatMoney(item.amount, item.currency)}</p>
          </div>
        ) : null}
        {item.usageLabel || item.usagePercent != null ? (
          <div>
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">Usage</p>
            <p className="text-lg font-semibold text-white">{item.usagePercent != null ? item.usagePercent + '% used' : item.usageLabel}</p>
          </div>
        ) : null}
        {item.dateLabel || dateText ? (
          <div className={showAmount || item.usagePercent != null ? '' : 'col-span-2'}>
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">{item.dateLabel || 'Date'}</p>
            <p className={'text-sm font-semibold ' + (dateText ? 'text-white' : 'text-amber-200')}>{dateText || 'Not set'}</p>
          </div>
        ) : null}
      </div>

      {item.usagePercent != null ? (
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: Math.max(0, Math.min(100, item.usagePercent)) + '%' }} />
        </div>
      ) : null}

      {geminiUsage ? <GeminiBurnPanel usage={geminiUsage} verifiedAt={geminiVerifiedAt ?? geminiSnapshotVerifiedAt()} /> : null}

      {item.status ? (
        <p className={'mt-3 text-sm ' + (item.needsEdit && !item.edited ? 'font-semibold text-amber-200' : 'text-zinc-200')}>{item.status}</p>
      ) : null}
      {item.notes ? <p className="mt-1 text-xs leading-relaxed text-zinc-400">{item.notes}</p> : null}
      {item.checkedLabel ? <p className="mt-1 text-[11px] text-zinc-500">Checked {item.checkedLabel}</p> : null}

      <div className="absolute bottom-3 right-3 flex items-center gap-2">
        {onDelete ? (
          confirmDelete ? (
            <span className="inline-flex items-center gap-1">
              <span className="text-xs text-rose-300">Delete?</span>
              <button type="button" onClick={onDelete} className="inline-flex min-h-10 items-center rounded-xl bg-rose-500 px-3 text-sm font-semibold text-white">
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="inline-flex min-h-10 items-center rounded-xl border border-zinc-600 px-3 text-sm font-semibold text-zinc-200"
              >
                No
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex min-h-10 items-center rounded-xl border border-rose-500/50 px-3 text-sm font-semibold text-rose-300"
            >
              Delete
            </button>
          )
        ) : null}
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex min-h-10 items-center rounded-xl border border-zinc-600 bg-zinc-800 px-4 text-sm font-semibold text-zinc-100"
        >
          Edit
        </button>
      </div>
    </article>
  )
}

type Draft = {
  name: string
  category: BillCategory
  plan: string
  amount: string
  date: string
  status: string
  notes: string
}

function toDraft(item: MergedBill): Draft {
  return {
    name: item.name,
    category: item.category,
    plan: item.plan ?? '',
    amount: item.amount == null ? '' : String(item.amount),
    date: dateInputValue(item.date),
    status: item.status ?? '',
    notes: item.notes ?? '',
  }
}

const inputCls = 'mt-1 w-full min-h-11 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-emerald-400'

function EditSheet({
  item,
  isNew,
  onSave,
  onDelete,
  onClose,
}: {
  item: MergedBill
  isNew: boolean
  onSave: (draft: Draft) => void
  onDelete?: () => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(item))
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  const set = (key: keyof Draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }))
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center" onClick={onClose}>
      <div
        className="max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">{isNew ? 'Add Bill' : 'Edit ' + item.name}</h3>
          <button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-200">
            Close
          </button>
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            onSave(draft)
          }}
        >
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Name
            <input className={inputCls} value={draft.name} onChange={(e) => set('name')(e.target.value)} required />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Category
            <select className={inputCls} value={draft.category} onChange={(e) => set('category')(e.target.value)}>
              {CATEGORY_ORDER.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Plan
            <input className={inputCls} value={draft.plan} onChange={(e) => set('plan')(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              {item.kind === 'balance' || item.kind === 'prepaid' ? 'Remaining / balance ($)' : 'Amount ($)'}
              <input
                className={inputCls}
                value={draft.amount}
                onChange={(e) => set('amount')(e.target.value)}
                inputMode="decimal"
                placeholder="e.g. 5.00"
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              {item.dateLabel || 'Pay / reset date'}
              <input className={inputCls} type="date" value={draft.date} onChange={(e) => set('date')(e.target.value)} />
            </label>
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Status
            <input className={inputCls} value={draft.status} onChange={(e) => set('status')(e.target.value)} />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Notes
            <textarea className={inputCls + ' min-h-24 py-2'} value={draft.notes} onChange={(e) => set('notes')(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" className="min-h-12 flex-1 rounded-xl bg-emerald-500 px-4 text-base font-semibold text-zinc-950">
              Save
            </button>
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="min-h-12 rounded-xl border border-rose-500/50 px-4 text-sm font-semibold text-rose-300"
              >
                Remove
              </button>
            ) : null}
          </div>
          <p className="text-[11px] text-zinc-500">Saved on this phone only (browser storage). Use “Reset to synced” to restore the verified snapshot.</p>
        </form>
      </div>
    </div>
  )
}

function parseAmount(value: string): number | null {
  const cleaned = value.replace(/[^0-9.-]/g, '')
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

export function BillsView({ recordings = [] }: { recordings?: BaserowRow[] }) {
  // Snapshot shown on screen: the bundled one until Sync pulls a fresher ./bills.json.
  const [snapshot, setSnapshot] = useState<BillsSnapshot>(BILLS_SNAPSHOT)
  const [syncing, setSyncing] = useState(false)
  const [syncStatus, setSyncStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const syncingRef = useRef(false)
  const [state, setState] = useState<BillsLocalState>(readBillsState)
  // Verified-balance time from the synced Gemini item (Google Cloud Billing sync), not a hardcoded constant.
  const geminiVerifiedAt = geminiSnapshotVerifiedAt(snapshot)
  const geminiVerifiedText = geminiVerifiedLabel(geminiVerifiedAt)
  const [geminiBaseline, setGeminiBaseline] = useState<GeminiBaseline | null>(() => readGeminiBaseline(geminiSnapshotVerifiedAt(snapshot)))
  const [filter, setFilter] = useState<Filter>('all')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [section, setSection] = useState<SectionFilter>('all')
  const [addingPersonal, setAddingPersonal] = useState(false)
  const personal = usePersonalBills()

  function save(next: BillsLocalState) {
    setState(next)
    writeBillsState(next)
  }

  useEffect(() => {
    function onStorage() {
      setState(readBillsState(snapshot))
      setGeminiBaseline(readGeminiBaseline(geminiSnapshotVerifiedAt(snapshot)))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [snapshot])

  // Manual Sync: pull the latest deployed ./bills.json (cache-busted) and re-read saved
  // local edits from this browser. Saved Personal / Business edits are never cleared.
  const syncBills = useCallback(async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    setSyncing(true)
    setSyncStatus(null)
    try {
      const fresh = await fetchLatestBills()
      setSnapshot(fresh)
      setState(readBillsState(fresh))
      setGeminiBaseline(readGeminiBaseline(geminiSnapshotVerifiedAt(fresh)))
      personal.reload()
      const now = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
      const gem = fresh.items.find((i) => i.id === 'gemini')
      const tw = fresh.items.find((i) => i.id === 'twilio')
      const gemText = gem?.verifiedAt ? ' · Gemini verified ' + (gem.checkedLabel || geminiVerifiedLabel(gem.verifiedAt)) : ''
      const twText = tw?.amount != null ? ' · Twilio ' + formatUsd2(tw.amount) : ''
      setSyncStatus({
        tone: 'ok',
        text: 'Synced · Updated ' + (fresh.syncedLabel || fresh.syncedAt || 'just now') + gemText + twText + ' · checked ' + now + ' PT',
      })
    } catch (err) {
      const reason = err instanceof Error && err.message ? err.message : 'network error'
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false
      setSyncStatus({
        tone: 'error',
        text: 'Sync failed (' + (offline ? 'offline' : reason) + '). Showing the last loaded bills.',
      })
    } finally {
      syncingRef.current = false
      setSyncing(false)
    }
  }, [personal])

  const items = useMemo(() => mergeBills(snapshot, state), [state, snapshot])
  const byId = (id: string) => items.find((i) => i.id === id)
  const twilio = byId('twilio')
  const gemini = byId('gemini')
  const snapshotGeminiAmount = snapshot.items.find((i) => i.id === 'gemini')?.amount ?? null
  const geminiUsage = useMemo(
    () =>
      computeGeminiUsage(recordings, {
        baseline: geminiBaseline,
        // An edited Gemini amount without a stored baseline time still sets the starting balance.
        snapshotAmount: geminiBaseline ? snapshotGeminiAmount : (gemini?.amount ?? snapshotGeminiAmount),
        verifiedAt: geminiVerifiedAt,
      }),
    [recordings, geminiBaseline, gemini?.amount, snapshotGeminiAmount, geminiVerifiedAt],
  )
  const hasRecordings = recordings.length > 0

  const personalTotal = sumPersonal(personal.state.items)
  const businessMonthlyTotal = items.reduce((sum, i) => {
    if (i.monthly != null) return sum + i.monthly
    if (i.custom && i.amount != null && i.amount > 0) return sum + i.amount
    return sum
  }, 0)
  const knownMonthly = items.filter((i) => i.category === 'tools' && i.amount != null && i.amount > 0)
  const knownMonthlyTotal = knownMonthly.reduce((sum, i) => sum + (i.amount ?? 0), 0)
  const unknownBills = items.filter((i) => i.category === 'tools' && i.amount == null).length

  // Next upcoming dated reset/pay among resets & plans and tools.
  const todayKey = dateInputValue(new Date().toISOString())
  const upcoming = items
    .filter((i) => i.date && i.category === 'resets')
    .map((i) => ({ item: i, key: dateInputValue(i.date) }))
    .filter((x) => x.key && x.key >= todayKey)
    .sort((a, b) => (a.key < b.key ? -1 : 1))[0]

  const editing = editingId ? byId(editingId) : undefined

  function saveEdit(id: string, draft: Draft) {
    const isAdded = state.added.some((a) => a.id === id)
    const amount = parseAmount(draft.amount)
    if (isAdded) {
      save({
        ...state,
        added: state.added.map((a) =>
          a.id === id
            ? { ...a, name: draft.name.trim() || a.name, category: draft.category, plan: draft.plan, amount, date: draft.date, status: draft.status, notes: draft.notes }
            : a,
        ),
      })
    } else {
      const edit: BillEdit = {
        name: draft.name.trim() || undefined,
        category: draft.category,
        plan: draft.plan,
        amount,
        date: draft.date,
        status: draft.status,
        notes: draft.notes,
      }
      const original = snapshot.items.find((i) => i.id === id)
      // Keep the snapshot's precise datetime if the date wasn't changed.
      if (original && draft.date === dateInputValue(original.date)) edit.date = original.date ?? ''
      if (edit.name === undefined && original) edit.name = original.name
      save({ ...state, edits: { ...state.edits, [id]: edit }, editedAt: { ...(state.editedAt ?? {}), [id]: new Date().toISOString() } })
      if (id === 'gemini' && amount != null) {
        const before = gemini?.amount ?? null
        if (before == null || Math.abs(before - amount) > 1e-9) {
          const next = { at: new Date().toISOString(), amount }
          writeGeminiBaseline(next)
          setGeminiBaseline(next)
        }
      }
    }
    setEditingId(null)
  }

  function addBill(draft: Draft) {
    const id = 'custom-' + Date.now().toString(36)
    const item: BillItem = {
      id,
      name: draft.name.trim() || 'New bill',
      category: draft.category,
      kind: 'bill',
      plan: draft.plan,
      amount: parseAmount(draft.amount),
      amountLabel: 'Amount',
      currency: 'USD',
      dateLabel: 'Pay / reset date',
      date: draft.date,
      status: draft.status,
      notes: draft.notes,
      custom: true,
    }
    save({ ...state, added: [...state.added, item] })
    setAdding(false)
  }

  function addBusinessFromDraft(d: PersonalBillDraft) {
    const amount = parseAmount(d.amount)
    const item: BillItem = {
      id: 'custom-' + Date.now().toString(36),
      name: d.name.trim() || 'New bill',
      category: 'tools',
      kind: 'bill',
      plan: d.category.trim(),
      amount,
      amountLabel: 'Amount',
      currency: 'USD',
      dateLabel: 'Due',
      date: '',
      dateText: d.due.trim() || undefined,
      status: d.paid ? 'PAID' : '',
      notes: d.notes.trim(),
      custom: true,
      monthly: amount,
    }
    save({ ...state, added: [...state.added, item] })
  }

  function removeItem(id: string) {
    if (state.added.some((a) => a.id === id)) {
      save({ ...state, added: state.added.filter((a) => a.id !== id) })
    } else {
      const edits = { ...state.edits }
      delete edits[id]
      save({ ...state, edits, deleted: [...state.deleted, id] })
    }
    setEditingId(null)
  }

  const newItem: MergedBill = {
    id: 'new',
    name: '',
    category: 'tools',
    kind: 'bill',
    amountLabel: 'Amount',
    dateLabel: 'Pay / reset date',
    edited: false,
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-white">Bills</h2>
          <p className="text-sm text-zinc-400">Synced snapshot {snapshot.syncedLabel} · Pacific Time</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void syncBills()}
            disabled={syncing}
            aria-busy={syncing}
            data-testid="bills-sync"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#9999ff]/70 bg-[#9999ff]/15 px-3 text-sm font-semibold text-[#c7c7ff] disabled:opacity-60"
          >
            <span aria-hidden="true" className={'inline-block text-base leading-none ' + (syncing ? 'animate-spin' : '')}>
              ↻
            </span>
            {syncing ? 'Syncing...' : 'Sync'}
          </button>
          <button
            type="button"
            onClick={() => setAddingPersonal(true)}
            className="inline-flex min-h-11 items-center rounded-xl bg-amber-400 px-3 text-sm font-semibold text-zinc-950"
          >
            + Add Bill
          </button>
        </div>
      </div>
      {syncStatus ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="bills-sync-status"
          className={
            '-mt-3 rounded-xl border px-3 py-2 text-sm ' +
            (syncStatus.tone === 'ok'
              ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
              : 'border-rose-400/40 bg-rose-400/10 text-rose-200')
          }
        >
          {syncStatus.text}
        </p>
      ) : null}

      <div className="grid grid-cols-3 gap-2 md:gap-3" data-testid="bills-summary">
        <SummaryTile label="Personal Monthly Total" value={formatSheetMoney(personalTotal)} sub={personal.state.items.length + ' personal bills'} />
        <SummaryTile label="Business Monthly Total" value={formatSheetMoney(businessMonthlyTotal)} sub="Known recurring Stu 25 costs" />
        <SummaryTile label="Combined Total" value={formatSheetMoney(personalTotal + businessMonthlyTotal)} sub="Personal + Business per month" tone="amber" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Expense sections">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'personal', label: 'Personal Expenses' },
            { id: 'business', label: 'Business Expenses' },
          ] as { id: SectionFilter; label: string }[]
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={section === s.id}
            onClick={() => setSection(s.id)}
            className={
              'min-h-11 shrink-0 rounded-xl border px-4 text-sm font-bold ' +
              (section === s.id ? 'border-[#9999ff] bg-[#9999ff] text-black' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
            }
          >
            {s.label}
          </button>
        ))}
      </div>

      {section !== 'business' ? <PersonalExpenses state={personal.state} save={personal.save} onAdd={() => setAddingPersonal(true)} /> : null}

      {section !== 'personal' ? (
      <div className="space-y-5 border-t border-zinc-800 pt-5" data-testid="business-expenses">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-white">Business Expenses</h3>
          <p className="text-sm text-zinc-400">Stu 25 · Bills &amp; Budget · Synced snapshot {snapshot.syncedLabel} · Pacific Time</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex min-h-10 items-center rounded-xl border border-amber-400/60 px-3 text-sm font-semibold text-amber-200"
        >
          + Add Business Bill
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SummaryTile
          label="Twilio balance"
          value={twilio?.amount == null ? '—' : formatMoney(twilio.amount, twilio.currency)}
          sub={twilio?.edited ? 'Edited on this phone' : twilio?.checkedLabel ? 'Live · ' + twilio.checkedLabel : ''}
        />
        <SummaryTile
          label={hasRecordings && geminiUsage.calls > 0 ? 'Gemini est. remaining' : 'Gemini balance'}
          value={
            hasRecordings
              ? formatUsd2(geminiUsage.estimatedRemaining)
              : gemini?.amount == null
                ? '—'
                : formatMoney(gemini.amount, gemini.currency)
          }
          sub={
            hasRecordings && geminiUsage.calls > 0
              ? 'of ' + formatUsd2(geminiUsage.baselineAmount) + ' · ' + geminiUsage.minutes.toFixed(1) + ' min since ' + formatSinceLabel(geminiUsage.sinceMs) + ' · ~' + formatUsd2(geminiUsage.estimatedSpend) + ' est. burn'
              : geminiUsage.recalibrated
                ? 'Recalibrated on this phone · ' + formatUsd2(geminiUsage.baselineAmount)
                : gemini?.edited
                  ? 'Edited on this phone'
                  : 'Verified ' + geminiVerifiedText + ' · ' + formatUsd2(GEMINI_PREPAID_ADDED) + ' added ($5 Dec 18 + $15 Dec 22) · ' + formatUsd2(GEMINI_PREPAID_USED) + ' used'
          }
          tone={hasRecordings && geminiUsage.estimatedRemaining < 1.5 ? 'amber' : 'default'}
        />
        <SummaryTile
          label="Known monthly bills"
          value={formatMoney(knownMonthlyTotal)}
          sub={
            (knownMonthly.map((i) => i.name.replace(/ \(.*\)/, '')).join(', ') || 'None verified') +
            (unknownBills ? ' · ' + unknownBills + ' unknown' : '')
          }
        />
        <SummaryTile
          label="Next reset / pay date"
          value={upcoming ? formatBillDate({ date: upcoming.key }) .replace(/, \d{4}$/, '') : '—'}
          sub={upcoming ? upcoming.item.name + (upcoming.item.dateText && !upcoming.item.edited ? ' · ' + upcoming.item.dateText.split('·').pop()?.trim() : '') : 'Tap Edit on a card to set dates'}
          tone="amber"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={
              'min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold ' +
              (filter === f.id ? 'border-white bg-white text-zinc-950' : 'border-zinc-700 bg-zinc-900 text-zinc-300')
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {CATEGORY_ORDER.filter((c) => filter === 'all' || filter === c).map((category) => {
        const group = items.filter((i) => i.category === category)
        return (
          <div key={category} className="space-y-3">
            <h3 className="text-lg font-semibold text-white">{CATEGORY_LABELS[category]}</h3>
            {group.length === 0 ? <p className="text-sm text-zinc-500">Nothing here yet. Use + Add Bill.</p> : null}
            <div className="grid gap-3 md:grid-cols-2">
              {group.map((item) => (
                <BillCard
                  key={item.id}
                  item={item}
                  onEdit={() => setEditingId(item.id)}
                  onDelete={() => removeItem(item.id)}
                  geminiUsage={item.id === 'gemini' && hasRecordings ? geminiUsage : undefined}
                  geminiVerifiedAt={geminiVerifiedAt}
                />
              ))}
            </div>
          </div>
        )
      })}

      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 pt-4">
        <button
          type="button"
          disabled={!hasLocalChanges(state)}
          onClick={() => {
            if (window.confirm('Reset Bills & Budget to the synced snapshot? Edits and added bills on this phone will be cleared.')) {
              save({ edits: {}, added: [], deleted: [], migrations: state.migrations })
              writeGeminiBaseline(null)
              setGeminiBaseline(null)
            }
          }}
          className="min-h-11 rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-200 disabled:opacity-40"
        >
          Reset to synced
        </button>
        <p className="text-xs text-zinc-500">
          {hasLocalChanges(state) ? 'You have local edits saved on this phone.' : 'Showing the synced snapshot.'} Balances are a snapshot, not live in the browser.
        </p>
      </div>

      </div>
      ) : null}

      {editing ? (
        <EditSheet
          item={editing}
          isNew={false}
          onSave={(draft) => saveEdit(editing.id, draft)}
          onDelete={editing.custom || state.added.some((a) => a.id === editing.id) ? () => removeItem(editing.id) : undefined}
          onClose={() => setEditingId(null)}
        />
      ) : null}
      {adding ? <EditSheet item={newItem} isNew onSave={addBill} onClose={() => setAdding(false)} /> : null}
      {addingPersonal ? (
        <PersonalBillModal
          mode="add"
          allowScope
          initial={{
            scope: section === 'business' ? 'business' : 'personal',
            name: '',
            due: '',
            amount: '',
            paid: false,
            group: 'd',
            category: '',
            notes: '',
          }}
          onClose={() => setAddingPersonal(false)}
          onSave={(d: PersonalBillDraft) => {
            if (d.scope === 'personal') {
              personal.save({ ...personal.state, items: [...personal.state.items, personalFromDraft(d, newPersonalId())] })
            } else {
              addBusinessFromDraft(d)
            }
            setAddingPersonal(false)
          }}
        />
      ) : null}
    </section>
  )
}
