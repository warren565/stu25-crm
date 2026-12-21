/**
 * "Heard" inbox for the Calls tab (inbound calls).
 *
 * Heard call ids live only in this browser's localStorage under
 * stu25_heard_calls_v1 (a JSON array of Baserow row ids). Nothing is written to
 * Baserow, so Outcome / Recording_URL and every other field stay untouched.
 */
export const HEARD_CALLS_KEY = 'stu25_heard_calls_v1'
export const HEARD_CALLS_EVENT = 'stu25-heard-calls-changed'

export function readHeardCalls(): number[] {
  try {
    const raw = localStorage.getItem(HEARD_CALLS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { heard?: unknown }).heard)
        ? ((parsed as { heard: unknown[] }).heard)
        : []
    return [...new Set(list.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0))]
  } catch {
    return []
  }
}

export function writeHeardCalls(ids: number[]): void {
  const clean = [...new Set(ids.filter((v) => Number.isInteger(v) && v > 0))]
  try {
    localStorage.setItem(HEARD_CALLS_KEY, JSON.stringify(clean))
  } catch {
    // Storage full or blocked; state still lives in memory for this session.
  }
  try {
    window.dispatchEvent(new Event(HEARD_CALLS_EVENT))
  } catch {
    // Ignore.
  }
}

export function setCallHeard(ids: number[], id: number, heard: boolean): number[] {
  if (heard) return ids.includes(id) ? ids : [...ids, id]
  return ids.filter((x) => x !== id)
}
