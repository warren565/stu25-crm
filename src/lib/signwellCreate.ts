import type { BaserowRow } from '../types'
import { TABLES } from '../types'
import { cleanToken } from './baserow'
import { readToken } from './storage'

/**
 * "Create SignWell" support for the SignWell tab.
 *
 * - Drafts are always logged to Baserow SignWell Documents (1398840) in live mode.
 * - Demo Mode (no stored Baserow token) keeps created rows in this browser only.
 * - Optional: create & send through the SignWell API using a key the user types in.
 *   The key lives only in this browser's localStorage (never in the repo or bundle).
 *
 * App.tsx reloads Baserow every ~10s and replaces data.documents, so rows created
 * here are mirrored in localStorage and merged back into the list by SignWellView.
 */

export const SIGNWELL_API_KEY_STORAGE = 'stu25_signwell_api_key'
export const SIGNWELL_CREATED_STORAGE = 'stu25_signwell_created_v1'
export const SIGNWELL_DETAILS_STORAGE = 'stu25_signwell_created_details_v1'
export const SIGNWELL_APP_URL = 'https://www.signwell.com/app/'
const SIGNWELL_API = 'https://www.signwell.com/api/v1/documents'
const BASEROW_ORIGIN = 'https://api.baserow.io'

export type SignWellPresetId = 'website' | 'retainer' | 'video' | 'custom'

export const SIGNWELL_PRESETS: { id: SignWellPresetId; label: string; title: string; scope: string }[] = [
  {
    id: 'website',
    label: 'Website Build & Redesign',
    title: 'Website Build & Redesign Agreement',
    scope:
      'Stu 25 will design and build (or redesign) the Client\'s website, including:\n' +
      '- Modern, mobile-friendly design matching the Client\'s brand\n' +
      '- Up to 5 pages (Home, About, Services, Gallery, Contact) unless noted otherwise\n' +
      '- Contact / quote request form and click-to-call buttons\n' +
      '- Basic on-page SEO setup (titles, descriptions, Google Business Profile link)\n' +
      '- One round of revisions before launch\n' +
      'Timeline: typically 7-14 business days after content and access are received.',
  },
  {
    id: 'retainer',
    label: 'Monthly Retainer',
    title: 'Monthly Marketing Retainer Agreement',
    scope:
      'Stu 25 will provide ongoing monthly marketing services for the Client, which may include:\n' +
      '- Website hosting, updates, and maintenance\n' +
      '- Social media content planning and posting\n' +
      '- Short-form video / reels production\n' +
      '- Monthly performance summary\n' +
      'Term: month-to-month, billed on the same day each month. Either party may cancel with 7 days written notice.',
  },
  {
    id: 'video',
    label: 'Video Production',
    title: 'Video Production Services Agreement',
    scope:
      'Stu 25 will produce video content for the Client, including:\n' +
      '- Planning / shot list and creative direction\n' +
      '- Filming and/or AI-assisted video production as agreed\n' +
      '- Editing, captions, music, and brand graphics\n' +
      '- Delivery of vertical (9:16) and/or horizontal (16:9) versions\n' +
      '- One round of revisions per video\n' +
      'The Client receives a license to use the delivered videos for its own marketing.',
  },
  { id: 'custom', label: 'Custom', title: '', scope: '' },
]

export type SignWellDraftInput = {
  title: string
  preset: SignWellPresetId
  business: string
  signerName: string
  signerEmail: string
  amount: string
  scope: string
  pdfName: string
  pdfBase64: string
}

export type CreatedSignWellDetails = SignWellDraftInput & {
  status: string
  documentId: string
  signWellUrl: string
  createdAt: string
  viaApi: boolean
}

/** Live mode = a Baserow token is stored on this device. Demo Mode stores none. */
export function signWellLiveMode(): boolean {
  return Boolean(readToken())
}

export function readSignWellApiKey(): string {
  try {
    return (localStorage.getItem(SIGNWELL_API_KEY_STORAGE) ?? '').trim()
  } catch {
    return ''
  }
}

export function writeSignWellApiKey(key: string): void {
  try {
    const clean = key.trim()
    if (clean) localStorage.setItem(SIGNWELL_API_KEY_STORAGE, clean)
    else localStorage.removeItem(SIGNWELL_API_KEY_STORAGE)
  } catch {
    // Storage blocked.
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return parsed == null ? fallback : (parsed as T)
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked.
  }
}

export function readCreatedSignWellRows(): BaserowRow[] {
  const rows = readJson<unknown>(SIGNWELL_CREATED_STORAGE, [])
  if (!Array.isArray(rows)) return []
  return rows.filter((r): r is BaserowRow => Boolean(r) && typeof r === 'object' && typeof (r as BaserowRow).id === 'number')
}

export function rememberCreatedSignWellRow(row: BaserowRow): void {
  const rows = readCreatedSignWellRows().filter((r) => r.id !== row.id)
  writeJson(SIGNWELL_CREATED_STORAGE, [row, ...rows].slice(0, 100))
}

