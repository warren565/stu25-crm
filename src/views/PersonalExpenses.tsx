import { Fragment, useEffect, useState, type ReactNode } from 'react'
import {
  PERSONAL_BILLS_KEY,
  PERSONAL_TITLE,
  formatSheetMoney,
  hasPersonalChanges,
  newPersonalId,
  readPersonalBills,
  writePersonalBills,
  seedPersonalBills,
  sumPersonal,
  type PersonalBill,
  type PersonalBillsState,
  type PersonalGroup,
} from '../lib/personalBills'

export type ExpenseSection = 'personal' | 'business'

export type PersonalBillDraft = {
  scope: ExpenseSection
  name: string
  due: string
  amount: string
  paid: boolean
  group: PersonalGroup
  category: string
  notes: string
}

export function usePersonalBills() {
  const [state, setState] = useState<PersonalBillsState>(readPersonalBills)
  function save(next: PersonalBillsState) {
    setState(next)
    writePersonalBills(next)
  }
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (!e.key || e.key === PERSONAL_BILLS_KEY) setState(readPersonalBills())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  function reload() {
    setState(readPersonalBills())
  }
  return { state, save, reload }
}

function parseMoney(value: string): number {
  const cleaned = value.replace(/[^0-9.-]/g, '')
  const n = Number(cleaned)
  return cleaned && Number.isFinite(n) ? n : 0
}

// Spreadsheet palette copied from the TRUST BILLS sheet.
const GROUP_STYLE: Record<PersonalGroup, { name: string; cell: string }> = {
  a: { name: 'bg-[#666666] text-white', cell: 'bg-[#9999ff] text-white' },
  b: { name: 'bg-[#00ffff] text-black', cell: 'bg-[#00ffff] text-black' },
  c: { name: 'bg-[#ffff00] text-black', cell: 'bg-[#9999ff] text-white' },
  d: { name: 'bg-white text-black', cell: 'bg-[#e8e8ff] text-black' },
}

const GROUP_LABELS: { id: PersonalGroup; label: string }[] = [
  { id: 'a', label: 'Gray / blue (top group)' },
  { id: 'b', label: 'Cyan (middle group)' },
  { id: 'c', label: 'Yellow / blue (bottom group)' },
  { id: 'd', label: 'Plain white' },
]

const cellInput =
  'w-full min-h-11 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none focus:border-[#9999ff]'

