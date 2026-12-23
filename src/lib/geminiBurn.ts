import type { BaserowRow } from '../types'
import { field } from './fields'

/**
 * Gemini API prepaid burn estimate (Bills & Budget).
 *
 * Model: gemini-live-duplex-1 on the Google backend (paid key war/.google_api_key).
 * Official Google pricing (https://ai.google.dev/gemini-api/docs/pricing#gemini-live-duplex-1,
 * checked Dec 21, 2026): "Session time: audio — $0.09 per minute, billed per second".
 * Session time runs from connect until disconnect, so it is a little longer than the
 * recording length; background thinking tokens ($1.50 / 1M input, $7.50 / 1M output) are
 * billed on top and are not visible in call durations. So this is an estimate.
 */
export const GEMINI_RATE_PER_MINUTE = 0.09
/**
 * Verified Google Cloud Billing prepaid balance (project openshit), Dec 23, 2026 6:47 AM PT:
 * $11.96 remaining = $20.00 prepaid added ($5.00 Dec 18 + $15.00 Dec 22) - $8.04 used.
 * Usage before this check is already included in the $11.96, so only calls after it are subtracted.
 * The Gemini bill item's own verifiedAt (updated by the Google Cloud Billing sync) takes precedence.
 */
export const GEMINI_PREPAID_DEFAULT = 11.96
export const GEMINI_VERIFIED_AT = '2026-12-23T06:47:00-08:00'
export const GEMINI_VERIFIED_LABEL = 'Dec 23, 2026 6:47 AM PT'
export const GEMINI_PREPAID_ADDED = 20
export const GEMINI_PREPAID_USED = 8.04

/** war/.google_api_key saved (birth time) Dec 21, 2026 7:34:41 AM PT. */
export const GEMINI_PAID_KEY_ACTIVATED_AT = '2026-12-21T07:34:41-08:00'
/**
 * Kelly reads GOOGLE_API_KEY from /workspace/livekit/.env, not the paid-key file. Kelly's
 * calls at 7:27, 7:37 and 7:47 AM PT on Dec 21 still failed with the Free Tier daily limit;
 * the paid key was copied into .env just before Kelly's worker restarted at 9:23:18 AM PT
 * (backup .env.bak-pre-openshit created 9:23:13 AM PT). Kelly calls from then on count.
 */
export const KELLY_PAID_KEY_FROM = '2026-12-21T09:23:13-08:00'

export const GEMINI_BURN_NOTE =
  "Estimate = verified GCP balance minus call usage recorded since that check — GCP doesn't expose prepaid balance via API; tap Edit to recalibrate after checking GCP Billing or topping up"

export const GEMINI_BASELINE_KEY = 'stu25_gemini_baseline_v1'

export type GeminiBaseline = {
  /** ISO time when the remaining balance was recalibrated via Edit. */
  at: string
  /** Remaining balance entered at that time. */
  amount: number
}

/**
 * A recalibration made before the Dec 22, 2026 8:03 AM PT verified balance (or with an
 * unreadable time) is stale: it was based on the old $5.00 prepaid figure.
 */
export function isStaleGeminiBaseline(baseline: GeminiBaseline | null, verifiedAt?: string | null): boolean {
  if (!baseline) return false
  const at = new Date(baseline.at).getTime()
  return !Number.isFinite(at) || at < geminiVerifiedMs(verifiedAt)
}

/** Time of the verified GCP balance: the synced Gemini item's verifiedAt, else the built-in fallback. */
export function geminiVerifiedMs(verifiedAt?: string | null): number {
  const synced = verifiedAt ? new Date(verifiedAt).getTime() : NaN
  return Number.isFinite(synced) ? synced : new Date(GEMINI_VERIFIED_AT).getTime()
}

/** Label like "Dec 23, 2026 6:47 AM PT" for a verified-balance time. */
export function geminiVerifiedLabel(verifiedAt?: string | null): string {
  const ms = geminiVerifiedMs(verifiedAt)
  if (ms === new Date(GEMINI_VERIFIED_AT).getTime()) return GEMINI_VERIFIED_LABEL
  const d = new Date(ms)
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
  return day + ' ' + time + ' PT'
}