export function readCreatedSignWellDetails(): Record<string, CreatedSignWellDetails> {
  const map = readJson<unknown>(SIGNWELL_DETAILS_STORAGE, {})
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, CreatedSignWellDetails>) : {}
}

export function rememberCreatedSignWellDetails(rowId: number, details: CreatedSignWellDetails): void {
  writeJson(SIGNWELL_DETAILS_STORAGE, { ...readCreatedSignWellDetails(), [String(rowId)]: details })
}

/** Merge rows created from this page into the list (Baserow rows win once they sync in). */
export function mergeCreatedSignWell(documents: BaserowRow[], created: BaserowRow[]): BaserowRow[] {
  if (created.length === 0) return documents
  const ids = new Set(documents.map((row) => row.id))
  const extra = created.filter((row) => !ids.has(row.id))
  return extra.length ? [...extra, ...documents] : documents
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

export function formatContractAmount(raw: string): string {
  const clean = raw.replace(/[$,\s]/g, '')
  if (!clean) return ''
  const n = Number(clean)
  if (!Number.isFinite(n)) return raw.trim()
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function scopeHtml(scope: string): string {
  const lines = scope.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return '<p class="muted">Scope to be agreed in writing by both parties.</p>'
  const out: string[] = []
  let inList = false
  for (const line of lines) {
    const bullet = /^[-*\u2022]\s+/.test(line)
    if (bullet) {
      if (!inList) {
        out.push('<ul>')
        inList = true
      }
      out.push('<li>' + escapeHtml(line.replace(/^[-*\u2022]\s+/, '')) + '</li>')
    } else {
      if (inList) {
        out.push('</ul>')
        inList = false
      }
      out.push('<p>' + escapeHtml(line) + '</p>')
    }
  }
  if (inList) out.push('</ul>')
  return out.join('\n')
}

/** Printable contract document (Stu 25 style, matches the existing Stu 25 agreements). */
export function buildContractHtml(input: SignWellDraftInput, createdAt = new Date()): string {
  const preset = SIGNWELL_PRESETS.find((p) => p.id === input.preset)
  const title = input.title.trim() || preset?.title || 'Services Agreement'
  const amount = formatContractAmount(input.amount)
  const dateLabel = createdAt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
  const client = input.business.trim() || input.signerName.trim() || 'Client'
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { size: Letter; margin: 0.75in; }
body { font-family: Georgia, 'DejaVu Serif', serif; font-size: 11pt; line-height: 1.45; color: #1d232b; max-width: 7.2in; margin: 0 auto; padding: 24px; }
h1 { font-family: Arial, 'DejaVu Sans', sans-serif; font-size: 20pt; color: #1f3a5f; margin: 0 0 4px; }
.sub { font-family: Arial, sans-serif; font-size: 9.5pt; color: #5a6676; margin-bottom: 16px; }
h2 { font-family: Arial, sans-serif; font-size: 12pt; color: #1f3a5f; border-bottom: 1px solid #d5dce6; padding-bottom: 3px; margin: 18px 0 6px; }
table { width: 100%; border-collapse: collapse; margin: 4px 0 10px; }
th { font-family: Arial, sans-serif; background: #1f3a5f; color: #fff; text-align: left; padding: 6px 8px; font-size: 9.5pt; }
td { border-bottom: 1px solid #d5dce6; padding: 5px 8px; vertical-align: top; }
td.k { font-family: Arial, sans-serif; font-weight: 600; width: 32%; color: #33404f; }
ul { margin: 4px 0 8px 18px; } li { margin-bottom: 3px; }
.muted { color: #5a6676; }
.sig { margin-top: 28px; page-break-inside: avoid; }
.sig td { border: none; padding: 18px 10px 4px 0; }
.line { border-bottom: 1px solid #1d232b; height: 34px; }
.lab { font-family: Arial, sans-serif; font-size: 8.5pt; color: #5a6676; text-transform: uppercase; letter-spacing: .4px; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<div class="sub">Stu 25 &middot; Prepared ${escapeHtml(dateLabel)}</div>
<table>
<tr><th style="width:50%">SERVICE PROVIDER</th><th>CLIENT</th></tr>
<tr><td><b>Stu 25</b> (stu25.com)<br>Warren Thompson &amp; Kelly<br>Las Vegas, Nevada</td>
<td><b>${escapeHtml(client)}</b><br>Signer: ${escapeHtml(input.signerName.trim() || '________________')}<br>Email: ${escapeHtml(input.signerEmail.trim() || '________________')}</td></tr>
</table>
<h2>1. Scope of Services</h2>
${scopeHtml(input.scope)}
<h2>2. Fees</h2>
<table>
<tr><td class="k">Contract amount</td><td>${escapeHtml(amount || 'As agreed in writing')}</td></tr>
<tr><td class="k">Agreement type</td><td>${escapeHtml(preset?.label ?? 'Custom')}</td></tr>
</table>
<h2>3. Terms</h2>
<p>Work begins once this agreement is signed and any agreed deposit is received. Changes to the scope are agreed in writing by both parties before additional work is performed. Either party may end this agreement with written notice; the Client pays for work completed up to that date.</p>
<h2>4. Signatures</h2>
<p>By signing below, both parties agree to the scope, fees, and terms above.</p>
<table class="sig">
<tr><td style="width:46%"><div class="line"></div><div class="lab">Client signature (${escapeHtml(input.signerName.trim() || client)})</div></td><td style="width:8%"></td><td><div class="line"></div><div class="lab">Date</div></td></tr>
<tr><td><div class="line"></div><div class="lab">Stu 25 signature</div></td><td></td><td><div class="line"></div><div class="lab">Date</div></td></tr>
</table>
</body></html>`
}

/** Open the contract in a new window and trigger the browser print dialog (Save as PDF). */
export function printContract(input: SignWellDraftInput, createdAt?: Date): boolean {
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.open()
  win.document.write(buildContractHtml(input, createdAt))
  win.document.close()
  win.focus()
  window.setTimeout(() => {
    try {
      win.print()
    } catch {
      // User can print from the window manually.
    }
  }, 350)
  return true
}

export function downloadUploadedPdf(name: string, base64: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name || 'contract.pdf'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function utf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

export type SignWellApiResult = {
  documentId: string
  status: string
  url: string
}

/** Create (and send) a document through the SignWell API. SignWell allows browser CORS (Access-Control-Allow-Origin: *). */
export async function createSignWellViaApi(apiKey: string, input: SignWellDraftInput): Promise<SignWellApiResult> {
  const file = input.pdfBase64
    ? { name: input.pdfName || 'contract.pdf', file_base64: input.pdfBase64 }
    : { name: (input.title.trim() || 'contract').replace(/[^\w.-]+/g, '_') + '.html', file_base64: utf8Base64(buildContractHtml(input)) }
  const body = {
    test_mode: false,
    draft: false,
    with_signature_page: true,
    name: input.title.trim() || 'Stu 25 Agreement',
    files: [file],
    recipients: [
      {
        id: '1',
        name: input.signerName.trim() || input.business.trim() || input.signerEmail.trim(),
        email: input.signerEmail.trim(),
      },
    ],
  }
  let response: Response
  try {
    response = await fetch(SIGNWELL_API, {
      method: 'POST',
      headers: { 'X-Api-Key': apiKey.trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach SignWell from this browser.')
  }
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const detail =
      typeof json.message === 'string'
        ? json.message
        : typeof json.error === 'string'
          ? json.error
          : json.errors
            ? JSON.stringify(json.errors).slice(0, 200)
            : ''
    throw new Error('SignWell returned ' + response.status + (detail ? ': ' + detail : '') + '.')
  }
  const recipients = Array.isArray(json.recipients) ? (json.recipients as Record<string, unknown>[]) : []
  const signingUrl = recipients.map((r) => (typeof r.signing_url === 'string' ? r.signing_url : '')).find(Boolean) ?? ''
  const embedded = typeof json.embedded_edit_url === 'string' ? json.embedded_edit_url : ''
  return {
    documentId: typeof json.id === 'string' ? json.id : '',
    status: typeof json.status === 'string' ? json.status : 'Sent',
    url: signingUrl || embedded,
  }
}

export type SignWellRowPayload = {
  Document_ID: string
  Title: string
  Recipient_Name: string
  Recipient_Email: string
  Status: string
  Amount: string
  Sent_At: string
  Completed_At: string
  SignWell_URL: string
  Category: string
}

export function buildSignWellRowPayload(
  input: SignWellDraftInput,
  result: { status: string; documentId: string; url: string; sentAt: string },
): SignWellRowPayload {
  const business = input.business.trim()
  const signer = input.signerName.trim()
  const recipient = business && signer && business !== signer ? business + ' (' + signer + ')' : business || signer
  return {
    Document_ID: result.documentId || 'crm-draft-' + Date.now().toString(36),
    Title: input.title.trim() || 'Stu 25 Agreement',
    Recipient_Name: recipient,
    Recipient_Email: input.signerEmail.trim(),
    Status: result.status,
    Amount: input.amount.replace(/[$,\s]/g, ''),
    Sent_At: result.sentAt,
    Completed_At: '',
    SignWell_URL: result.url,
    Category: '',
  }
}

/** POST a new row to Baserow SignWell Documents (1398840). */
export async function createSignWellBaserowRow(payload: SignWellRowPayload): Promise<BaserowRow> {
  const token = cleanToken(readToken())
  if (!token) throw new Error('No Baserow token on this device.')
  let response: Response
  try {
    response = await fetch(BASEROW_ORIGIN + '/api/database/rows/table/' + TABLES.documents + '/?user_field_names=true', {
      method: 'POST',
      headers: { Authorization: 'Token ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Could not reach Baserow.')
  }
  if (!response.ok) throw new Error('Baserow could not save this SignWell document (' + response.status + ').')
  return (await response.json()) as BaserowRow
}

/** Demo Mode: build a local-only row with a negative id so it never collides with Baserow ids. */
export function buildLocalSignWellRow(payload: SignWellRowPayload): BaserowRow {
  return { id: -Date.now(), order: '0', ...payload } as unknown as BaserowRow
}
