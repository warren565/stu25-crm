import { STU25_WORKSPACE_ID, TABLES, type BaserowRow, type CrmData } from '../types'

const BASEROW_ORIGIN = 'https://api.baserow.io'
const MAX_ATTEMPTS = 5

type BaserowPage = {
  count?: number
  next?: string | null
  results?: BaserowRow[]
}

/**
 * Clean up a token pasted from a phone clipboard: whitespace/newlines,
 * zero-width characters, smart or straight quotes, and a leading "Token ".
 */
export function cleanToken(raw: string): string {
  let token = (raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
  token = token.replace(/^["'\u2018\u2019\u201C\u201D\u201E\u00AB\u00BB\u0060]+|["'\u2018\u2019\u201C\u201D\u201E\u00AB\u00BB\u0060]+$/g, '')
  token = token.replace(/^Token\s+/i, '')
  return token.replace(/\s+/g, '')
}

/**
 * Baserow returns pagination "next" links as http://api.baserow.io/...
 * On an HTTPS page (GitHub Pages) the browser blocks that http:// fetch as
 * mixed content, which Safari reports as "TypeError: Load failed".
 * Always force https.
 */
export function resolveNext(next: string | null | undefined): string | null {
  if (!next) return null
  let url: URL
  try {
    url = new URL(next, BASEROW_ORIGIN)
  } catch {
    return null
  }
  if (url.protocol === 'http:') url.protocol = 'https:'
  return url.toString()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Polite backoff for background polling: when Baserow answers 429 (rate limited), silent refreshes
 * pause, starting at 20s and doubling on repeated 429s (max 2 min). Any successful response resets it.
 */
let rateLimitUntil = 0
let rateLimitStrikes = 0

export function baserowRateLimitedUntil(): number {
  return rateLimitUntil
}

function noteRateLimit(retryAfterSec: number): void {
  rateLimitStrikes = Math.min(rateLimitStrikes + 1, 4)
  const backoff = Math.min(20_000 * 2 ** (rateLimitStrikes - 1), 120_000)
  const retry = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0
  rateLimitUntil = Math.max(rateLimitUntil, Date.now() + Math.max(backoff, retry))
}

async function fetchPage(url: string, token: string, tableId: number): Promise<BaserowPage> {
  let lastError = ''
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response: Response
    try {
      response = await fetch(url, {
        headers: { Authorization: 'Token ' + token },
        cache: 'no-store',
      })
    } catch {
      lastError = 'Could not reach Baserow. Check your connection and tap Refresh.'
      if (attempt < MAX_ATTEMPTS) {
        await sleep(600 * 2 ** (attempt - 1))
        continue
      }
      throw new Error(lastError)
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error('Baserow rejected this token. Disconnect and paste a valid database token.')
    }
    if (response.status === 429) noteRateLimit(Number(response.headers.get('Retry-After')))
    if (response.status === 429 || response.status >= 500) {
      lastError =
        response.status === 429
          ? 'Baserow is busy (rate limited). Wait a moment and tap Refresh.'
          : 'Baserow had a server error (' + response.status + '). Tap Refresh to try again.'
      if (attempt < MAX_ATTEMPTS) {
        const retryAfter = Number(response.headers.get('Retry-After'))
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10000)
            : Math.min(800 * 2 ** (attempt - 1), 8000)
        await sleep(waitMs)
        continue
      }
      throw new Error(lastError)
    }
    if (!response.ok) {
      throw new Error('Baserow request failed (' + response.status + ') for table ' + tableId + '.')
    }
    rateLimitStrikes = 0
    rateLimitUntil = 0
    return (await response.json()) as BaserowPage
  }
  throw new Error(lastError || 'Baserow request failed for table ' + tableId + '.')
}

export async function fetchTable(token: string, tableId: number): Promise<BaserowRow[]> {
  const rows: BaserowRow[] = []
  let url: string | null =
    BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/?user_field_names=true&size=200'
  let pages = 0

  while (url) {
    pages += 1
    if (pages > 80) {
      throw new Error('Baserow pagination exceeded the safety limit.')
    }
    const page = await fetchPage(url, token, tableId)
    if (Array.isArray(page.results)) {
      rows.push(...page.results)
    }
    url = resolveNext(page.next)
  }

  return rows
}

let inflight: { token: string; promise: Promise<CrmData> } | null = null

async function loadAll(token: string): Promise<CrmData> {
  // Load one table at a time (small tables first) so we never burst Baserow
  // with parallel requests, which can trigger 429 throttling.
  const bookings = await fetchTable(token, TABLES.bookings)
  const callbacks = await fetchTable(token, TABLES.callbacks)
  const recordings = await fetchTable(token, TABLES.recordings)
  const documents = await fetchTable(token, TABLES.documents)
  const customers = await fetchTable(token, TABLES.customers).catch(() => [] as BaserowRow[])
  const invoices = await fetchTable(token, TABLES.invoices).catch(() => [] as BaserowRow[])
  const leads = await fetchTable(token, TABLES.leads)
  return { leads, bookings, callbacks, recordings, documents, customers, invoices }
}

export function fetchCrmData(rawToken: string): Promise<CrmData> {
  const token = cleanToken(rawToken)
  // Share one in-flight load (React StrictMode mounts effects twice in dev,
  // and refresh/auto-refresh can overlap).
  if (inflight && inflight.token === token) return inflight.promise
  const promise = loadAll(token).finally(() => {
    if (inflight?.promise === promise) inflight = null
  })
  inflight = { token, promise }
  return promise
}

/**
 * Update a booking's Status in Baserow (used by Ignore / Restore).
 * Throws on failure so the caller can fall back to the localStorage mirror.
 */
export async function updateBookingStatus(rawToken: string, rowId: number, status: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.bookings + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Status: status }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Rename a call recording's Business_Name in Baserow (Call Recordings table).
 * Throws on failure so the caller can keep the local contact name instead.
 */
export async function updateRecordingName(rawToken: string, rowId: number, name: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.recordings + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Business_Name: name }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Set a SignWell Documents row's Status (e.g. "Ignored" when Warren ignores a stale
 * pending agreement, or the previous status on Restore). Status is a text field.
 */
export async function updateSignWellStatus(rawToken: string, rowId: number, status: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.documents + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Status: status }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Baserow field that holds the business name in each table (checked against the
 * live Baserow schema): Leads 1398836 uses lowercase "business_name"; Bookings
 * 1398837, Callbacks 1398838 and Call Recordings 1398839 use "Business_Name".
 */
export const BUSINESS_FIELD = {
  leads: 'business_name',
  bookings: 'Business_Name',
  callbacks: 'Business_Name',
  recordings: 'Business_Name',
} as const

export type BusinessTableId = keyof typeof BUSINESS_FIELD

/** Write a corrected business name to one Baserow row. */
export async function updateBusinessName(
  rawToken: string,
  table: BusinessTableId,
  rowId: number,
  business: string,
): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES[table] + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ [BUSINESS_FIELD[table]]: business }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Update a booking's Status and Notes together (Ignore writes the [ignored_at:YYYY-MM-DD]
 * marker into Notes; Restore removes it). Throws on failure.
 */
