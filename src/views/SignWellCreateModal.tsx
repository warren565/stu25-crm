import { useEffect, useState } from 'react'
import {
  SIGNWELL_APP_URL,
  SIGNWELL_PRESETS,
  buildLocalSignWellRow,
  buildSignWellRowPayload,
  createSignWellBaserowRow,
  createSignWellViaApi,
  downloadUploadedPdf,
  isValidEmail,
  printContract,
  readSignWellApiKey,
  rememberCreatedSignWellDetails,
  rememberCreatedSignWellRow,
  signWellLiveMode,
  writeSignWellApiKey,
  type SignWellDraftInput,
  type SignWellPresetId,
} from '../lib/signwellCreate'
import type { BaserowRow } from '../types'

/** Defaults Warren asked for (Dec 23, 2026). The modal unmounts on close, so reopening resets to these. */
const DEFAULT_BUSINESS = 'STU25'
const DEFAULT_SIGNER_NAME = 'Warren A Thompson'

type Props = {
  onClose: () => void
  onCreated: (row: BaserowRow, message: string) => void
}

type Done = {
  row: BaserowRow
  input: SignWellDraftInput
  status: string
  viaApi: boolean
  url: string
  demo: boolean
  apiError: string
  baserowError: string
}

const INPUT =
  'mt-1 min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-white outline-none placeholder:text-zinc-600 focus:border-emerald-400 sm:text-sm'
const LABEL = 'block text-xs font-medium text-zinc-300'

const MAX_PDF_BYTES = 10 * 1024 * 1024

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
    }
    reader.onerror = () => reject(new Error('Could not read that PDF.'))
    reader.readAsDataURL(file)
  })
}

