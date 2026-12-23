import seedJson from '../data/personalBills.json'

/**
 * Personal Expenses (Warren's "TRUST BILLS / per month" sheet) shown in the CRM Bills tab.
 *
 * Persistence: the Stu 25 Baserow database token can read/write rows in existing tables but
 * cannot list or create tables, and no Bills/Expenses table is known in database 902376, so
 * personal bills live in this browser's localStorage (key stu25_personal_bills_v1). The starting
 * list below is Warren's 10 monthly home bills (names, due days and amounts only — no account
 * numbers, logins or payment links from the sheet).
 */

export type PersonalGroup = 'a' | 'b' | 'c' | 'd'

export type PersonalBill = {
  id: string
  name: string
  /** Due day text as written on the sheet, e.g. "28th", "8th". */
  due: string
  amount: number
  paid: boolean
  group: PersonalGroup
  notes?: string
  category?: string
}

export type PersonalBillsState = {
  version: 1
  items: PersonalBill[]
  monthlyTarget: number
  periodLabel: string
}

type Seed = {
  version: number
  title: string
  periodLabel: string
  monthlyTarget: number
  items: PersonalBill[]
}

const SEED = seedJson as Seed

export const PERSONAL_BILLS_KEY = 'stu25_personal_bills_v1'
export const PERSONAL_TITLE = SEED.title

export function seedPersonalBills(): PersonalBillsState {
  return {
    version: 1,
    items: SEED.items.map((i) => ({ ...i })),
    monthlyTarget: SEED.monthlyTarget,
    periodLabel: SEED.periodLabel,
  }
}

const GROUPS: PersonalGroup[] = ['a', 'b', 'c', 'd']

function cleanBill(raw: unknown): PersonalBill | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null
  const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : Number(r.amount)
  return {
    id: r.id,
    name: r.name,
    due: typeof r.due === 'string' ? r.due : '',
    amount: Number.isFinite(amount) ? amount : 0,
    paid: r.paid === true,
    group: GROUPS.includes(r.group as PersonalGroup) ? (r.group as PersonalGroup) : 'd',
    notes: typeof r.notes === 'string' ? r.notes : undefined,
    category: typeof r.category === 'string' ? r.category : undefined,
  }
}

export function readPersonalBills(): PersonalBillsState {
  try {
    const raw = localStorage.getItem(PERSONAL_BILLS_KEY)
    if (!raw) return seedPersonalBills()
    const parsed = JSON.parse(raw) as Partial<PersonalBillsState>
    if (!Array.isArray(parsed.items)) return seedPersonalBills()
    const items = parsed.items.map(cleanBill).filter((b): b is PersonalBill => b != null)
    return {
      version: 1,
      items,
      monthlyTarget:
        typeof parsed.monthlyTarget === 'number' && Number.isFinite(parsed.monthlyTarget)
          ? parsed.monthlyTarget
          : SEED.monthlyTarget,
      periodLabel: typeof parsed.periodLabel === 'string' ? parsed.periodLabel : SEED.periodLabel,
    }
  } catch {
    return seedPersonalBills()
  }
}

export function writePersonalBills(state: PersonalBillsState): void {
  try {
    localStorage.setItem(PERSONAL_BILLS_KEY, JSON.stringify(state))
  } catch {
    // Storage blocked: edits stay in memory for this session.
  }
}

export function hasPersonalChanges(state: PersonalBillsState): boolean {
  return JSON.stringify(state) !== JSON.stringify(seedPersonalBills())
}

export function sumPersonal(items: PersonalBill[]): number {
  return items.reduce((s, i) => s + (Number.isFinite(i.amount) ? i.amount : 0), 0)
}

/** Whole-dollar amounts show like the sheet ($109, $4,000); cents show when present. */
export function formatSheetMoney(value: number): string {
  const whole = Math.abs(value - Math.round(value)) < 0.005
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(value)
}

export function newPersonalId(): string {
  return 'pb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
}
