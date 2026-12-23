// Starred (favorite) text threads, saved in this browser's localStorage.
// Keys are normalized thread phone numbers (same key TextsView uses for t.phone).

export const STARRED_TEXTS_KEY = 'stu25_starred_texts_v1'
export const STARRED_TEXTS_EVENT = 'stu25-starred-texts-changed'

export function readStarredTexts(): Set<string> {
  try {
    const raw = localStorage.getItem(STARRED_TEXTS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((p): p is string => typeof p === 'string' && p.length > 0))
  } catch {
    return new Set()
  }
}

export function writeStarredTexts(starred: Set<string>): void {
  try {
    localStorage.setItem(STARRED_TEXTS_KEY, JSON.stringify([...starred]))
  } catch {
    // Storage full or blocked: keep the in-memory state for this session.
  }
  try {
    window.dispatchEvent(new Event(STARRED_TEXTS_EVENT))
  } catch {
    // ignore
  }
}