export async function updateBookingStatusAndNotes(
  rawToken: string,
  rowId: number,
  status: string,
  notes: string,
): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.bookings + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Status: status, Notes: notes }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Set a lead's War_Status in Baserow "Las Vegas Leads" (1398836), e.g. "Bad Lead"
 * when Warren marks a Bad Lead, or the previous value on Restore. Only War_Status
 * is sent, so business_name, phone and every other lead field stay untouched.
 */
export async function updateLeadWarStatus(rawToken: string, rowId: number, warStatus: string): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.leads + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ War_Status: warStatus }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Re-call resubmission: write a lead's status columns in "Las Vegas Leads" (1398836),
 * e.g. { War_Status: 'Re-call (...)' } or also Kelly_Status for Kelly campaigns.
 * Only the given status fields are sent; business_name, phone, notes and every other field stay untouched.
 */
export async function updateLeadRecallStatus(
  rawToken: string,
  rowId: number,
  fields: { War_Status: string; Kelly_Status?: string },
): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  const url =
    BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.leads + '/' + rowId + '/?user_field_names=true'
  let response: Response
  try {
    response = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) {
    throw new Error('Baserow update failed (' + response.status + ').')
  }
}

/**
 * Batch-update rows in any Baserow table (max 100 rows per request).
 * Used by the unified contact rename so one edit cascades to every matching row.
 */