export function SignWellCreateModal({ onClose, onCreated }: Props) {
  const live = signWellLiveMode()
  const [preset, setPreset] = useState<SignWellPresetId>('website')
  const [title, setTitle] = useState(SIGNWELL_PRESETS[0].title)
  const [scope, setScope] = useState(SIGNWELL_PRESETS[0].scope)
  const [business, setBusiness] = useState(DEFAULT_BUSINESS)
  const [signerName, setSignerName] = useState(DEFAULT_SIGNER_NAME)
  const [signerEmail, setSignerEmail] = useState('')
  const [amount, setAmount] = useState('')
  const [pdfName, setPdfName] = useState('')
  const [pdfBase64, setPdfBase64] = useState('')
  const [apiKey, setApiKey] = useState(readSignWellApiKey)
  const [showKey, setShowKey] = useState(false)
  const [sendViaApi, setSendViaApi] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<Done | null>(null)

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  function changePreset(next: SignWellPresetId) {
    const prevPreset = SIGNWELL_PRESETS.find((p) => p.id === preset)
    const nextPreset = SIGNWELL_PRESETS.find((p) => p.id === next)
    setPreset(next)
    if (!nextPreset) return
    // Only replace title/scope the user has not customized.
    if (!title.trim() || title === prevPreset?.title) setTitle(nextPreset.title)
    if (!scope.trim() || scope === prevPreset?.scope) setScope(nextPreset.scope)
  }

  async function onPdf(file: File | undefined) {
    setError('')
    if (!file) {
      setPdfName('')
      setPdfBase64('')
      return
    }
    if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      setError('Please choose a PDF file.')
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      setError('That PDF is over 10 MB. Please use a smaller file.')
      return
    }
    try {
      setPdfBase64(await readFileBase64(file))
      setPdfName(file.name)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that PDF.')
    }
  }

  function currentInput(): SignWellDraftInput {
    return { title, preset, business, signerName, signerEmail, amount, scope, pdfName, pdfBase64 }
  }

  async function submit() {
    setError('')
    if (!title.trim()) {
      setError('Add a document / contract title.')
      return
    }
    if (!signerEmail.trim() || !isValidEmail(signerEmail)) {
      setError('Enter a valid signer email.')
      return
    }
    if (!business.trim() && !signerName.trim()) {
      setError('Add the client / business name or the signer name.')
      return
    }
    const useApi = sendViaApi && Boolean(apiKey.trim())
    if (sendViaApi && !apiKey.trim()) {
      setError('Enter your SignWell API key to create & send through SignWell, or turn that option off to save a draft.')
      return
    }
    setBusy(true)
    const input = currentInput()
    const now = new Date()
    let status = 'Draft'
    let documentId = ''
    let url = ''
    let apiError = ''
    let viaApi = false

    if (useApi) {
      writeSignWellApiKey(apiKey)
      try {
        const result = await createSignWellViaApi(apiKey, input)
        viaApi = true
        documentId = result.documentId
        url = result.url
        status = /draft|created/i.test(result.status) ? 'Sent' : result.status.charAt(0).toUpperCase() + result.status.slice(1)
      } catch (err) {
        apiError = err instanceof Error ? err.message : 'SignWell request failed.'
      }
    }

    const payload = buildSignWellRowPayload(input, {
      status,
      documentId,
      url,
      sentAt: viaApi ? now.toISOString() : '',
    })

    let row: BaserowRow
    let baserowError = ''
    if (live) {
      try {
        row = await createSignWellBaserowRow(payload)
      } catch (err) {
        baserowError = err instanceof Error ? err.message : 'Baserow save failed.'
        row = buildLocalSignWellRow(payload)
      }
    } else {
      row = buildLocalSignWellRow(payload)
    }
    rememberCreatedSignWellRow(row)
    rememberCreatedSignWellDetails(row.id, {
      ...input,
      // Don't keep the PDF bytes in localStorage (can be large).
      pdfBase64: '',
      status,
      documentId,
      signWellUrl: url,
      createdAt: now.toISOString(),
      viaApi,
    })

    const message = viaApi
      ? 'Created & sent through SignWell' + (baserowError ? ', but ' + baserowError + ' Saved on this device only.' : ' and logged to SignWell Documents.')
      : apiError
        ? 'SignWell send failed (' + apiError + '). Saved as a Draft instead — not sent.'
        : live
          ? baserowError
            ? baserowError + ' Draft saved on this device only.'
            : 'Draft saved to SignWell Documents. Not sent through SignWell yet.'
          : 'Draft saved on this device (Demo Mode does not write to Baserow). Not sent through SignWell.'
    onCreated(row, message)
    setDone({ row, input, status, viaApi, url, demo: !live, apiError, baserowError })
    setBusy(false)
  }

  function printOrDownload() {
    if (!done) return
    if (done.input.pdfBase64) {
      downloadUploadedPdf(done.input.pdfName, done.input.pdfBase64)
      return
    }
    if (!printContract(done.input)) setError('Pop-ups are blocked. Allow pop-ups for this site to print the contract.')
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create SignWell"
      data-testid="signwell-create-modal"
      onClick={onClose}
    >
      <div
        className="max-h-[94svh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-900 p-4 shadow-2xl sm:rounded-3xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-white">{done ? 'SignWell Contract Saved' : 'Create SignWell'}</h2>
            <p className="text-xs text-zinc-400">
              {done
                ? 'Review the status below, then print or open it in SignWell.'
                : live
                  ? 'Builds a contract and logs it to SignWell Documents.'
                  : 'Demo Mode: the contract is saved on this device only.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 shrink-0 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300"
          >
            Close
          </button>
        </div>

        {done ? (
          <div className="mt-4 space-y-3" data-testid="signwell-create-done">
            <div
              className={
                'rounded-2xl border px-4 py-3 text-sm ' +
                (done.viaApi
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                  : 'border-amber-400/40 bg-amber-400/10 text-amber-100')
              }
            >
              <p className="font-semibold">
                Status: {done.viaApi ? done.status + ' via SignWell' : 'Draft — not sent through SignWell'}
              </p>
              <p className="mt-1 text-xs opacity-90">
                {done.viaApi
                  ? 'SignWell created the document and emailed the signer.'
                  : done.apiError
                    ? 'SignWell send failed: ' + done.apiError
                    : 'Saved as a draft. Use "Download Contract PDF / Print" and "Open in SignWell" to send it.'}
              </p>
              <p className="mt-1 text-xs opacity-90">
                {done.demo
                  ? 'Demo Mode: stored on this device only (Baserow not changed).'
                  : done.baserowError
                    ? done.baserowError + ' Stored on this device only.'
                    : 'Logged to Baserow SignWell Documents.'}
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-200">
              <p className="font-semibold text-white">{done.input.title}</p>
              <p>{done.input.business || done.input.signerName}</p>
              <p className="text-xs text-zinc-400">{done.input.signerEmail}</p>
              {done.row && typeof (done.row as Record<string, unknown>).Document_ID === 'string' ? (
                <p className="mt-1 text-xs text-zinc-500">Document ID: {String((done.row as Record<string, unknown>).Document_ID)}</p>
              ) : null}
            </div>
            {error ? <p className="text-sm text-rose-300">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={printOrDownload}
                className="inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950"
              >
                {done.input.pdfBase64 ? 'Download Contract PDF' : 'Download Contract PDF / Print'}
              </button>
              <a
                href={done.url || SIGNWELL_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200"
              >
                Open in SignWell
              </a>
              <button
                type="button"
                onClick={onClose}
                className="ml-auto inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-200"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className={LABEL}>
                Template / Type
                <select
                  value={preset}
                  onChange={(e) => changePreset(e.target.value as SignWellPresetId)}
                  data-testid="sw-preset"
                  className={INPUT}
                >
                  {SIGNWELL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={LABEL}>
                Document / Contract Title
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  data-testid="sw-title"
                  placeholder="e.g. Website Build Agreement"
                  className={INPUT}
                />
              </label>
              <label className={LABEL}>
                Client / Business Name
                <input
                  value={business}
                  onChange={(e) => setBusiness(e.target.value)}
                  data-testid="sw-business"
                  placeholder="Business name"
                  className={INPUT}
                />
              </label>
              <label className={LABEL}>
                Signer Name
                <input
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  data-testid="sw-signer"
                  placeholder="Owner / signer"
                  className={INPUT}
                />
              </label>
              <label className={LABEL}>
                Signer Email <span className="text-rose-300">*</span>
                <input
                  type="email"
                  required
                  value={signerEmail}
                  onChange={(e) => setSignerEmail(e.target.value)}
                  data-testid="sw-email"
                  placeholder="owner@example.com"
                  className={INPUT}
                  autoComplete="off"
                />
              </label>
              <label className={LABEL}>
                Amount / Price (USD)
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  data-testid="sw-amount"
                  placeholder="e.g. 1500"
                  className={INPUT}
                />
              </label>
            </div>
            <label className={LABEL}>
              Scope / Notes
              <textarea
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                data-testid="sw-scope"
                rows={7}
                className={INPUT + ' py-2 leading-relaxed'}
              />
            </label>
            <label className={LABEL}>
              Contract PDF (optional)
              <input
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => void onPdf(e.target.files?.[0])}
                data-testid="sw-pdf"
                className="mt-1 block w-full text-xs text-zinc-300 file:mr-3 file:min-h-10 file:rounded-xl file:border-0 file:bg-zinc-800 file:px-3 file:text-sm file:font-semibold file:text-zinc-100"
              />
              <span className="mt-1 block text-[11px] text-zinc-500">
                {pdfName ? 'Attached: ' + pdfName : 'Leave empty to generate the contract from the scope above.'}
              </span>
            </label>

            <details className="rounded-2xl border border-zinc-800 bg-zinc-950 px-3 py-2" data-testid="sw-api-section">
              <summary className="cursor-pointer text-sm font-semibold text-zinc-200">
                SignWell API Key (stored locally in your browser)
              </summary>
              <div className="mt-2 space-y-2">
                <div className="flex gap-2">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    onBlur={() => writeSignWellApiKey(apiKey)}
                    data-testid="sw-api-key"
                    placeholder="Paste SignWell API key"
                    autoComplete="off"
                    className={INPUT + ' mt-0'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="min-h-11 shrink-0 rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-300"
                  >
                    {showKey ? 'Hide' : 'Show'}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Stays in this browser only. It is never saved to the CRM code or Baserow.
                </p>
                <label className="flex items-center gap-2 text-sm text-zinc-200">
                  <input
                    type="checkbox"
                    checked={sendViaApi}
                    onChange={(e) => setSendViaApi(e.target.checked)}
                    data-testid="sw-send-api"
                    className="h-5 w-5 accent-emerald-500"
                  />
                  Create &amp; Send via SignWell API
                </label>
                {sendViaApi ? (
                  <p className="text-[11px] text-amber-200">
                    SignWell will email the signer a real signature request.
                  </p>
                ) : null}
              </div>
            </details>

            {error ? (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (!printContract(currentInput())) setError('Pop-ups are blocked. Allow pop-ups to preview the contract.')
                }}
                className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-200"
              >
                Preview / Print
              </button>
              <button
                type="submit"
                disabled={busy}
                data-testid="sw-submit"
                className="ml-auto inline-flex min-h-11 items-center rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 disabled:opacity-60"
              >
                {busy ? 'Saving…' : sendViaApi ? 'Create & Send via SignWell' : 'Save SignWell Draft'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
