import type { BaserowRow } from '../types'
import { field } from './fields'

/**
 * SignWell document buckets.
 * - signed:   status says signed / completed (and is not negated, e.g. "not completed").
 * - declined: declined by a recipient.
 * - canceled: canceled / cancelled / voided / expired.
 * - pending:  everything else (sent, pending, awaiting, in progress, viewed, draft, created, unsigned, blank...).
 */
export type SignWellBucket = 'signed' | 'pending' | 'declined' | 'canceled'

const NEGATED_SIGNED = /\b(not|never|no|un)\s*[- ]?(yet\s+)?(signed|completed|complete)\b|\bunsigned\b|\bincomplete\b/

export function classifySignWellStatus(status: string): SignWellBucket {
  const s = status.trim().toLowerCase()
  if (/declin|reject/.test(s)) return 'declined'
  if (/cancel|void|expired/.test(s)) return 'canceled'
  if (NEGATED_SIGNED.test(s)) return 'pending'
  if (/\bsigned\b|\bcompleted\b|\bcomplete\b/.test(s)) return 'signed'
  return 'pending'
}

export function signWellStatus(row: BaserowRow): string {
  return field(row, 'Status', 'status')
}

export function signWellBucket(row: BaserowRow): SignWellBucket {
  const bucket = classifySignWellStatus(signWellStatus(row))
  if (bucket !== 'pending') return bucket
  // A filled Completed_At means SignWell finished the document, unless the status says otherwise.
  const s = signWellStatus(row).toLowerCase()
  if (field(row, 'Completed_At', 'completed_at') && !NEGATED_SIGNED.test(s)) return 'signed'
  return 'pending'
}

/** Pending / Unsigned = anything still waiting on a signature (declined and canceled are not counted). */
export function isPendingSignature(row: BaserowRow): boolean {
  return signWellBucket(row) === 'pending'
}

export function countPendingSignature(rows: BaserowRow[]): number {
  return rows.reduce((sum, row) => sum + (isPendingSignature(row) ? 1 : 0), 0)
}