export function readGeminiBaseline(verifiedAt?: string | null): GeminiBaseline | null {
  try {
    const raw = localStorage.getItem(GEMINI_BASELINE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<GeminiBaseline>
    if (typeof parsed.at === 'string' && typeof parsed.amount === 'number' && Number.isFinite(parsed.amount)) {
      const baseline = { at: parsed.at, amount: parsed.amount }
      if (isStaleGeminiBaseline(baseline, verifiedAt)) {
        try {
          localStorage.removeItem(GEMINI_BASELINE_KEY)
        } catch {
          // ignore
        }
        return null
      }
      return baseline
    }
  } catch {
    // Ignore corrupt storage.
  }
  return null
}

export function writeGeminiBaseline(baseline: GeminiBaseline | null): void {
  try {
    if (baseline) localStorage.setItem(GEMINI_BASELINE_KEY, JSON.stringify(baseline))
    else localStorage.removeItem(GEMINI_BASELINE_KEY)
  } catch {
    // Storage blocked; baseline stays in memory for this session.
  }
}

/** Parse Baserow timestamps. Naive "YYYY-MM-DDTHH:MM:SS" values are Pacific wall time. */
export function parseRecordedAt(raw: string): number | null {
  const value = (raw || '').trim()
  if (!value) return null
  const naive = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/.exec(value)
  if (naive) {
    // December is PST (-08:00); compute the real offset for the date to be safe.
    const guess = new Date(naive[1] + 'T' + naive[2] + '-08:00').getTime()
    if (Number.isNaN(guess)) return null
    const offset = pacificOffsetMinutes(new Date(guess))
    return new Date(naive[1] + 'T' + naive[2] + formatOffset(offset)).getTime()
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(value + 'T00:00:00-08:00').getTime()
  const t = new Date(value).getTime()
  return Number.isNaN(t) ? null : t
}

function pacificOffsetMinutes(date: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value
  const m = /GMT([+-]\d{1,2})(?::(\d{2}))?/.exec(name ?? '')
  if (!m) return -480
  const hours = Number(m[1])
  const mins = Number(m[2] ?? 0)
  return hours * 60 + (hours < 0 ? -mins : mins)
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+'
  const abs = Math.abs(minutes)
  return sign + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0')
}

/** Duration_Sec is text: "42.6", "125", "2:05", "1:02:03", "45s". Returns seconds. */
export function parseDurationSeconds(raw: string): number {
  const value = (raw || '').trim()
  if (!value) return 0
  if (value.includes(':')) {
    let total = 0
    for (const part of value.split(':')) {
      const n = Number(part.trim())
      if (!Number.isFinite(n)) return 0
      total = total * 60 + n
    }
    return Math.max(0, total)
  }
  const m = /-?\d+(?:\.\d+)?/.exec(value)
  if (!m) return 0
  const n = Number(m[0])
  if (!Number.isFinite(n) || n < 0) return 0
  return /min/i.test(value) ? n * 60 : n
}

export type GeminiAgent = 'War' | 'Michelle' | 'Kelly'

export function geminiAgent(row: BaserowRow): GeminiAgent | null {
  const a = field(row, 'Agent', 'agent').trim().toLowerCase()
  if (a === 'war' || a === 'warren') return 'War'
  if (a === 'michelle') return 'Michelle'
  if (a === 'kelly') return 'Kelly'
  return null
}

export type GeminiUsage = {
  calls: number
  seconds: number
  minutes: number
  byAgent: Record<GeminiAgent, { calls: number; seconds: number }>
  sinceMs: number
  baselineAmount: number
  estimatedSpend: number
  estimatedRemaining: number
  recalibrated: boolean
}

export function computeGeminiUsage(
  recordings: BaserowRow[],
  options: {
    baseline?: GeminiBaseline | null
    snapshotAmount?: number | null
    /** Gemini bill item verifiedAt (ISO) from the synced bills snapshot; falls back to GEMINI_VERIFIED_AT. */
    verifiedAt?: string | null
  } = {},
): GeminiUsage {
  const activation = new Date(GEMINI_PAID_KEY_ACTIVATED_AT).getTime()
  const kellyFrom = new Date(KELLY_PAID_KEY_FROM).getTime()
  const baseline = options.baseline ?? null
  const baselineMs = baseline ? new Date(baseline.at).getTime() : NaN
  const recalibrated = baseline != null && Number.isFinite(baselineMs)
  const verifiedMs = geminiVerifiedMs(options.verifiedAt)
  const baselineAmount = recalibrated
    ? baseline!.amount
    : options.snapshotAmount != null && Number.isFinite(options.snapshotAmount)
      ? options.snapshotAmount
      : GEMINI_PREPAID_DEFAULT

  const byAgent: GeminiUsage['byAgent'] = {
    War: { calls: 0, seconds: 0 },
    Michelle: { calls: 0, seconds: 0 },
    Kelly: { calls: 0, seconds: 0 },
  }
  let calls = 0
  let seconds = 0
  let sinceMs = activation

  for (const row of recordings) {
    const agent = geminiAgent(row)
    if (!agent) continue
    const at = parseRecordedAt(field(row, 'Recorded_At', 'recorded_at', 'Timestamp'))
    if (at == null) continue
    // Usage before the verified balance check is already reflected in the verified balance.
    const start = Math.max(activation, verifiedMs, agent === 'Kelly' ? kellyFrom : activation, recalibrated ? baselineMs : activation)
    if (at < start) continue
    const secs = parseDurationSeconds(field(row, 'Duration_Sec', 'duration_sec', 'Duration', 'duration'))
    calls += 1
    seconds += secs
    byAgent[agent].calls += 1
    byAgent[agent].seconds += secs
  }
  sinceMs = Math.max(activation, verifiedMs, recalibrated ? baselineMs : activation)

  const minutes = seconds / 60
  const estimatedSpend = minutes * GEMINI_RATE_PER_MINUTE
  const estimatedRemaining = Math.max(0, baselineAmount - estimatedSpend)
  return { calls, seconds, minutes, byAgent, sinceMs, baselineAmount, estimatedSpend, estimatedRemaining, recalibrated }
}

export function formatSinceLabel(ms: number): string {
  const d = new Date(ms)
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' })
  return day + ' ' + time + ' PT'
}

export function formatUsd2(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
}
