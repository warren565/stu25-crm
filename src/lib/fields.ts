import type { BaserowRow } from '../types'

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function stringifyField(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    return value.map(stringifyField).filter(Boolean).join(', ')
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (typeof obj.value === 'string' || typeof obj.value === 'number') {
      return String(obj.value).trim()
    }
    if (typeof obj.name === 'string') return obj.name.trim()
    if (typeof obj.url === 'string') return obj.url.trim()
    if (typeof obj.label === 'string') return obj.label.trim()
  }
  return ''
}

function fieldMap(row: BaserowRow): Map<string, unknown> {
  const map = new Map<string, unknown>()
  for (const [key, value] of Object.entries(row)) {
    map.set(normalizeKey(key), value)
  }
  return map
}

export function field(row: BaserowRow, ...aliases: string[]): string {
  const map = fieldMap(row)
  for (const alias of aliases) {
    const text = stringifyField(map.get(normalizeKey(alias)))
    if (text) return text
  }
  return ''
}

export function hasValue(row: BaserowRow, ...aliases: string[]): boolean {
  return field(row, ...aliases).length > 0
}

/** Warren's own test line (matches is_test_phone() in baserow_sync.py). */
export const TEST_PHONE_LAST10 = '7029028053'

const TEST_PHONE_FIELDS = ['Phone', 'phone', 'Caller_Phone', 'phone_e164', 'Recipient_Phone']

export function isTestPhone(value: unknown): boolean {
  const digits = stringifyField(value).replace(/\D/g, '')
  return digits.length >= 10 && digits.slice(-10) === TEST_PHONE_LAST10
}

/**
 * A row is Test when its Category / Tag / Status contains the word "test" (case-insensitive),
 * or when its phone number is Warren's test line (702) 902-8053.
 */
export function isTestRow(row: BaserowRow): boolean {
  for (const alias of ['Category', 'Tag', 'Tags', 'Status']) {
    // Whole-word match so real statuses like "latest SignWell email" are not treated as Test.
    if (/\btests?\b|\btesting\b/i.test(field(row, alias))) return true
  }
  return TEST_PHONE_FIELDS.some((alias) => isTestPhone(field(row, alias)))
}

export function realRows<T extends BaserowRow>(rows: T[]): T[] {
  return rows.filter((row) => !isTestRow(row))
}

export function countTestRows(rows: BaserowRow[]): number {
  return rows.reduce((sum, row) => sum + (isTestRow(row) ? 1 : 0), 0)
}

export function matchesQuery(haystacks: string[], query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return haystacks.some((part) => part.toLowerCase().includes(q))
}

/** Placeholder text Baserow lead rows use when there is no real website / Instagram. */
const MISSING_VALUES = new Set([
  'none',
  'no',
  'n/a',
  'na',
  'not found',
  'notfound',
  'null',
  'nil',
  'unknown',
  '-',
  '--',
  '\u2014',
  '\u2013',
  'false',
  '0',
  'no website',
  'no instagram',
])

export function isMissingValue(value: string): boolean {
  const v = value.trim().toLowerCase().replace(/[.!]+$/, '')
  return v.length === 0 || MISSING_VALUES.has(v)
}

const DOMAIN_RE = /^(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i

/** Returns a real website URL for a lead, or '' when the lead has none. */
export function leadWebsite(row: BaserowRow): string {
  const direct = field(row, 'website_url', 'Website_URL')
  if (direct && !isMissingValue(direct) && DOMAIN_RE.test(direct.trim())) return direct.trim()
  const raw = field(row, 'Website', 'website')
  if (!raw || isMissingValue(raw)) return ''
  // Values look like "Yes (https://www.example.com/)".
  const paren = raw.match(/\(([^)]+)\)/)
  const candidate = (paren ? paren[1] : raw.replace(/^yes\b[:\s-]*/i, '')).trim().split(/\s+/)[0] ?? ''
  if (!candidate || isMissingValue(candidate)) return ''
  return DOMAIN_RE.test(candidate) ? candidate : ''
}

export function hasWebsite(row: BaserowRow): boolean {
  return leadWebsite(row).length > 0
}

const IG_HANDLE_RE = /^@?[a-z0-9._]{1,30}$/i

function cleanHandle(value: string): string {
  let v = value.trim()
  const url = v.match(/instagram\.com\/([a-z0-9._]+)/i)
  if (url) v = url[1]
  v = v.replace(/^@/, '').replace(/\/+$/, '')
  if (!v || isMissingValue(v) || !IG_HANDLE_RE.test(v)) return ''
  return '@' + v
}

/** Returns a real Instagram handle ("@name") for a lead, or '' when the lead has none. */
export function leadInstagram(row: BaserowRow): string {
  const direct = field(row, 'instagram_handle', 'Instagram_Handle', 'IG_Handle', 'ig_handle')
  if (direct && !isMissingValue(direct)) {
    const handle = cleanHandle(direct.split(/[;,\s]/)[0] ?? '')
    if (handle) return handle
  }
  const raw = field(row, 'Instagram', 'instagram')
  if (!raw || isMissingValue(raw)) return ''
  const at = raw.match(/@([a-z0-9._]{1,30})/i)
  if (at) return '@' + at[1]
  const url = raw.match(/instagram\.com\/([a-z0-9._]+)/i)
  if (url) return '@' + url[1]
  const bare = raw.replace(/^yes\b[:\s-]*/i, '').trim()
  if (/^yes\b/i.test(raw)) return cleanHandle(bare.split(/[;,\s]/)[0] ?? '')
  return ''
}

export function hasInstagram(row: BaserowRow): boolean {
  return leadInstagram(row).length > 0
}
