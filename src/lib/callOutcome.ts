import { field, isTestRow } from './fields'
import type { BaserowRow } from '../types'

/**
 * Call outcome buckets (Warren, Dec 21 2026):
 * "the campaign, when called should put leads in (Voice mail / Answered / Not Answered).
 *  All voice mail and not answered should be put back into leads to be re called."
 *
 * Every campaign call lands in exactly one bucket:
 * - voicemail:    voicemail / VM / leave a message / call screening / mailbox / answering machine
 * - not_answered: IVR / phone menu with no human, no answer, busy, failed, line dropped, rang out,
 *                 empty test rows, or very short calls with no conversation
 * - answered:     a live human conversation (live answer, spoke with, booked, callback, interested,
 *                 not interested, hung up after speaking, completed conversations)
 */
export type CallOutcome = 'answered' | 'voicemail' | 'not_answered'

export const OUTCOME_LABEL: Record<CallOutcome, string> = {
  answered: 'Answered',
  voicemail: 'Voicemail',
  not_answered: 'Not Answered',
}

/** Calls shorter than this with no live-conversation signal count as Not Answered. */
export const SHORT_CALL_SEC = 10

function norm(value: string): string {
  return (value ?? '').toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** The `outcome=` token from the notes (normalised), '' when absent. */
export function outcomeToken(row: BaserowRow): string {
  const notes = field(row, 'Summary', 'summary', 'Notes', 'notes')
  const m = /outcome\s*=\s*([^;|\n]+)/i.exec(notes)
  return m ? norm(m[1]) : ''
}

function callText(row: BaserowRow): string {
  return norm(
    [
      field(row, 'Summary', 'summary'),
      field(row, 'Notes', 'notes'),
      field(row, 'Status', 'status'),
      field(row, 'Outcome', 'outcome', 'Call_Outcome'),
      field(row, 'Category', 'category'),
    ].join(' ; '),
  )
}

export function callDurationSec(row: BaserowRow): number | null {
  const raw = field(row, 'Duration_Sec', 'duration_sec', 'Duration', 'duration').trim()
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

const VM_TOKEN = /\b(voicemail|voice mail|vm|mailbox|answering machine)\b/
const VM_TEXT =
  /\b(voicemail|voice mail|left (a |the )?message|leave (a |the )?message|call screening|mailbox|answering machine)\b/
const NA_TOKEN =
  /\b(ivr|menu|no answer|not answered|unanswered|busy|failed|fail|error|canceled|cancelled|dropped|rang out|no conversation|rejected)\b/
const NA_TEXT =
  /\b(ivr|phone menu|automated menu|press \d|no answer|not answered|unanswered|busy|call failed|failed|line dropped|dropped|rang out|no conversation|did not answer|didn'?t answer|nobody answered|no one answered)\b/
const LIVE_TOKEN = /\b(live answer|live answered|answered|spoke|conversation|booked|callback|interested|not interested|human)\b/
const LIVE_TEXT =
  /\b(live answer|live answered|answered by|spoke (with|to)|talked (with|to)|conversation with|booked|callback requested|interested|not interested|hung up after speaking|owner answered|picked up)\b/

/** Classify one call (Call Recordings row) into Answered / Voicemail / Not Answered. */
export function classifyCallOutcome(row: BaserowRow): CallOutcome {
  const token = outcomeToken(row)
  const text = callText(row)
  const dur = callDurationSec(row)
  const hasAudio = /^https?:\/\//i.test(field(row, 'Recording_URL', 'recording_url', 'Audio_URL').trim())
  const hasWhen = Boolean(field(row, 'Recorded_At', 'recorded_at', 'Timestamp', 'timestamp').trim())

  // Empty test leftovers (no time, no audio, no outcome) are Not Answered.
  if (!token && !hasAudio && !hasWhen && dur == null) return 'not_answered'

  if (VM_TOKEN.test(token)) return 'voicemail'
  if (NA_TOKEN.test(token)) return 'not_answered'
  if (LIVE_TOKEN.test(token)) return 'answered'

  if (VM_TEXT.test(text)) return 'voicemail'
  if (NA_TEXT.test(text)) return 'not_answered'
  if (LIVE_TEXT.test(text)) return 'answered'

  // "completed" = the call connected and ran to the end (callee/caller/agent hung up).
  if (/^completed\b/.test(token)) {
    if (dur != null && dur < SHORT_CALL_SEC) return 'not_answered'
    return 'answered'
  }

  if (dur != null && dur < SHORT_CALL_SEC) return 'not_answered'
  if (dur == null && !hasAudio) return 'not_answered'
  // Longer calls with no outcome written down: treat as a conversation unless it is an empty test.
  if (isTestRow(row) && !token && dur == null) return 'not_answered'
  return 'answered'
}

/**
 * Outcome written on a lead's status column (Kelly_Status / War_Status / ...).
 * 'called' = the lead was called but no outcome was recorded.
 */
export type StatusOutcome = CallOutcome | 'called' | ''

export function statusOutcome(value: string): StatusOutcome {
  const v = norm(value)
  if (!v || /^bad lead\b/.test(v)) return ''
  if (/^not called\b/.test(v)) return ''
  if (VM_TOKEN.test(v) || /\bleft message\b/.test(v)) return 'voicemail'
  if (/\b(not answered|no answer|unanswered|ivr|busy|failed|dropped|wrong number)\b/.test(v)) return 'not_answered'
  if (/^called\s*\(manual/.test(v)) return 'answered'
  if (/\b(answered|contacted|booked|callback|call back|interested|not interested|reached|spoke)\b/.test(v)) return 'answered'
  if (/^called\b/.test(v)) return 'called'
  return ''
}
