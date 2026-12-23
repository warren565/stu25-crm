import { Fragment, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import {
  PERSONAL_BILLS_KEY,
  colorSubtotals,
  parseMoneyCell,
  personalHeaders,
  personalTitle,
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

type GridCol = 'name' | 'due' | 'amount' | 'status'
const GRID_COLS: GridCol[] = ['name', 'due', 'amount', 'status']
type Sel = { row: string; col: GridCol }
type EditState = { row: string; col: GridCol; value: string }

const ROW_TITLE = '__title'
const ROW_PERIOD = '__period'
const ROW_TARGET = '__target'
const ROW_HEADER = '__header'


const ACTIVE_RING = 'outline outline-[3px] outline-[#1a73e8] -outline-offset-[3px] relative z-10'
const RANGE_BG = 'shadow-[inset_0_0_0_999px_rgba(26,115,232,0.28)]'

const COLOR_CHOICES: { id: PersonalGroup; label: string; swatch: string }[] = [
  { id: 'c', label: 'Yellow (Personal)', swatch: 'bg-[#ffff00]' },
  { id: 'b', label: 'Cyan (Business)', swatch: 'bg-[#00ffff]' },
  { id: 'a', label: 'Gray (Business)', swatch: 'bg-[#666666]' },
  { id: 'd', label: 'White (Other)', swatch: 'bg-white' },
]

function sameSel(a: Sel | null, row: string, col: GridCol) {
  return !!a && a.row === row && a.col === col
}

function cellDisplay(item: PersonalBill, col: GridCol): string {
  if (col === 'name') return item.name
  if (col === 'due') return item.due
  if (col === 'amount') return formatSheetMoney(item.amount)
  return item.paid ? 'PAID' : 'UNPAID'
}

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
  const [active, setActive] = useState<Sel | null>(null)
  const [anchor, setAnchor] = useState<Sel | null>(null)
  const [edit, setEdit] = useState<EditState | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)
  const editRef = useRef<EditState | null>(null)
  const skipBlur = useRef(false)
  editRef.current = edit

  const total = sumPersonal(state.items)
  const paidTotal = sumPersonal(state.items.filter((i) => i.paid))
  const unpaidTotal = total - paidTotal
  const diff = state.monthlyTarget - total
  const sub = colorSubtotals(state.items)
  const title = personalTitle(state)
  const headers = personalHeaders(state)

  const groups: PersonalGroup[] = ['a', 'b', 'c', 'd']
  const ordered = groups.flatMap((g) => state.items.filter((i) => i.group === g))
  // Insert visual gaps between color groups like the blank rows on the sheet.
  const rows: { item: PersonalBill; gapBefore: boolean }[] = []
  ordered.forEach((item, idx) => {
    const prev = idx > 0 ? ordered[idx - 1].group : item.group
    rows.push({ item, gapBefore: idx > 0 && prev !== item.group })
  })
  const rowIds = [ROW_TITLE, ROW_HEADER, ...ordered.map((i) => i.id)]

  function togglePaid(id: string) {
    save({ ...state, items: state.items.map((i) => (i.id === id ? { ...i, paid: !i.paid } : i)) })
  }
  function remove(id: string) {
    save({ ...state, items: state.items.filter((i) => i.id !== id) })
    setConfirmId(null)
  }
  function setColor(id: string, group: PersonalGroup) {
    save({ ...state, items: state.items.map((i) => (i.id === id ? { ...i, group } : i)) })
  }

  function focusGrid() {
    gridRef.current?.focus({ preventScroll: true })
  }

  function select(sel: Sel, extend = false) {
    setActive(sel)
    if (!extend) setAnchor(sel)
    else if (!anchor) setAnchor(active ?? sel)
  }

  // Range highlight (Shift+click / drag) across data rows.
  const dataIds = ordered.map((i) => i.id)
  function inRange(row: string, col: GridCol): boolean {
    if (!active || !anchor || active.row === anchor.row && active.col === anchor.col) return false
    const r1 = dataIds.indexOf(active.row)
    const r2 = dataIds.indexOf(anchor.row)
    if (r1 < 0 || r2 < 0) return false
    const ri = dataIds.indexOf(row)
    if (ri < 0) return false
    const c1 = GRID_COLS.indexOf(active.col)
    const c2 = GRID_COLS.indexOf(anchor.col)
    const ci = GRID_COLS.indexOf(col)
    return ri >= Math.min(r1, r2) && ri <= Math.max(r1, r2) && ci >= Math.min(c1, c2) && ci <= Math.max(c1, c2)
  }

  function rawValue(sel: Sel): string {
    if (sel.row === ROW_TITLE) return title
    if (sel.row === ROW_PERIOD) return state.periodLabel
    if (sel.row === ROW_TARGET) return String(state.monthlyTarget)
    if (sel.row === ROW_HEADER) return headers[sel.col === 'amount' ? 'total' : sel.col]
    const item = state.items.find((i) => i.id === sel.row)
    if (!item) return ''
    if (sel.col === 'name') return item.name
    if (sel.col === 'due') return item.due
    if (sel.col === 'amount') return String(item.amount)
    return item.paid ? 'PAID' : 'UNPAID'
  }

  function startEdit(sel: Sel, initial?: string) {
    if (sel.col === 'status' && dataIds.includes(sel.row)) return
    setActive(sel)
    setAnchor(sel)
    setEdit({ ...sel, value: initial ?? rawValue(sel) })
  }

  /** Commit the current inline edit. Returns false when the typed value was invalid (kept editing value out, old kept). */
  function commitEdit(pending: EditState | null = editRef.current) {
    if (!pending) return
    setEdit(null)
    const v = pending.value
    if (pending.row === ROW_TITLE) {
      if (v.trim()) save({ ...state, title: v.trim() })
      return
    }
    if (pending.row === ROW_PERIOD) {
      save({ ...state, periodLabel: v.trim() })
      return
    }
    if (pending.row === ROW_TARGET) {
      const n = parseMoneyCell(v)
      if (n != null) save({ ...state, monthlyTarget: n })
      return
    }
    if (pending.row === ROW_HEADER) {
      const key = pending.col === 'amount' ? 'total' : pending.col
      if (v.trim()) save({ ...state, headers: { ...headers, [key]: v.trim() } })
      return
    }
    const item = state.items.find((i) => i.id === pending.row)
    if (!item) return
    let patch: Partial<PersonalBill> = {}
    if (pending.col === 'name') {
      if (!v.trim()) return
      patch = { name: v.trim() }
    } else if (pending.col === 'due') {
      patch = { due: v.trim() }
    } else if (pending.col === 'amount') {
      const n = parseMoneyCell(v)
      if (n == null) return
      patch = { amount: n }
    }
    save({ ...state, items: state.items.map((i) => (i.id === item.id ? { ...i, ...patch } : i)) })
  }

  function move(dr: number, dc: number, extend = false) {
    if (!active) {
      select({ row: rowIds[1] ?? ROW_TITLE, col: 'name' })
      return
    }
    let ri = rowIds.indexOf(active.row)
    let col = active.col
    if (active.row === ROW_PERIOD || active.row === ROW_TARGET) {
      // Banner right side: Down goes to header Status, Left goes to title.
      if (dc < 0) return select({ row: ROW_TITLE, col: 'name' }, extend)
      if (dr > 0) {
        ri = 1
        col = 'status'
      } else return
    } else {
      const ci = GRID_COLS.indexOf(col) + dc
      if (ci >= 0 && ci < GRID_COLS.length) col = GRID_COLS[ci]
      else if (dc !== 0 && dr === 0 && active.row !== ROW_HEADER && active.row !== ROW_TITLE) {
        // wrap Tab across rows
      }
      ri = Math.max(0, Math.min(rowIds.length - 1, ri + dr))
    }
    const row = rowIds[ri]
    if (row === ROW_TITLE && dc > 0) return select({ row: ROW_PERIOD, col: 'status' }, extend)
    select({ row, col: row === ROW_TITLE ? 'name' : col }, extend)
  }

  function tabMove(back: boolean) {
    if (!active) return
    const ri = rowIds.indexOf(active.row)
    const ci = GRID_COLS.indexOf(active.col)
    if (active.row === ROW_TITLE) return select(back ? { row: ROW_TITLE, col: 'name' } : { row: ROW_PERIOD, col: 'status' })
    if (active.row === ROW_PERIOD || active.row === ROW_TARGET) return select(back ? { row: ROW_TITLE, col: 'name' } : { row: ROW_HEADER, col: 'name' })
    let nc = ci + (back ? -1 : 1)
    let nr = ri
    if (nc >= GRID_COLS.length) {
      nc = 0
      nr = Math.min(rowIds.length - 1, ri + 1)
    } else if (nc < 0) {
      nc = GRID_COLS.length - 1
      nr = Math.max(0, ri - 1)
    }
    const row = rowIds[nr]
    select({ row, col: row === ROW_TITLE ? 'name' : GRID_COLS[nc] })
  }

  function onGridKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (edit) return // input handles its own keys
    if (!active) return
    const k = e.key
    const mod = e.ctrlKey || e.metaKey || e.altKey
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault()
      move(k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0, k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, e.shiftKey)
    } else if (k === 'Tab') {
      e.preventDefault()
      tabMove(e.shiftKey)
    } else if (k === 'Enter') {
      e.preventDefault()
      move(e.shiftKey ? -1 : 1, 0)
    } else if (k === 'F2') {
      e.preventDefault()
      startEdit(active)
    } else if (k === ' ' || k === 'Spacebar') {
      const item = state.items.find((i) => i.id === active.row)
      if (item && active.col === 'status' && dataIds.includes(active.row)) {
        e.preventDefault()
        togglePaid(item.id)
      }
    } else if ((k === 'Delete' || k === 'Backspace') && !mod) {
      const item = state.items.find((i) => i.id === active.row)
      if (item && active.col !== 'status') {
        e.preventDefault()
        if (active.col === 'name') return
        startEdit(active, '')
      }
    } else if (k === 'Escape') {
      setAnchor(active)
    } else if (!mod && k.length === 1) {
      e.preventDefault()
      if (active.col === 'status' && dataIds.includes(active.row)) {
        const item = state.items.find((i) => i.id === active.row)
        if (item && /^p$/i.test(k)) save({ ...state, items: state.items.map((i) => (i.id === item.id ? { ...i, paid: true } : i)) })
        if (item && /^u$/i.test(k)) save({ ...state, items: state.items.map((i) => (i.id === item.id ? { ...i, paid: false } : i)) })
        return
      }
      startEdit(active, k)
    }
  }

  function onInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    const pending = editRef.current
    if (!pending) return
    if (e.key === 'Enter') {
      e.preventDefault()
      commitEdit(pending)
      move(e.shiftKey ? -1 : 1, 0)
      focusGrid()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      commitEdit(pending)
      tabMove(e.shiftKey)
      focusGrid()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      skipBlur.current = true
      setEdit(null)
      focusGrid()
    }
    e.stopPropagation()
  }

  function renderEditor(sel: Sel, cls: string) {
    if (!edit || edit.row !== sel.row || edit.col !== sel.col) return null
    return (
      <input
        autoFocus
        data-cell-editor="1"
        aria-label="Edit cell"
        className={'absolute inset-0 z-20 h-full w-full border-2 border-[#1a73e8] bg-white px-1.5 text-[13px] text-black outline-none sm:text-sm ' + cls}
        value={edit.value}
        inputMode={sel.col === 'amount' || sel.row === ROW_TARGET ? 'decimal' : 'text'}
        onFocus={(e) => {
          // Select all when opening with F2 / double-click; keep caret at end when typing replaced the value.
          if (edit.value === rawValue(sel)) e.currentTarget.select()
          else e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)
        }}
        onChange={(e) => setEdit({ ...edit, value: e.target.value })}
        onKeyDown={onInputKeyDown}
        onBlur={() => {
          if (skipBlur.current) {
            skipBlur.current = false
            return
          }
          if (editRef.current && editRef.current.row === sel.row && editRef.current.col === sel.col) commitEdit(editRef.current)
        }}
      />
    )
  }

  function cellProps(sel: Sel, isData: boolean) {
    return {
      'data-cell': sel.row + ':' + sel.col,
      tabIndex: -1,
      onMouseDown: (e: ReactMouseEvent) => {
        if ((e.target as HTMLElement).closest('[data-cell-editor]')) return
        if (editRef.current) commitEdit(editRef.current)
        if (e.shiftKey && isData) select(sel, true)
        else select(sel)
        dragging.current = isData && !e.shiftKey
        focusGrid()
      },
      onMouseEnter: () => {
        if (dragging.current && isData && active && !(active.row === sel.row && active.col === sel.col)) select(sel, true)
      },
      onDoubleClick: () => startEdit(sel),
    }
  }

  useEffect(() => {
    function up() {
      dragging.current = false
    }
    window.addEventListener('mouseup', up)
    window.addEventListener('touchend', up)
    return () => {
      window.removeEventListener('mouseup', up)
      window.removeEventListener('touchend', up)
    }
  }, [])

  // Keep the active cell valid when rows are deleted.
  useEffect(() => {
    if (active && !rowIds.includes(active.row) && active.row !== ROW_PERIOD && active.row !== ROW_TARGET) setActive(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.items.length])

  const selCls = (sel: Sel, isData = false) =>
    'relative cursor-cell select-none ' + (sameSel(active, sel.row, sel.col) ? ACTIVE_RING + ' ' : '') + (isData && inRange(sel.row, sel.col) && !sameSel(active, sel.row, sel.col) ? RANGE_BG : '')

  const titleSel: Sel = { row: ROW_TITLE, col: 'name' }
  const periodSel: Sel = { row: ROW_PERIOD, col: 'status' }
  const targetSel: Sel = { row: ROW_TARGET, col: 'amount' }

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

      <p className="text-[11px] leading-snug text-zinc-400 sm:text-xs" data-testid="sheet-hint">
        Click any cell to select · Double-click or type to edit (Enter / Tab / Arrows) · Status: click or Space toggles PAID / UNPAID
      </p>

      <div
        ref={gridRef}
        tabIndex={0}
        role="grid"
        aria-label="TRUST BILLS spreadsheet"
        onKeyDown={onGridKeyDown}
        className="overflow-hidden rounded-xl border border-zinc-700 bg-black shadow-lg outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-black px-3 py-3 text-white">
          <h4
            {...cellProps(titleSel, false)}
            className={'min-w-[8rem] px-1 text-2xl font-bold uppercase leading-tight tracking-tight md:text-3xl ' + selCls(titleSel)}
          >
            {title}
            {renderEditor(titleSel, 'font-bold uppercase')}
          </h4>
          <div className="flex flex-wrap items-center gap-3">
            <span {...cellProps(periodSel, false)} className={'min-w-[3rem] px-1 text-base font-bold ' + selCls(periodSel)}>
              {state.periodLabel || '—'}
              {renderEditor(periodSel, 'font-bold')}
            </span>
            <span
              {...cellProps(targetSel, false)}
              className={'rounded-full border border-white/40 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 ' + selCls(targetSel)}
              title="Monthly budget / target — double-click or type to edit"
            >
              Monthly needed {formatSheetMoney(state.monthlyTarget)} ✎
              {renderEditor(targetSel, 'text-right')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-stretch gap-2 border-t border-zinc-800 bg-zinc-950 px-3 py-2" data-testid="color-legend">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#ffff00]/60 bg-[#ffff00]/10 px-2 py-1.5">
            <span className="h-4 w-4 shrink-0 rounded-sm border border-black/40 bg-[#ffff00]" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#ffff00] sm:text-sm">Yellow = Personal Expenses</span>
            <span className="ml-auto text-sm font-bold tabular-nums text-white" data-testid="yellow-subtotal">
              {formatSheetMoney(sub.yellow)}
            </span>
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#00ffff]/60 bg-[#00ffff]/10 px-2 py-1.5">
            <span className="flex shrink-0" aria-hidden="true">
              <span className="h-4 w-4 rounded-l-sm border border-black/40 bg-[#00ffff]" />
              <span className="h-4 w-4 rounded-r-sm border border-black/40 bg-[#666666]" />
            </span>
            <span className="text-xs font-semibold text-[#00ffff] sm:text-sm">
              Cyan / Gray = Business Expenses
              <span className="ml-1 font-normal text-zinc-400">
                (Cyan {formatSheetMoney(sub.cyan)} + Gray {formatSheetMoney(sub.gray)})
              </span>
            </span>
            <span className="ml-auto text-sm font-bold tabular-nums text-white" data-testid="business-subtotal">
              {formatSheetMoney(sub.business)}
            </span>
          </div>
          {sub.other > 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-zinc-600 px-2 py-1.5">
              <span className="h-4 w-4 rounded-sm border border-black/40 bg-white" aria-hidden="true" />
              <span className="text-xs font-semibold text-zinc-200">White = Other</span>
              <span className="ml-auto text-sm font-bold tabular-nums text-white">{formatSheetMoney(sub.other)}</span>
            </div>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse text-[13px] sm:text-sm" aria-label="Personal Expenses — TRUST BILLS per month">
            <thead>
              <tr className="bg-[#9999ff] text-white">
                {GRID_COLS.map((col) => {
                  const sel: Sel = { row: ROW_HEADER, col }
                  const label = headers[col === 'amount' ? 'total' : col]
                  const cls =
                    col === 'name'
                      ? 'px-2 py-2 text-left text-sm font-bold uppercase sm:px-3 sm:text-base'
                      : col === 'due'
                        ? 'w-[52px] px-1.5 py-2 text-left text-sm font-bold uppercase sm:w-24 sm:px-3 sm:text-base'
                        : col === 'amount'
                          ? 'w-[62px] px-1.5 py-2 text-right text-sm font-bold uppercase sm:w-28 sm:px-3 sm:text-base'
                          : 'w-[70px] px-1 py-2 text-center text-xs font-bold uppercase sm:w-28 sm:px-2 sm:text-sm'
                  return (
                    <th key={col} {...cellProps(sel, false)} className={cls + ' ' + selCls(sel)}>
                      {label}
                      {renderEditor(sel, 'font-bold uppercase')}
                    </th>
                  )
                })}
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
                      {GRID_COLS.map((col) => {
                        const sel: Sel = { row: item.id, col }
                        if (col === 'status') {
                          return (
                            <td
                              key={col}
                              {...cellProps(sel, true)}
                              onMouseDown={(e) => {
                                if (editRef.current) commitEdit(editRef.current)
                                select(sel)
                                focusGrid()
                                // Clicking the Status cell toggles PAID / UNPAID.
                                if (e.button === 0) togglePaid(item.id)
                              }}
                              onDoubleClick={undefined}
                              className={'bg-black px-1 py-1.5 text-center sm:px-2 ' + selCls(sel, true)}
                            >
                              <span
                                role="button"
                                aria-pressed={item.paid}
                                aria-label={(item.paid ? 'Mark unpaid: ' : 'Mark paid: ') + item.name}
                                className={
                                  'inline-flex min-h-9 min-w-[62px] items-center justify-center rounded-md border px-1 text-[11px] font-bold uppercase tracking-wide sm:min-w-[76px] sm:px-2 sm:text-xs ' +
                                  (item.paid
                                    ? 'border-emerald-400 bg-emerald-500 text-black'
                                    : 'border-zinc-600 bg-zinc-900 text-zinc-300 hover:border-emerald-400')
                                }
                              >
                                {item.paid ? 'PAID' : 'UNPAID'}
                              </span>
                            </td>
                          )
                        }
                        const cls =
                          col === 'name'
                            ? 'px-2 py-2 font-medium sm:px-3 ' + st.name + (item.paid ? ' line-through opacity-70' : '')
                            : col === 'due'
                              ? 'px-1.5 py-2 sm:px-3 ' + st.cell
                              : 'px-1.5 py-2 text-right tabular-nums sm:px-3 ' + st.cell
                        return (
                          <td key={col} {...cellProps(sel, true)} className={cls + ' ' + selCls(sel, true)}>
                            {col === 'due' ? item.due || '—' : cellDisplay(item, col)}
                            {col === 'name' && item.category ? <span className="ml-2 text-[11px] opacity-70">({item.category})</span> : null}
                            {col === 'name' && item.notes ? <span className="block text-[11px] font-normal opacity-70">{item.notes}</span> : null}
                            {renderEditor(sel, col === 'amount' ? 'text-right' : '')}
                          </td>
                        )
                      })}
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
                          <span className="inline-flex flex-wrap items-center justify-center gap-1">
                            <button
                              type="button"
                              aria-label={'Row color for ' + item.name + ': ' + (COLOR_CHOICES.find((c) => c.id === item.group)?.label ?? '') + ' (tap to change)'}
                              title="Row color: Yellow = Personal, Cyan / Gray = Business (tap to change)"
                              onClick={() => {
                                const order: PersonalGroup[] = ['c', 'b', 'a', 'd']
                                const next = order[(order.indexOf(item.group) + 1) % order.length]
                                setColor(item.id, next)
                              }}
                              className={
                                'inline-flex min-h-9 w-[34px] items-center justify-center rounded-md border border-zinc-600 sm:w-[40px] ' +
                                (item.group === 'c'
                                  ? 'bg-[#ffff00]'
                                  : item.group === 'b'
                                    ? 'bg-[#00ffff]'
                                    : item.group === 'a'
                                      ? 'bg-[#666666]'
                                      : 'bg-white')
                              }
                            >
                              <span
                                className={
                                  'h-3.5 w-3.5 rounded-sm border-2 ' + (item.group === 'a' ? 'border-white/80' : 'border-black/50')
                                }
                                aria-hidden="true"
                              />
                            </button>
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
                <td className="px-1.5 py-2.5 text-xs text-zinc-300 sm:px-3">{state.items.length} bills</td>
                <td className="px-1.5 py-2.5 text-right text-sm font-bold tabular-nums sm:px-3 sm:text-base" data-testid="personal-total">
                  {formatSheetMoney(total)}
                </td>
                <td colSpan={2} className="px-2 py-2.5 text-xs sm:px-3 sm:text-sm">
                  <span className="hidden sm:inline">listed bills total</span>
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
      <div className="grid grid-cols-2 gap-2">
        <MiniStat label="Yellow · Personal Expenses" value={formatSheetMoney(sub.yellow)} />
        <MiniStat
          label="Cyan / Gray · Business Expenses"
          value={formatSheetMoney(sub.business)}
          sub={'Cyan ' + formatSheetMoney(sub.cyan) + ' + Gray ' + formatSheetMoney(sub.gray)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!hasPersonalChanges(state)}
          onClick={() => {
            if (window.confirm('Restore the original 10 personal bills from the TRUST BILLS sheet? Your personal bill edits on this device will be cleared.')) {
              save(seedPersonalBills())
              setActive(null)
              setEdit(null)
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