export function PersonalBillModal({
  initial,
  mode,
  allowScope,
  onSave,
  onClose,
}: {
  initial: PersonalBillDraft
  mode: 'add' | 'edit'
  allowScope: boolean
  onSave: (draft: PersonalBillDraft) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<PersonalBillDraft>(initial)
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  const set = <K extends keyof PersonalBillDraft>(key: K, value: PersonalBillDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center" onClick={onClose}>
      <div
        className="max-h-[92svh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'add' ? 'Add Bill' : 'Edit Bill'}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">{mode === 'add' ? 'Add Bill' : 'Edit ' + (initial.name || 'Bill')}</h3>
          <button type="button" onClick={onClose} className="min-h-10 rounded-xl border border-zinc-700 px-3 text-sm text-zinc-200">
            Close
          </button>
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.name.trim()) return
            onSave(draft)
          }}
        >
          {allowScope ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Add to</p>
              <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Expense type">
                {(['personal', 'business'] as ExpenseSection[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={draft.scope === s}
                    onClick={() => set('scope', s)}
                    className={
                      'min-h-11 rounded-xl border px-3 text-sm font-semibold ' +
                      (draft.scope === s ? 'border-[#9999ff] bg-[#9999ff] text-black' : 'border-zinc-700 bg-zinc-950 text-zinc-300')
                    }
                  >
                    {s === 'personal' ? 'Personal Expenses' : 'Business Expenses'}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            {draft.scope === 'personal' ? 'Home Expense' : 'Business Expense'}
            <input className={cellInput + ' mt-1'} value={draft.name} onChange={(e) => set('name', e.target.value)} required autoFocus />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Due Date
              <input
                className={cellInput + ' mt-1'}
                value={draft.due}
                onChange={(e) => set('due', e.target.value)}
                placeholder={draft.scope === 'personal' ? 'e.g. 28th' : 'e.g. 15th or Jan 5'}
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Total ($)
              <input
                className={cellInput + ' mt-1'}
                value={draft.amount}
                onChange={(e) => set('amount', e.target.value)}
                inputMode="decimal"
                placeholder="e.g. 109"
              />
            </label>
          </div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Category (optional)
            <input className={cellInput + ' mt-1'} value={draft.category} onChange={(e) => set('category', e.target.value)} placeholder="e.g. Car, Utilities" />
          </label>
          {draft.scope === 'personal' ? (
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Row color
              <select className={cellInput + ' mt-1'} value={draft.group} onChange={(e) => set('group', e.target.value as PersonalGroup)}>
                {GROUP_LABELS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-zinc-200">
            <input type="checkbox" className="h-5 w-5 accent-emerald-500" checked={draft.paid} onChange={(e) => set('paid', e.target.checked)} />
            Paid
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">
            Notes (optional)
            <textarea className={cellInput + ' mt-1 min-h-20 py-2'} value={draft.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
          <button type="submit" className="min-h-12 w-full rounded-xl bg-emerald-500 px-4 text-base font-semibold text-zinc-950">
            {mode === 'add' ? 'Add Bill' : 'Save'}
          </button>
          <p className="text-[11px] text-zinc-500">Saved on this device (browser storage).</p>
        </form>
      </div>
    </div>
  )
}

export function draftFromPersonal(b: PersonalBill): PersonalBillDraft {
  return {
    scope: 'personal',
    name: b.name,
    due: b.due,
    amount: String(b.amount),
    paid: b.paid,
    group: b.group,
    category: b.category ?? '',
    notes: b.notes ?? '',
  }
}

export function personalFromDraft(d: PersonalBillDraft, id: string): PersonalBill {
  return {
    id,
    name: d.name.trim() || 'New bill',
    due: d.due.trim(),
    amount: parseMoney(d.amount),
    paid: d.paid,
    group: d.group,
    category: d.category.trim() || undefined,
    notes: d.notes.trim() || undefined,
  }
}

export { newPersonalId }

export function PersonalExpenses({
  state,
  save,
  onAdd,
}: {
  state: PersonalBillsState
  save: (next: PersonalBillsState) => void
  onAdd: () => void
}) {
  const [editing, setEditing] = useState<PersonalBill | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [targetEdit, setTargetEdit] = useState<string | null>(null)

  const total = sumPersonal(state.items)
  const paidTotal = sumPersonal(state.items.filter((i) => i.paid))
  const unpaidTotal = total - paidTotal
  const diff = state.monthlyTarget - total

  function togglePaid(id: string) {
    save({ ...state, items: state.items.map((i) => (i.id === id ? { ...i, paid: !i.paid } : i)) })
  }
  function remove(id: string) {
    save({ ...state, items: state.items.filter((i) => i.id !== id) })
    setConfirmId(null)
  }
  function saveTarget() {
    if (targetEdit == null) return
    save({ ...state, monthlyTarget: parseMoney(targetEdit) })
    setTargetEdit(null)
  }

  const groups: PersonalGroup[] = ['a', 'b', 'c', 'd']
  const ordered = groups.flatMap((g) => state.items.filter((i) => i.group === g).map((i) => ({ item: i, first: false })))
  // Insert visual gaps between color groups like the blank rows on the sheet.
  const rows: { item: PersonalBill; gapBefore: boolean }[] = []
  ordered.forEach((o, idx) => {
    const prev = idx > 0 ? ordered[idx - 1].item.group : o.item.group
    rows.push({ item: o.item, gapBefore: idx > 0 && prev !== o.item.group })
  })

  return (
    <div className="space-y-3" data-testid="personal-expenses">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-white">Personal Expenses</h3>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex min-h-10 items-center rounded-xl bg-[#9999ff] px-3 text-sm font-semibold text-black"
          >
            + Add Personal Bill
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-700 bg-black shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-black px-3 py-3 text-white">
        <h4 className="text-2xl font-bold uppercase leading-tight tracking-tight md:text-3xl">{PERSONAL_TITLE}</h4>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-base font-bold">{state.periodLabel}</span>
          {targetEdit == null ? (
            <button
              type="button"
              onClick={() => setTargetEdit(String(state.monthlyTarget))}
              className="rounded-full border border-white/40 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10"
              title="Edit monthly budget / target"
            >
              Monthly needed {formatSheetMoney(state.monthlyTarget)} ✎
            </button>
          ) : (
            <span className="inline-flex items-center gap-1">
              <input
                className="w-24 rounded-lg border border-white/40 bg-zinc-900 px-2 py-1 text-right text-sm text-white"
                value={targetEdit}
                inputMode="decimal"
                aria-label="Monthly budget target"
                autoFocus
                onChange={(e) => setTargetEdit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveTarget()
                  if (e.key === 'Escape') setTargetEdit(null)
                }}
              />
              <button type="button" onClick={saveTarget} className="rounded-lg bg-emerald-500 px-2 py-1 text-xs font-bold text-black">
                Save
              </button>
            </span>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-[13px] sm:text-sm" aria-label="Personal Expenses — TRUST BILLS per month">
          <thead>
            <tr className="bg-[#9999ff] text-white">
              <th className="px-2 py-2 text-left text-sm font-bold uppercase sm:px-3 sm:text-base">Home Expenses</th>
              <th className="w-[52px] px-1.5 py-2 text-left text-sm font-bold uppercase sm:w-24 sm:px-3 sm:text-base">Due Date</th>
              <th className="w-[62px] px-1.5 py-2 text-right text-sm font-bold uppercase sm:w-28 sm:px-3 sm:text-base">Total</th>
              <th className="w-[70px] px-1 py-2 text-center text-xs font-bold uppercase sm:w-28 sm:px-2 sm:text-sm">Status</th>
              <th className="w-[104px] px-1 py-2 text-center text-xs font-bold uppercase sm:w-40 sm:px-2 sm:text-sm">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr className="bg-black">
              <td colSpan={5} className="h-4" />
            </tr>
            {rows.map(({ item, gapBefore }) => {
              const st = GROUP_STYLE[item.group]
              return (
                <FragmentRow key={item.id}>
                  {gapBefore ? (
                    <tr className="bg-black">
                      <td colSpan={5} className="h-4" />
                    </tr>
                  ) : null}
                  <tr className="border-b border-black/20" data-bill-id={item.id}>
                    <td className={'px-2 py-2 font-medium sm:px-3 ' + st.name + (item.paid ? ' line-through opacity-70' : '')}>
                      {item.name}
                      {item.category ? <span className="ml-2 text-[11px] opacity-70">({item.category})</span> : null}
                      {item.notes ? <span className="block text-[11px] font-normal opacity-70">{item.notes}</span> : null}
                    </td>
                    <td className={'px-1.5 py-2 sm:px-3 ' + st.cell}>{item.due || '—'}</td>
                    <td className={'px-1.5 py-2 text-right tabular-nums sm:px-3 ' + st.cell}>{formatSheetMoney(item.amount)}</td>
                    <td className="bg-black px-1 py-1.5 text-center sm:px-2">
                      <button
                        type="button"
                        onClick={() => togglePaid(item.id)}
                        aria-pressed={item.paid}
                        aria-label={(item.paid ? 'Mark unpaid: ' : 'Mark paid: ') + item.name}
                        className={
                          'min-h-9 min-w-[62px] rounded-md border px-1 text-[11px] font-bold uppercase tracking-wide sm:min-w-[76px] sm:px-2 sm:text-xs ' +
                          (item.paid
                            ? 'border-emerald-400 bg-emerald-500 text-black'
                            : 'border-zinc-600 bg-zinc-900 text-zinc-300 hover:border-emerald-400')
                        }
                      >
                        {item.paid ? 'PAID' : 'UNPAID'}
                      </button>
                    </td>
                    <td className="bg-black px-1 py-1.5 text-center sm:px-2">
                      {confirmId === item.id ? (
                        <span className="inline-flex flex-wrap items-center justify-center gap-1">
                          <span className="text-xs text-rose-300">Delete?</span>
                          <button
                            type="button"
                            onClick={() => remove(item.id)}
                            className="min-h-9 rounded-md bg-rose-500 px-2 text-xs font-bold text-white"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="min-h-9 rounded-md border border-zinc-600 px-2 text-xs font-semibold text-zinc-200"
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <span className="inline-flex flex-wrap justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(item)}
                            className="min-h-9 rounded-md border border-zinc-600 bg-zinc-800 px-2 text-xs font-semibold text-zinc-100 sm:px-2.5"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(item.id)}
                            className="min-h-9 rounded-md border border-rose-500/50 px-2 text-xs font-semibold text-rose-300 sm:px-2.5"
                          >
                            Delete
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                </FragmentRow>
              )
            })}
            {state.items.length === 0 ? (
              <tr className="bg-black text-zinc-400">
                <td colSpan={5} className="px-3 py-4 text-center">
                  No personal bills. Use + Add Personal Bill.
                </td>
              </tr>
            ) : null}
            <tr className="bg-black">
              <td colSpan={3} />
              <td className="bg-[#ffff00] px-2 py-1.5 text-right text-sm font-bold text-black">
                {state.items.length > 0 && state.items.every((i) => i.paid) ? 'PAID' : 'PAID ' + formatSheetMoney(paidTotal)}
              </td>
              <td className="bg-black" />
            </tr>
            <tr className="bg-[#141518] text-white">
              <td className="px-3 py-2.5 text-base font-bold">TOTAL:</td>
              <td className="px-3 py-2.5 text-xs text-zinc-300">{state.items.length} bills</td>
              <td className="px-3 py-2.5 text-right text-base font-bold tabular-nums" data-testid="personal-total">
                {formatSheetMoney(total)}
              </td>
              <td colSpan={2} className="px-3 py-2.5 text-sm">
                listed bills total
              </td>
            </tr>
            <tr className="bg-[#3d85bc] text-white">
              <td className="px-3 py-2 text-sm font-semibold">Monthly needed (budget)</td>
              <td />
              <td className="px-3 py-2 text-right text-sm font-bold tabular-nums">{formatSheetMoney(state.monthlyTarget)}</td>
              <td colSpan={2} className="px-3 py-2 text-xs">
                monthly needed
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <MiniStat label="Listed total" value={formatSheetMoney(total)} />
        <MiniStat label="Paid" value={formatSheetMoney(paidTotal)} tone="green" />
        <MiniStat label="Still unpaid" value={formatSheetMoney(unpaidTotal)} tone="amber" />
        <MiniStat
          label={diff >= 0 ? 'Budget left over' : 'Over budget'}
          value={formatSheetMoney(Math.abs(diff))}
          sub={'Budget ' + formatSheetMoney(state.monthlyTarget) + ' − listed ' + formatSheetMoney(total)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!hasPersonalChanges(state)}
          onClick={() => {
            if (window.confirm('Restore the original 10 personal bills from the TRUST BILLS sheet? Your personal bill edits on this device will be cleared.')) {
              save(seedPersonalBills())
            }
          }}
          className="min-h-10 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 disabled:opacity-40"
        >
          Restore original personal bills
        </button>
        <p className="text-xs text-zinc-500">Personal bills are saved on this device (browser storage).</p>
      </div>

      {editing ? (
        <PersonalBillModal
          mode="edit"
          allowScope={false}
          initial={draftFromPersonal(editing)}
          onClose={() => setEditing(null)}
          onSave={(d) => {
            const updated = personalFromDraft(d, editing.id)
            save({ ...state, items: state.items.map((i) => (i.id === editing.id ? updated : i)) })
            setEditing(null)
          }}
        />
      ) : null}
    </div>
  )
}

function FragmentRow({ children }: { children: ReactNode }) {
  return <Fragment>{children}</Fragment>
}

function MiniStat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'green' | 'amber' }) {
  const color = tone === 'green' ? 'text-emerald-300' : tone === 'amber' ? 'text-amber-200' : 'text-white'
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-400">{label}</p>
      <p className={'mt-0.5 text-lg font-semibold ' + color}>{value}</p>
      {sub ? <p className="text-[10px] text-zinc-500">{sub}</p> : null}
    </div>
  )
}