export async function batchPatchRows(
  rawToken: string,
  tableId: number,
  items: (Record<string, string | number> & { id: number })[],
): Promise<void> {
  const token = cleanToken(rawToken)
  if (!token) throw new Error('No Baserow token.')
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100)
    let response: Response
    try {
      response = await fetch(BASEROW_ORIGIN + '/api/database/rows/table/' + tableId + '/batch/?user_field_names=true', {
        method: 'PATCH',
        headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: chunk }),
        cache: 'no-store',
      })
    } catch {
      throw new Error('Could not reach Baserow.')
    }
    if (!response.ok) throw new Error('Baserow update failed (' + response.status + ') for table ' + tableId + '.')
  }
}


type BaserowDatabaseToken = {
  id: number
  name: string
  workspace: number
  key: string
}

/**
 * Sign in directly to Baserow with email + password, fetch the Stu 25 workspace
 * (267280) Database Token, and return only that database token key.
 * Password and JWT are never stored anywhere.
 */
export async function signInWithBaserow(email: string, password: string): Promise<string> {
  const cleanEmail = email.trim()
  if (!cleanEmail || !password) {
    throw new Error('Enter your Baserow email and password.')
  }

  let authResponse: Response
  try {
    authResponse = await fetch(BASEROW_ORIGIN + '/api/user/token-auth/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow. Check your internet connection and try again.')
  }

  if (authResponse.status === 400 || authResponse.status === 401) {
    throw new Error('Invalid email or password. Double-check your Baserow login and try again.')
  }
  if (!authResponse.ok) {
    throw new Error('Baserow sign-in failed (' + authResponse.status + '). Please try again.')
  }

  const authJson = (await authResponse.json()) as {
    access_token?: string
    token?: string
    two_factor_auth?: string
  }

  if (authJson.two_factor_auth) {
    throw new Error('This account requires two-factor authentication. Use "Advanced: Use API token" below.')
  }

  const jwt = (authJson.access_token || authJson.token || '').trim()
  if (!jwt) {
    throw new Error('Baserow did not return a session token. Use "Advanced: Use API token" below.')
  }

  let tokensResponse: Response
  try {
    tokensResponse = await fetch(BASEROW_ORIGIN + '/api/database/tokens/', {
      method: 'GET',
      headers: { Authorization: 'JWT ' + jwt },
      cache: 'no-store',
    })
  } catch {
    throw new Error('Signed in, but could not load your Stu 25 database token. Try again.')
  }

  if (!tokensResponse.ok) {
    throw new Error('Could not load Baserow database tokens (' + tokensResponse.status + ').')
  }

  const tokens = (await tokensResponse.json()) as BaserowDatabaseToken[]
  if (!Array.isArray(tokens) || tokens.length === 0) {
    throw new Error('No Baserow database token found on this account. Use "Advanced: Use API token" below.')
  }

  const stu25Token =
    tokens.find((t) => Number(t.workspace) === STU25_WORKSPACE_ID && cleanToken(t.key)) ??
    (tokens.length === 1 ? tokens[0] : undefined)

  if (!stu25Token || !cleanToken(stu25Token.key)) {
    throw new Error('No database token found for the Stu 25 workspace. Paste your token under "Advanced: Use API token".')
  }

  return cleanToken(stu25Token.key)
}
