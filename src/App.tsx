import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConnectScreen } from './components/ConnectScreen'
import { Header } from './components/Header'
import {
  HANDLED_NOTIFICATIONS_EVENT,
  NOTIFICATION_POLL_MS,
  OPEN_ENGAGED_EVENT,
  buildLinkNotifications,
  readHandledNotifications,
  writeHandledNotifications,
} from './lib/linkNotifications'
import { useWebsiteResearch } from './lib/websiteResearch'
import { TabBar } from './components/TabBar'
import { EmailView } from './views/EmailView'
import { TextsView } from './views/TextsView'
import { PaymentsView } from './views/PaymentsView'
import { CustomersView } from './views/CustomersView'
import { InvoicesView } from './views/InvoicesView'
import { isDueWithinDays, parseCustomers, type CustomerItem } from './lib/customers'
import { effectiveInvoiceStatus, parseInvoices } from './lib/invoices'
import {
  EMAIL_STATE_EVENT,
  fetchEmails,
  isReadEmail,
  readEmailState,
  type EmailItem,
} from './lib/emails'
import { CONTACTS_EVENT as CONTACTS_EVENT_FOR_EMAIL } from './lib/contacts'
import { OPEN_TEXT_EVENT, type TextTarget } from './lib/textCompose'
import { MANUAL_CRM_REPLY_NOTE, createOutboundText, newCrmMessageId, TEXTS_TABLE_ID, TEXT_STATE_EVENT, buildDemoTexts, countUnreadTexts, fetchTexts, patchTextNotes, readTextState, type TextItem } from './lib/texts'
import { upsertAutoReplyPausedNote, type AutoReplyThread } from './lib/autoReplies'
import { stripMediaMarkers } from './lib/textMedia'
import { buildDemoData } from './data/demo'

const SILENT_REFRESH_EVENT = 'stu25-silent-refresh'
const CASCADE_TABLES = { bookings: 1398837, callbacks: 1398838, recordings: 1398839 } as const
import {
  updateBookingStatusAndNotes,
  fetchCrmData,
  baserowRateLimitedUntil,
  fetchTable,
  updateBookingStatus,
  updateBusinessName,
  updateRecordingName,
  updateSignWellStatus,
  updateLeadRecallStatus,
  updateLeadWarStatus,
  batchPatchRows,
} from './lib/baserow'
import {
  isBadLead,
  BAD_LEADS_EVENT,
  BAD_LEADS_KEY,
  BAD_LEAD_VALUE,
  badLeadIdsToReapply,
  callPhoneKey,
  isBadLeadCall,
  markBadLocal,
  matchLeadsForCall,
  previousStatus,
  readBadLeads,
  reconcileBadLeads,
  restoreLocal,
  writeBadLeads,
  hasBadLeadStatus,
  type BadLeadState,
} from './lib/badLeads'
import {
  readCalledLeads,
  reconcileCalledLeadsWithBaserow,
  setLeadOutcomePending,
  setManualOutcomeLocal,
  writeCalledLeads,
  warStatusForManualOutcome,
  recallStatusValue,
  type CalledLeadState,
  type ManualOutcome,
} from './lib/calledLeads'
import { isBadLeadRow, leadsForCall } from './lib/recall'
import type { RecallResult } from './views/CampaignsView'
import type { CampaignAgent } from './lib/campaigns'
import {
  CONTACTS_EVENT,
  buildContacts,
  deleteContact,
  isInboundCall,
  normalizePhone,
  readContacts,
  readNameQueue,
  rowPhone,
  saveContact,
  clearContactName,
  saveContactBusiness,
  rawContactBusiness,
  businessRowKey,
  contactBusinessKeyFor,
  type BusinessTable,
  writeNameQueue,
  type ContactMap,
  type DerivedContact,
} from './lib/contacts'
import { formatPacificStamp } from './lib/dates'
import { countTestRows, field, isTestRow } from './lib/fields'
import {
  IGNORED_AT_BOOKINGS_KEY,
  IGNORED_AT_SIGNWELL_KEY,
  clearIgnoredAt,
  setIgnoredAt,
  stripIgnoredAtMarker,
  withIgnoredAtMarker,
} from './lib/ignoredAt'
import { countPendingSignature } from './lib/signwell'
import {
  activeBookings,
  hasIgnoredStatus,
  ignoredIdsToReapply,
  markIgnored,
  markRestored,
  readIgnoredState,
  readPrevStatuses,
  reconcileIgnored,
  writeIgnoredState,
  writePrevStatuses,
  type IgnoredState,
} from './lib/ignored'
import {
  clearToken,
  consumeHashToken,
  readHideTest,
  readToken,
  saveToken,
  writeFlag,
} from './lib/storage'
import {
  EMPTY_DATA,
  HIDE_TEST_KEY,
  type BaserowRow,
  type CrmData,
  type TabId,
} from './types'
import { BillsView } from './views/BillsView'
import { CampaignsView } from './views/CampaignsView'
import { LIVE_CAMPAIGN_ACTIVE_POLL_MS, LIVE_POLL_MS, refreshLiveCampaignSeed, useLiveCampaignSeed } from './lib/liveCampaigns'
import { buildCampaigns, readCampaignsState } from './lib/campaigns'
import { syncContactsWithBaserow } from './lib/contactsRemote'
import { BookingsView } from './views/BookingsView'
import { CalendarView } from './views/CalendarView'
import { createBookingRow, manualBookingDemoRow, type ManualBookingDraft } from './lib/bookings'
import { CallbacksView } from './views/CallbacksView'
import { LeadsView } from './views/LeadsView'
import { Overview } from './views/Overview'
import { RecordingsView } from './views/RecordingsView'
import { SignWellView } from './views/SignWellView'
import {
  isIgnoredSignWell,
  readIgnoredSignWell,
  readSignWellPrevStatuses,
  reconcileIgnoredSignWell,
  writeIgnoredSignWell,
  writeSignWellPrevStatuses,
} from './lib/ignoredSignwell'
import { ContactsView, type ContactDraft } from './views/ContactsView'
import { HEARD_CALLS_EVENT, HEARD_CALLS_KEY, readHeardCalls, writeHeardCalls } from './lib/heardCalls'
import {
  BUSINESS_EVENT,
  displayBusiness,
  readBusinessOverrides,
  writeBusinessOverrides,
  type BusinessOverrides,
} from './components/BusinessName'

function initialToken(): string {
  return consumeHashToken() ?? readToken()
}

export default function App() {
  const [token, setToken] = useState(initialToken)
  const [demo, setDemo] = useState(false)
  const [data, setData] = useState<CrmData>(EMPTY_DATA)
  const [loading, setLoading] = useState(() => Boolean(initialToken()))
  const [error, setError] = useState('')
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const campaignSeed = useLiveCampaignSeed()
  // Always land on Overview on a fresh open or browser refresh (ignore any #tab hash or last tab).
  // In-app tab switches and the silent 30s background refresh never touch this.
  const [tab, setTab] = useState<TabId>(() => {
    const hash = window.location.hash.replace(/^#/, '')
    // Keep one-time setup links (#token=...) intact; clear any stale tab hash from the URL.
    if (hash && !new URLSearchParams(hash).has('token')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    return 'overview'
  })
  const [hideTest, setHideTest] = useState(readHideTest)
  const [ignoredState, setIgnoredState] = useState<IgnoredState>(readIgnoredState)
  const [ignoreNotice, setIgnoreNotice] = useState('')
  const [ignoredSignWell, setIgnoredSignWell] = useState<IgnoredState>(readIgnoredSignWell)
  const [signWellIgnoreNotice, setSignWellIgnoreNotice] = useState('')
  const [contacts, setContacts] = useState<ContactMap>(readContacts)
  const [emailItems, setEmailItems] = useState<EmailItem[]>([])
  const [textItems, setTextItems] = useState<TextItem[]>([])
  const [outboxBump, setOutboxBump] = useState(0)
  const queuedAt = useRef(0)
  const [textVersion, setTextVersion] = useState(0)
  // Text buttons anywhere in the CRM open the in-app Texts thread/composer (never the phone's Messages app).
  const [textTarget, setTextTarget] = useState<TextTarget | null>(null)
  // Notification bell: link / service requests from War / Kelly campaign calls and inbound campaign texts.
  const [handledNotifications, setHandledNotifications] = useState<Record<string, number>>(readHandledNotifications)
  const [notifCheckedAt, setNotifCheckedAt] = useState<Date | null>(null)
  const [notifRefreshing, setNotifRefreshing] = useState(false)
  const { index: notifResearch } = useWebsiteResearch()
  useEffect(() => {
    const sync = () => setHandledNotifications(readHandledNotifications())
    window.addEventListener(HANDLED_NOTIFICATIONS_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(HANDLED_NOTIFICATIONS_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  useEffect(() => {
    const onOpenEngaged = () => setTab('campaigns')
    window.addEventListener(OPEN_ENGAGED_EVENT, onOpenEngaged)
    return () => window.removeEventListener(OPEN_ENGAGED_EVENT, onOpenEngaged)
  }, [])
  const [invoicePrefillCustomer, setInvoicePrefillCustomer] = useState<CustomerItem | null>(null)
  const [emailVersion, setEmailVersion] = useState(0)
  // Calls inbox: ids of inbound calls Warren marked "Heard" (localStorage only, never Baserow).
  const [heardCalls, setHeardCalls] = useState<number[]>(readHeardCalls)
  // Bad Leads: Baserow Las Vegas Leads War_Status "Bad Lead" + localStorage stu25_bad_leads_v1 mirror.
  const [badLeads, setBadLeads] = useState<BadLeadState>(readBadLeads)
  const [badLeadNotice, setBadLeadNotice] = useState('')
  // Called / Not Called: manual Mark Called / Unmark on this device (Baserow War_Status in live mode).
  const [calledLeads, setCalledLeads] = useState<CalledLeadState>(readCalledLeads)
  // Outcome bucket the Leads tab should open on when arriving from Overview (null = Leads default).
  const [leadsInitialFilter, setLeadsInitialFilter] = useState<'to_call' | 'answered' | 'voicemail' | 'not_answered' | 'all' | null>(null)
  const leadsRef = useRef<BaserowRow[]>([])
  const [contactNotice, setContactNotice] = useState('')
  const nameQueueRunning = useRef(false)
  const [businessOverrides, setBusinessOverrides] = useState<BusinessOverrides>(readBusinessOverrides)
  // Latest booking rows, so a queued Baserow write sees the result of the previous one.
  const bookingsRef = useRef<BaserowRow[]>([])
  // Serialize Baserow writes per booking so quick Ignore -> Restore taps land in order.
  const writeQueue = useRef(new Map<number, Promise<void>>())
  function enqueueWrite(id: number, job: () => Promise<void>): Promise<void> {
    const prev = writeQueue.current.get(id) ?? Promise.resolve()
    const next = prev.then(job, job)
    writeQueue.current.set(id, next)
    return next
  }

  function saveBadLeads(next: BadLeadState) {
    setBadLeads(next)
    writeBadLeads(next)
  }

  function saveCalledLeads(next: CalledLeadState) {
    setCalledLeads(next)
    writeCalledLeads(next)
  }

  async function setLeadOutcome(row: BaserowRow, outcome: ManualOutcome) {
    saveCalledLeads(setManualOutcomeLocal(readCalledLeads(), row, outcome))
    const value = warStatusForManualOutcome(row, outcome)
    if (demo || !token || value === null) return
    // Optimistic: this device's choice shows while its Baserow PATCH is in flight.
    setLeadOutcomePending(row.id, true)
    await enqueueWrite(row.id, async () => {
      try {
        await updateLeadWarStatus(token, row.id, value)
        setLocalLeadWarStatus(new Set([row.id]), value)
      } catch {
        setBadLeadNotice('Outcome saved on this device. Baserow could not be updated.')
      } finally {
        setLeadOutcomePending(row.id, false)
      }
    })
  }

  /**
   * Campaigns "Re-call": send the leads behind answered campaign calls back to the Leads list.
   * Writes 'Re-call (<time>)' to War_Status (and Kelly_Status for Kelly campaigns) in Las Vegas Leads,
   * clears this device's stale localStorage outcome for those leads, and never touches Call Recordings.
   */
  async function resubmitCallsForRecall(calls: BaserowRow[], agent: CampaignAgent): Promise<RecallResult> {
    const result: RecallResult = { queued: 0, unmatched: 0, badLeads: 0, failed: 0 }
    const targets = new Map<number, BaserowRow>()
    for (const call of calls) {
      const matches = leadsForCall(call, leadsRef.current.length ? leadsRef.current : data.leads)
      if (matches.length === 0) {
        result.unmatched += 1
        continue
      }
      const usable = matches.filter((row) => !isBadLeadRow(row))
      if (usable.length === 0) {
        result.badLeads += 1
        continue
      }
      for (const row of usable) targets.set(row.id, row)
    }
    if (targets.size === 0) return result
    const value = recallStatusValue()
    const kelly = agent === 'Kelly'
    // Clear stale local outcomes so localStorage can never override the Baserow re-call.
    const local = readCalledLeads()
    const ids = new Set(targets.keys())
    const manual = { ...(local.manual ?? {}) }
    for (const id of ids) delete manual[String(id)]
    saveCalledLeads({
      ...local,
      called: local.called.filter((id) => !ids.has(id)),
      uncalled: local.uncalled.filter((id) => !ids.has(id)),
      manual,
    })
    const applyLocal = (rowIds: Set<number>) => {
      setData((current) => ({
        ...current,
        leads: current.leads.map((row) =>
          rowIds.has(row.id) ? { ...row, War_Status: value, ...(kelly ? { Kelly_Status: value } : {}) } : row,
        ),
      }))
    }
    if (demo || !token) {
      applyLocal(ids)
      result.queued = ids.size
      return result
    }
    for (const id of ids) setLeadOutcomePending(id, true)
    const ok = new Set<number>()
    for (const id of ids) {
      await enqueueWrite(id, async () => {
        try {
          await updateLeadRecallStatus(token, id, kelly ? { War_Status: value, Kelly_Status: value } : { War_Status: value })
          ok.add(id)
        } catch {
          result.failed += 1
        }
      })
    }
    for (const id of ids) setLeadOutcomePending(id, false)
    if (ok.size) applyLocal(ok)
    result.queued = ok.size
    return result
  }

  function setLocalLeadWarStatus(ids: Set<number>, value: string | ((row: BaserowRow) => string)) {
    setData((current) => ({
      ...current,
      leads: current.leads.map((row) =>
        ids.has(row.id) ? { ...row, War_Status: typeof value === 'string' ? value : value(row) } : row,
      ),
    }))
  }

  /** Mark lead rows as Bad Lead: local mirror first (instant), then Baserow War_Status. */
  async function markBadLeadRows(rows: BaserowRow[], extraPhones: string[] = []) {
    saveBadLeads(markBadLocal(readBadLeads(), rows, extraPhones))
    setBadLeadNotice('')
    if (rows.length === 0) {
      setBadLeadNotice(
        extraPhones.length
          ? 'Marked Bad Lead on this device by phone. No matching lead was found in Las Vegas Leads.'
          : 'This call has no phone or matching lead, so it could not be marked as a Bad Lead.',
      )
      return
    }
    if (demo || !token) return
    let failed = false
    for (const row of rows) {
      await enqueueWrite(row.id, async () => {
        try {
          await updateLeadWarStatus(token, row.id, BAD_LEAD_VALUE)
          setLocalLeadWarStatus(new Set([row.id]), BAD_LEAD_VALUE)
        } catch {
          failed = true
        }
      })
    }
    if (failed) {
      setBadLeadNotice(
        'Marked Bad Lead on this device. Baserow could not be updated, so the bots may not see it yet.',
      )
    }
  }

  /** Restore lead rows: clear the local mark and put back the previous War_Status. */
  async function restoreBadLeadRows(rows: BaserowRow[], extraPhones: string[] = []) {
    const before = readBadLeads()
    const previous = new Map(rows.map((row) => [row.id, previousStatus(before, row)]))
    saveBadLeads(restoreLocal(before, rows, extraPhones))
    setBadLeadNotice('')
    if (demo || !token) return
    let failed = false
    for (const row of rows) {
      await enqueueWrite(row.id, async () => {
        const value = previous.get(row.id) ?? ''
        try {
          await updateLeadWarStatus(token, row.id, value)
          setLocalLeadWarStatus(new Set([row.id]), value)
          const latest = readBadLeads()
          if (latest.restored.includes(row.id)) {
            saveBadLeads({ ...latest, restored: latest.restored.filter((id) => id !== row.id) })
          }
        } catch {
          failed = true
        }
      })
    }
    if (failed) {
      setBadLeadNotice('Restored on this device. Baserow could not be updated, so it may still say Bad Lead there.')
    }
  }

  function markBadLeadFromCall(call: BaserowRow) {
    const matches = matchLeadsForCall(call, leadsRef.current)
    const phone = callPhoneKey(call)
    void markBadLeadRows(matches, phone ? [phone] : [])
  }

  function restoreBadLeadFromCall(call: BaserowRow) {
    const matches = matchLeadsForCall(call, leadsRef.current)
    const phone = callPhoneKey(call)
    void restoreBadLeadRows(matches, phone ? [phone] : [])
  }

  function checkBadLeadCall(call: BaserowRow) {
    return isBadLeadCall(call, data.leads, badLeads)
  }

  function saveIgnored(next: IgnoredState) {
    setIgnoredState(next)
    writeIgnoredState(next)
  }

  function setLocalBookingStatus(id: number, status: string) {
    setData((current) => ({
      ...current,
      bookings: current.bookings.map((row) => (row.id === id ? { ...row, Status: status } : row)),
    }))
  }

  async function ignoreBooking(row: BaserowRow) {
    const current = field(row, 'Status', 'status')
    if (current && !hasIgnoredStatus(row)) {
      writePrevStatuses({ ...readPrevStatuses(), [String(row.id)]: current })
    }
    saveIgnored(markIgnored(ignoredState, row.id))
    setIgnoredAt(IGNORED_AT_BOOKINGS_KEY, row.id)
    setIgnoreNotice('')
    if (demo || !token) return
    const rawNotes = typeof row.Notes === 'string' ? row.Notes : field(row, 'Notes', 'notes')
    const ignoredNotes = withIgnoredAtMarker(rawNotes)
    await enqueueWrite(row.id, async () => {
      try {
        await updateBookingStatusAndNotes(token, row.id, 'Ignored', ignoredNotes)
        setLocalBookingStatus(row.id, 'Ignored')
        setData((current) => ({
          ...current,
          bookings: current.bookings.map((item) => (item.id === row.id ? { ...item, Notes: ignoredNotes } : item)),
        }))
      } catch {
        setIgnoreNotice(
          'Ignored on this device. Baserow could not be updated, so other devices may still show this booking.',
        )
      }
    })
  }

  async function restoreBooking(row: BaserowRow) {
    const prevMap = readPrevStatuses()
    const previous = prevMap[String(row.id)] || 'confirmed'
    saveIgnored(markRestored(ignoredState, row.id, true))
    clearIgnoredAt(IGNORED_AT_BOOKINGS_KEY, row.id)
    setIgnoreNotice('')
    const forgetPrev = () => {
      const map = readPrevStatuses()
      delete map[String(row.id)]
      writePrevStatuses(map)
    }
    const clearRestoredFlag = () =>
      setIgnoredState((current) => {
        const next = { ...current, restored: current.restored.filter((id) => id !== row.id) }
        writeIgnoredState(next)
        return next
      })
    if (demo || !token) {
      clearRestoredFlag()
      forgetPrev()
      return
    }
    await enqueueWrite(row.id, async () => {
      const latest = bookingsRef.current.find((item) => item.id === row.id) ?? row
      if (!hasIgnoredStatus(latest)) {
        // Baserow was never set to Ignored (only ignored locally, or that write failed).
        clearRestoredFlag()
        forgetPrev()
        return
      }
      try {
        const latestNotes = typeof latest.Notes === 'string' ? latest.Notes : field(latest, 'Notes', 'notes')
        const cleanNotes = stripIgnoredAtMarker(latestNotes)
        if (cleanNotes !== latestNotes) {
          await updateBookingStatusAndNotes(token, row.id, previous, cleanNotes)
          setData((current) => ({
            ...current,
            bookings: current.bookings.map((item) => (item.id === row.id ? { ...item, Notes: cleanNotes } : item)),
          }))
        } else {
          await updateBookingStatus(token, row.id, previous)
        }
        setLocalBookingStatus(row.id, previous)
        clearRestoredFlag()
        forgetPrev()
      } catch {
        setIgnoreNotice(
          'Restored on this device. Baserow could not be updated, so other devices may still show it as ignored.',
        )
      }
    })
  }


  // ---- SignWell Ignore / Restore (separate local mirror from bookings) ----
  const documentsRef = useRef<BaserowRow[]>([])
  const signWellWriteQueue = useRef(new Map<number, Promise<void>>())
  function enqueueSignWellWrite(id: number, job: () => Promise<void>): Promise<void> {
    const prev = signWellWriteQueue.current.get(id) ?? Promise.resolve()
    const next = prev.then(job, job)
    signWellWriteQueue.current.set(id, next)
    return next
  }
  function saveIgnoredSignWell(next: IgnoredState) {
    setIgnoredSignWell(next)
    writeIgnoredSignWell(next)
  }
  function setLocalDocumentStatus(id: number, status: string) {
    setData((current) => ({
      ...current,
      documents: current.documents.map((row) => (row.id === id ? { ...row, Status: status } : row)),
    }))
  }

  async function ignoreSignWellDoc(row: BaserowRow) {
    const current = field(row, 'Status', 'status')
    if (current && !hasIgnoredStatus(row)) {
      writeSignWellPrevStatuses({ ...readSignWellPrevStatuses(), [String(row.id)]: current })
    }
    saveIgnoredSignWell(markIgnored(ignoredSignWell, row.id))
    setIgnoredAt(IGNORED_AT_SIGNWELL_KEY, row.id)
    setSignWellIgnoreNotice('')
    if (demo || !token) return
    await enqueueSignWellWrite(row.id, async () => {
      try {
        await updateSignWellStatus(token, row.id, 'Ignored')
        setLocalDocumentStatus(row.id, 'Ignored')
      } catch {
        setSignWellIgnoreNotice(
          'Ignored on this device. Baserow could not be updated, so other devices may still show this agreement.',
        )
      }
    })
  }

  async function restoreSignWellDoc(row: BaserowRow) {
    const prevMap = readSignWellPrevStatuses()
    const previous = prevMap[String(row.id)] || 'pending'
    saveIgnoredSignWell(markRestored(ignoredSignWell, row.id, true))
    clearIgnoredAt(IGNORED_AT_SIGNWELL_KEY, row.id)
    setSignWellIgnoreNotice('')
    const forgetPrev = () => {
      const map = readSignWellPrevStatuses()
      delete map[String(row.id)]
      writeSignWellPrevStatuses(map)
    }
    const clearRestoredFlag = () =>
      setIgnoredSignWell((current) => {
        const next = { ...current, restored: current.restored.filter((id) => id !== row.id) }
        writeIgnoredSignWell(next)
        return next
      })
    if (demo || !token) {
      clearRestoredFlag()
      forgetPrev()
      return
    }
    await enqueueSignWellWrite(row.id, async () => {
      const latest = documentsRef.current.find((item) => item.id === row.id) ?? row
      if (!hasIgnoredStatus(latest)) {
        clearRestoredFlag()
        forgetPrev()
        return
      }
      try {
        await updateSignWellStatus(token, row.id, previous)
        setLocalDocumentStatus(row.id, previous)
        clearRestoredFlag()
        forgetPrev()
      } catch {
        setSignWellIgnoreNotice(
          'Restored on this device. Baserow could not be updated, so other devices may still show it as ignored.',
        )
      }
    })
  }

  useEffect(() => {
    documentsRef.current = data.documents
  }, [data.documents])

  useEffect(() => {
    if (data.documents.length === 0) return
    setIgnoredSignWell((current) => {
      const next = reconcileIgnoredSignWell(current, data.documents)
      if (next !== current) writeIgnoredSignWell(next)
      return next
    })
  }, [data.documents])

  useEffect(() => {
    function onStorageSignWell() {
      setIgnoredSignWell(readIgnoredSignWell())
    }
    window.addEventListener('storage', onStorageSignWell)
    return () => window.removeEventListener('storage', onStorageSignWell)
  }, [])

  useEffect(() => {
    bookingsRef.current = data.bookings
  }, [data.bookings])


  // Contacts saved on this device, kept in sync across open CRM tabs.
  useEffect(() => {
    function reload() {
      setContacts(readContacts())
    }
    window.addEventListener('storage', reload)
    window.addEventListener(CONTACTS_EVENT, reload)
    return () => {
      window.removeEventListener('storage', reload)
      window.removeEventListener(CONTACTS_EVENT, reload)
    }
  }, [])

  const contactList = useMemo(
    () => buildContacts(data, contacts, hideTest, { texts: textItems, emails: emailItems }),
    [data, contacts, hideTest, textItems, emailItems],
  )
  const testPhones = useMemo(() => new Set(contactList.filter((c) => c.isTest).map((c) => c.phone)), [contactList])
  const textItemsRef = useRef<TextItem[]>([])
  useEffect(() => {
    textItemsRef.current = textItems
  }, [textItems])

  // Business names corrected on this device, kept in sync across open CRM tabs.
  useEffect(() => {
    function reload() {
      setBusinessOverrides(readBusinessOverrides())
    }
    window.addEventListener('storage', reload)
    window.addEventListener(BUSINESS_EVENT, reload)
    return () => {
      window.removeEventListener('storage', reload)
      window.removeEventListener(BUSINESS_EVENT, reload)
    }
  }, [])

  function applyBusinessOverrides(next: BusinessOverrides) {
    writeBusinessOverrides(next)
    setBusinessOverrides(next)
  }

  function setRowBusiness(table: BusinessTable, ids: Set<number>, business: string) {
    const column = table === 'leads' ? 'business_name' : 'Business_Name'
    setData((current) => ({
      ...current,
      [table]: current[table].map((item) => (ids.has(item.id) ? { ...item, [column]: business } : item)),
    }))
  }

  /**
   * Correct a business name from any tab: remember it on this device (row override +
   * phone-linked contact in stu25_contacts_v1), update the row locally, and PATCH the
   * real Baserow business field (Leads: business_name, others: Business_Name).
   */
  async function editBusiness(table: BusinessTable, row: BaserowRow, business: string) {
    // An empty value is allowed: it clears a wrong business name.
    const next = business.trim()
    const phoneRaw = rowPhone(row)
    const contactKey = contactBusinessKeyFor(table, row.id, phoneRaw)
    const overrides = readBusinessOverrides()
    overrides[businessRowKey(table, row.id)] = next
    overrides['contact:' + contactKey] = next
    applyBusinessOverrides(overrides)
    saveContactBusiness(contactKey, phoneRaw, next)
    setContacts(readContacts())
    setRowBusiness(table, new Set([row.id]), next)
    setContactNotice('')
    if (demo || !token) {
      setContactNotice('Business name saved on this device (Demo Mode does not write to Baserow).')
      return
    }
    try {
      await updateBusinessName(token, table, row.id, next)
    } catch {
      setContactNotice(
        'Business name saved on this device and shown everywhere here. Baserow could not be updated (it may be read-only or offline).',
      )
    }
  }

  /**
   * Correct a contact's business from the Contacts tab: save it on the contact and
   * PATCH every Baserow row (calls, bookings, callbacks, leads) with the same phone.
   */
  async function editContactBusiness(contact: DerivedContact, business: string) {
    // Unified: cascades to Texts, Bookings, Callbacks, Calls (and Leads business overrides).
    const phoneRaw = contact.phoneRaw || (contact.phone.startsWith('name:') ? '' : contact.phone)
    if (/^(name|lead|row|email):/.test(contact.phone)) {
      // No phone to match on: keep the previous per-contact behaviour.
      saveContactBusiness(contact.phone, contact.phoneRaw, business.trim())
      setContacts(readContacts())
      return
    }
    await cascadeContactEdit(contact.phone, phoneRaw, { business: business.trim() })
    // Leads rows share the business field too.
    const phoneKey = contact.phone
    const leadIds = data.leads.filter((l) => normalizePhone(rowPhone(l)) === phoneKey).map((l) => l.id)
    if (leadIds.length) {
      setRowBusiness('leads', new Set(leadIds), business.trim())
      if (!demo && token) await Promise.allSettled(leadIds.map((id) => updateBusinessName(token, 'leads', id, business.trim())))
    }
  }

  /** Retry Baserow name writes that failed earlier (offline / read-only token). */
  const flushNameQueue = useCallback(async () => {
    if (demo || !token || nameQueueRunning.current) return
    const queue = readNameQueue()
    const ids = Object.keys(queue)
    if (ids.length === 0) return
    nameQueueRunning.current = true
    try {
      let allOk = true
      for (const id of ids) {
        const name = queue[id]
        try {
          await updateRecordingName(token, Number(id), name)
          const latest = readNameQueue()
          if (latest[id] === name) delete latest[id]
          writeNameQueue(latest)
          setData((current) => ({
            ...current,
            recordings: current.recordings.map((row) => (row.id === Number(id) ? { ...row, Business_Name: name } : row)),
          }))
        } catch {
          allOk = false
        }
      }
      if (allOk) setContactNotice('')
    } finally {
      nameQueueRunning.current = false
    }
  }, [demo, token])

  useEffect(() => {
    if (lastSync) void flushNameQueue()
  }, [lastSync, flushNameQueue])

  useEffect(() => {
    const onOnline = () => void flushNameQueue()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [flushNameQueue])

  /**
   * Rename a caller from the Calls tab: save the contact locally (keyed by phone so
   * every call/booking/callback from that number shows it) and write Business_Name
   * to this call and every other call from the same number in Baserow.
   */
  async function renameCall(row: BaserowRow, name: string) {
    const phoneRaw = rowPhone(row)
    const key = normalizePhone(phoneRaw) || 'row:' + row.id
    const existing = contacts[key]
    // An empty name clears the caller name (kept cleared so the row's old name does not return).
    setContacts(
      name.trim()
        ? saveContact({
        phone: key,
        phoneRaw,
        name,
        business: existing?.business || rawContactBusiness(key),
        relationship: existing?.relationship || '',
        notes: existing?.notes || '',
        updatedAt: new Date().toISOString(),
        custom: true,
      })
        : clearContactName(key, phoneRaw),
    )
    setContactNotice('')
    const targets =
      key.startsWith('row:')
        ? [row]
        : data.recordings.filter((item) => normalizePhone(rowPhone(item)) === key)
    // Caller renames write Business_Name on calls. Keep the business the row showed
    // before the rename so it is not replaced by the caller's new name.
    if (!existing?.business) {
      const overrides = readBusinessOverrides()
      let changed = false
      for (const item of targets) {
        const rk = businessRowKey('recordings', item.id)
        const shown = displayBusiness('recordings', item, contacts, overrides)
        if (shown && !(rk in overrides)) {
          overrides[rk] = shown
          changed = true
        }
      }
      if (changed) applyBusinessOverrides(overrides)
    }
    const queue = readNameQueue()
    for (const item of targets) queue[String(item.id)] = name
    writeNameQueue(queue)
    const targetIds = new Set(targets.map((item) => item.id))
    setData((current) => ({
      ...current,
      recordings: current.recordings.map((item) =>
        targetIds.has(item.id) ? { ...item, Business_Name: name } : item,
      ),
    }))
    if (demo || !token) {
      setContactNotice('Saved on this device (Demo Mode does not write to Baserow).')
      return
    }
    await flushNameQueue()
    if (Object.keys(readNameQueue()).length > 0) {
      setContactNotice(
        'Name saved on this device and shown everywhere for this number. Baserow could not be updated yet; it will retry automatically.',
      )
    }
  }

  /**
   * Unified contact edit (Texts thread header or Contacts tab): Contacts is the source of truth.
   * 1. Save the name / business on the phone-linked contact (stu25_contacts_v1) so every tab shows it.
   * 2. Update local rows immediately: Text Messages, Bookings, Callbacks.
   * 3. Live mode: PATCH every Baserow row with the same normalized phone:
   *    Text Messages 1399328 Contact_Name / Business_Name, Bookings 1398837 Caller_Name / Business_Name,
   *    Callbacks 1398838 Caller_Name / Business_Name, Call Recordings 1398839 Business_Name (business only;
   *    recordings have no caller-name column and Business_Name there is the business that was called).
   * Demo Mode only updates local state.
   */
  async function cascadeContactEdit(
    key: string,
    phoneRaw: string,
    patch: { name?: string; business?: string },
    notes?: string,
  ) {
    const editName = patch.name !== undefined
    const editBusiness = patch.business !== undefined
    const name = (patch.name ?? '').trim()
    const business = (patch.business ?? '').trim()
    const phoneKey = /^(name|lead|row|email):/.test(key) ? '' : key

    if (editName) {
      const existing = readContacts()[key]
      if (name) {
        saveContact({
          phone: key,
          phoneRaw: phoneRaw || existing?.phoneRaw || '',
          name,
          business: existing?.business || rawContactBusiness(key),
          relationship: existing?.relationship || '',
          notes: notes !== undefined ? notes : existing?.notes || '',
          updatedAt: new Date().toISOString(),
          custom: true,
        })
      } else {
        clearContactName(key, phoneRaw)
      }
    } else if (notes !== undefined) {
      const existing = readContacts()[key]
      if (existing) saveContact({ ...existing, notes })
    }
    if (editBusiness) {
      saveContactBusiness(key, phoneRaw, business)
      const overrides = readBusinessOverrides()
      overrides['contact:' + key] = business
      if (phoneKey) {
        for (const table of ['recordings', 'bookings', 'callbacks', 'leads'] as BusinessTable[]) {
          for (const item of data[table]) {
            if (normalizePhone(rowPhone(item)) === phoneKey) overrides[businessRowKey(table, item.id)] = business
          }
        }
      }
      applyBusinessOverrides(overrides)
    }
    setContacts(readContacts())

    // Local rows: instant update everywhere.
    const currentTexts = textItemsRef.current
    const sameText = (t: TextItem) => Boolean(phoneKey) && normalizePhone(t.threadPhone) === phoneKey
    const textTargets = currentTexts.filter(sameText)
    if (phoneKey) {
      setTextItems((prev) =>
        prev.map((t) =>
          sameText(t)
            ? { ...t, ...(editName ? { contactName: name } : {}), ...(editBusiness ? { businessName: business } : {}) }
            : t,
        ),
      )
    }
    const sameRow = (row: BaserowRow) => Boolean(phoneKey) && normalizePhone(rowPhone(row)) === phoneKey
    const bookingTargets = data.bookings.filter(sameRow)
    const callbackTargets = data.callbacks.filter(sameRow)
    const recordingTargets = data.recordings.filter(sameRow)
    setData((current) => ({
      ...current,
      bookings: current.bookings.map((row) =>
        sameRow(row)
          ? { ...row, ...(editName ? { Caller_Name: name } : {}), ...(editBusiness ? { Business_Name: business } : {}) }
          : row,
      ),
      callbacks: current.callbacks.map((row) =>
        sameRow(row)
          ? { ...row, ...(editName ? { Caller_Name: name } : {}), ...(editBusiness ? { Business_Name: business } : {}) }
          : row,
      ),
      recordings: editBusiness
        ? current.recordings.map((row) => (sameRow(row) ? { ...row, Business_Name: business } : row))
        : current.recordings,
    }))

    setContactNotice('')
    if (demo || !token) {
      setContactNotice('Saved on this device (Demo Mode does not write to Baserow).')
      return
    }
    const jobs: Promise<void>[] = []
    const textIds = textTargets.filter((t) => t.id > 0).map((t) => t.id)
    if (textIds.length) {
      jobs.push(
        batchPatchRows(
          token,
          1399328,
          textIds.map((id) => ({
            id,
            ...(editName ? { Contact_Name: name } : {}),
            ...(editBusiness ? { Business_Name: business } : {}),
          })),
        ),
      )
    }
    const rowPatch = {
      ...(editName ? { Caller_Name: name } : {}),
      ...(editBusiness ? { Business_Name: business } : {}),
    }
    if (bookingTargets.length) jobs.push(batchPatchRows(token, CASCADE_TABLES.bookings, bookingTargets.map((r) => ({ id: r.id, ...rowPatch }))))
    if (callbackTargets.length) jobs.push(batchPatchRows(token, CASCADE_TABLES.callbacks, callbackTargets.map((r) => ({ id: r.id, ...rowPatch }))))
    if (editBusiness && recordingTargets.length) {
      jobs.push(batchPatchRows(token, CASCADE_TABLES.recordings, recordingTargets.map((r) => ({ id: r.id, Business_Name: business }))))
    }
    const results = await Promise.allSettled(jobs)
    if (results.some((r) => r.status === 'rejected')) {
      setContactNotice(
        'Saved on this device and shown everywhere for this number. Baserow could not be updated (it may be read-only or offline).',
      )
    } else if (jobs.length) {
      setContactNotice('Contact saved and synced to every matching row in Baserow.')
    }
  }

  function saveContactFromView(contact: DerivedContact | null, draft: ContactDraft) {
    if (!contact) {
      // New contact from + Add Contact (local saved contact).
      const phoneRaw = draft.phone.trim()
      const key = normalizePhone(phoneRaw) || 'name:' + draft.name.trim().toLowerCase()
      const existing = contacts[key]
      setContacts(
        saveContact({
          phone: key,
          phoneRaw,
          name: draft.name.trim(),
          business: draft.business.trim(),
          relationship: existing?.relationship || '',
          notes: draft.notes.trim(),
          updatedAt: new Date().toISOString(),
          custom: true,
        }),
      )
      if (draft.business.trim()) saveContactBusiness(key, phoneRaw, draft.business.trim())
      setContacts(readContacts())
      return
    }
    const phoneRaw = contact.phoneRaw || (contact.phone.startsWith('name:') ? '' : contact.phone)
    const patch: { name?: string; business?: string } = {}
    if (draft.name.trim() !== contact.name.trim()) patch.name = draft.name.trim()
    if (draft.business.trim() !== contact.business.trim()) patch.business = draft.business.trim()
    const notesChanged = draft.notes.trim() !== (contact.notes || '').trim()
    if (patch.name === undefined && patch.business === undefined && !notesChanged) return
    void cascadeContactEdit(contact.phone, phoneRaw, patch, notesChanged ? draft.notes.trim() : undefined)
  }

  function editContactFromTexts(phone: string, patch: { name?: string; business?: string }) {
    const key = normalizePhone(phone)
    if (!key) return
    void cascadeContactEdit(key, phone, patch)
  }

  function deleteContactFromView(contact: DerivedContact) {
    // Keep a tombstone when the same person is auto-surfaced from CRM rows.
    setContacts(deleteContact(contact.phone, contact.sources.length > 0))
  }

  useEffect(() => {
    const onOpenText = (e: Event) => {
      const detail = (e as CustomEvent<TextTarget>).detail
      if (!detail) return
      setTextTarget(detail)
      setTab('texts')
    }
    window.addEventListener(OPEN_TEXT_EVENT, onOpenText)
    return () => window.removeEventListener(OPEN_TEXT_EVENT, onOpenText)
  }, [])

  const connected = Boolean(token) || demo

  // Silent 30s background refresh: tracks in-flight fetches and whether a deferred tick is pending.
  const liveFetchInFlight = useRef(0)
  const silentRefreshDeferred = useRef(false)

  const loadLive = useCallback(async (activeToken: string, silent = false) => {
    liveFetchInFlight.current += 1
    try {
      const next = await fetchCrmData(activeToken)
      setData(next)
      setLastSync(new Date())
      setError('')
    } catch (err) {
      // Background refreshes stay silent: keep showing the last good data, the next tick retries.
      if (!silent) {
        const message = err instanceof Error ? err.message : 'Unable to load Baserow data.'
        setError(message)
      }
    } finally {
      liveFetchInFlight.current = Math.max(0, liveFetchInFlight.current - 1)
      if (!silent) setLoading(false)
    }
  }, [])

  // Baserow is the source of truth for lead outcomes: once leads load, drop this browser's stale
  // local manual choices for any lead whose War_Status is explicit.
  useEffect(() => {
    if (!data.leads.length) return
    setCalledLeads((prev) => {
      const next = reconcileCalledLeadsWithBaserow(prev, data.leads)
      if (next !== prev) writeCalledLeads(next)
      return next
    })
  }, [data.leads])

  useEffect(() => {
    if (demo || !token) return
    let cancelled = false
    liveFetchInFlight.current += 1
    fetchCrmData(token)
      .then((next) => {
        if (cancelled) return
        setData(next)
        setLastSync(new Date())
        setError('')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : 'Unable to load Baserow data.'
        setError(message)
      })
      .finally(() => {
        liveFetchInFlight.current = Math.max(0, liveFetchInFlight.current - 1)
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [demo, token])

  // Contacts: pull the private Baserow Contacts table on open (and merge this PC's old localStorage contacts once).
  useEffect(() => {
    if (demo || !token) return
    void syncContactsWithBaserow(token)
    const onOnline = () => void syncContactsWithBaserow(token)
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [demo, token])

  // Load the deployed campaigns.json once on open (live + demo), then keep it fresh via the 10s poll.
  useEffect(() => {
    void refreshLiveCampaignSeed()
  }, [])

  // Detect whether any campaign is currently Pending or Finalizing (including auto-derived status)
  // so background polling speeds up to 8s while live dialing / Drive uploads are underway.
  const hasLiveCampaign = useMemo(() => {
    const { campaigns } = buildCampaigns({
      recordings: data.recordings,
      bookings: data.bookings,
      hideTest,
      state: readCampaignsState(),
      seed: campaignSeed,
    })
    return campaigns.some((c) => c.status === 'Pending' || c.status === 'Active' || c.status === 'Finalizing')
  }, [data.recordings, data.bookings, hideTest, campaignSeed])

  const livePollMs = hasLiveCampaign ? LIVE_CAMPAIGN_ACTIVE_POLL_MS : LIVE_POLL_MS

  // Always-on silent background refresh (8s during active campaigns, 10s otherwise; live mode only).
  useEffect(() => {
    if (demo || !token) return
    const isEditing = () => {
      const el = document.activeElement as HTMLElement | null
      if (!el) return false
      const tag = el.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
    }
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      if (liveFetchInFlight.current > 0) return
      if (Date.now() < baserowRateLimitedUntil()) return
      if (isEditing()) {
        silentRefreshDeferred.current = true
        return
      }
      silentRefreshDeferred.current = false
      void loadLive(token, true)
      void refreshLiveCampaignSeed()
      void syncContactsWithBaserow(token)
      window.dispatchEvent(new Event(SILENT_REFRESH_EVENT))
    }
    const id = window.setInterval(tick, livePollMs)
    // Run a deferred refresh shortly after Warren finishes inline editing.
    const onFocusOut = () => {
      if (!silentRefreshDeferred.current) return
      window.setTimeout(() => {
        if (silentRefreshDeferred.current && !isEditing()) tick()
      }, 1500)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [demo, loadLive, token, livePollMs])

  // Returning to the CRM (iPhone Safari app/tab switch, bfcache restore, window focus):
  // refresh silently right away, debounced 2s so visibilitychange + focus + pageshow fire once.
  const lastWakeRefresh = useRef(0)
  useEffect(() => {
    if (demo || !token) return
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastWakeRefresh.current < 2000) return
      lastWakeRefresh.current = now
      const el = document.activeElement as HTMLElement | null
      const editing = Boolean(
        el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable),
      )
      if (editing) {
        silentRefreshDeferred.current = true
        return
      }
      if (liveFetchInFlight.current > 0) return
      if (Date.now() < baserowRateLimitedUntil()) return
      void loadLive(token, true)
      void refreshLiveCampaignSeed()
      window.dispatchEvent(new Event(SILENT_REFRESH_EVENT))
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') wake()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', wake)
    window.addEventListener('pageshow', wake)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', wake)
      window.removeEventListener('pageshow', wake)
    }
  }, [demo, loadLive, token])

  // Fast 5s poll while any text or email is still Outbox_Pending (Queued), so a Queued
  // message flips to Sent / Failed / Blocked within seconds. Back to the normal 30s refresh after.
  const outboxPending = useMemo(
    () =>
      textItems.some((t) => (t.status || '').toLowerCase() === 'outbox_pending') ||
      emailItems.some((e) => (e.status || '').toLowerCase() === 'outbox_pending'),
    [textItems, emailItems],
  )
  useEffect(() => {
    if (demo || !token) return
    // Right after Send, keep polling for up to 20s even before the Queued row shows up in App state.
    const recentlyQueued = () => Date.now() - queuedAt.current < 20000
    if (!outboxPending && !recentlyQueued()) return
    let stopped = false
    let id = 0
    const poll = async () => {
      if (stopped || document.visibilityState !== 'visible') return
      try {
        const [texts, emails] = await Promise.all([fetchTexts(token), fetchEmails(token)])
        if (stopped) return
        setTextItems((prev) => {
          const ids = new Set(texts.items.map((i) => i.messageId))
          // Keep optimistic rows that Baserow has not returned yet.
          const pendingLocal = prev.filter((i) => i.id < 0 && !ids.has(i.messageId))
          return [...texts.items, ...pendingLocal]
        })
        setEmailItems(emails.items)
        window.dispatchEvent(new Event(SILENT_REFRESH_EVENT))
        const stillPending =
          texts.items.some((t) => (t.status || '').toLowerCase() === 'outbox_pending') ||
          emails.items.some((e) => (e.status || '').toLowerCase() === 'outbox_pending')
        if (!stillPending && !recentlyQueued()) {
          stopped = true
          window.clearInterval(id)
        }
      } catch {
        // Silent: the next tick retries.
      }
    }
    id = window.setInterval(() => void poll(), 5000)
    void poll()
    return () => {
      stopped = true
      window.clearInterval(id)
    }
  }, [demo, token, outboxPending, outboxBump])

  useEffect(() => {
    function onHashChange() {
      const hashed = consumeHashToken()
      if (!hashed) return
      setDemo(false)
      setLoading(true)
      setToken(hashed)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // Keep the local ignored mirror in sync with what Baserow says.
  useEffect(() => {
    if (data.bookings.length === 0) return
    setIgnoredState((current) => {
      const next = reconcileIgnored(current, data.bookings)
      if (next !== current) writeIgnoredState(next)
      return next
    })
  }, [data.bookings])

  // Self-heal: if a booking this device ignored no longer says Status "Ignored" in Baserow
  // (a server sync reset it), write "Ignored" back so it stays hidden on every device.
  const reapplyRunning = useRef(false)
  const reapplyFailed = useRef(new Set<number>())
  useEffect(() => {
    if (demo || !token || data.bookings.length === 0 || reapplyRunning.current) return
    const ids = ignoredIdsToReapply(ignoredState, data.bookings).filter((id) => !reapplyFailed.current.has(id))
    if (ids.length === 0) return
    reapplyRunning.current = true
    void (async () => {
      try {
        for (const id of ids) {
          await enqueueWrite(id, async () => {
            // Re-check: Warren may have restored it while this waited in the queue.
            const latest = readIgnoredState()
            const row = bookingsRef.current.find((item) => item.id === id)
            if (!row || !latest.ignored.includes(id) || latest.restored.includes(id) || hasIgnoredStatus(row)) return
            try {
              await updateBookingStatus(token, id, 'Ignored')
              setLocalBookingStatus(id, 'Ignored')
            } catch {
              reapplyFailed.current.add(id)
            }
          })
        }
      } finally {
        reapplyRunning.current = false
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.bookings, ignoredState, demo, token])

  // Same self-heal for ignored SignWell agreements.
  const reapplySignWellRunning = useRef(false)
  const reapplySignWellFailed = useRef(new Set<number>())
  useEffect(() => {
    if (demo || !token || data.documents.length === 0 || reapplySignWellRunning.current) return
    const ids = ignoredIdsToReapply(ignoredSignWell, data.documents).filter(
      (id) => !reapplySignWellFailed.current.has(id),
    )
    if (ids.length === 0) return
    reapplySignWellRunning.current = true
    void (async () => {
      try {
        for (const id of ids) {
          await enqueueSignWellWrite(id, async () => {
            const latest = readIgnoredSignWell()
            const row = documentsRef.current.find((item) => item.id === id)
            if (!row || !latest.ignored.includes(id) || latest.restored.includes(id) || hasIgnoredStatus(row)) return
            try {
              await updateSignWellStatus(token, id, 'Ignored')
              setLocalDocumentStatus(id, 'Ignored')
            } catch {
              reapplySignWellFailed.current.add(id)
            }
          })
        }
      } finally {
        reapplySignWellRunning.current = false
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.documents, ignoredSignWell, demo, token])

  // Keep other open tabs/windows of the CRM in step with local ignore changes.
  useEffect(() => {
    function onStorage() {
      setIgnoredState(readIgnoredState())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Bookings still in the active batch (ignored ones are out everywhere except "Show ignored").
  const activeData = useMemo<CrmData>(
    () => ({ ...data, bookings: activeBookings(data.bookings, ignoredState) }),
    [data, ignoredState],
  )

  // Keep heard calls in step across open CRM tabs/windows.
  useEffect(() => {
    function sync(event?: Event) {
      if (event instanceof StorageEvent && event.key && event.key !== HEARD_CALLS_KEY) return
      setHeardCalls(readHeardCalls())
    }
    window.addEventListener('storage', sync)
    window.addEventListener(HEARD_CALLS_EVENT, sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(HEARD_CALLS_EVENT, sync)
    }
  }, [])

  function changeHeardCalls(ids: number[]) {
    writeHeardCalls(ids)
    setHeardCalls(ids)
  }

  leadsRef.current = data.leads

  // Keep Bad Leads in step across open CRM tabs/windows.
  useEffect(() => {
    function sync(e?: Event) {
      if (e instanceof StorageEvent && e.key && e.key !== BAD_LEADS_KEY) return
      setBadLeads(readBadLeads())
    }
    window.addEventListener('storage', sync)
    window.addEventListener(BAD_LEADS_EVENT, sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(BAD_LEADS_EVENT, sync)
    }
  }, [])

  // Drop local "restored" markers once Baserow agrees the lead is no longer a Bad Lead.
  useEffect(() => {
    if (data.leads.length === 0) return
    setBadLeads((current) => {
      const next = reconcileBadLeads(current, data.leads)
      if (next !== current) writeBadLeads(next)
      return next
    })
  }, [data.leads])

  // Self-heal: if a lead this device marked Bad Lead lost its "Bad Lead" War_Status in Baserow,
  // write it back so the bots keep skipping it.
  const reapplyBadRunning = useRef(false)
  const reapplyBadFailed = useRef(new Set<number>())
  useEffect(() => {
    if (demo || !token || data.leads.length === 0 || reapplyBadRunning.current) return
    const ids = badLeadIdsToReapply(badLeads, data.leads).filter((id) => !reapplyBadFailed.current.has(id))
    if (ids.length === 0) return
    reapplyBadRunning.current = true
    void (async () => {
      try {
        for (const id of ids) {
          await enqueueWrite(id, async () => {
            const latest = readBadLeads()
            const row = leadsRef.current.find((item) => item.id === id)
            if (!row || latest.restored.includes(id) || hasBadLeadStatus(row)) return
            if (!badLeadIdsToReapply(latest, [row]).includes(id)) return
            try {
              await updateLeadWarStatus(token, id, BAD_LEAD_VALUE)
              setLocalLeadWarStatus(new Set([id]), BAD_LEAD_VALUE)
            } catch {
              reapplyBadFailed.current.add(id)
            }
          })
        }
      } finally {
        reapplyBadRunning.current = false
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.leads, badLeads, demo, token])

  const heardCallSet = useMemo(() => new Set(heardCalls), [heardCalls])
  const unheardRecordings = useMemo(
    () => data.recordings.filter((row) => !heardCallSet.has(row.id)),
    [data.recordings, heardCallSet],
  )

  useEffect(() => {
    if (!token || demo) return
    let cancelled = false
    fetchEmails(token)
      .then((res) => {
        if (!cancelled) setEmailItems(res.items)
      })
      .catch(() => {
        // Email badge is optional; the Email tab shows its own error.
      })
    return () => {
      cancelled = true
    }
  }, [token, demo, lastSync])

  useEffect(() => {
    const bump = () => setEmailVersion((v) => v + 1)
    window.addEventListener(EMAIL_STATE_EVENT, bump)
    window.addEventListener(CONTACTS_EVENT_FOR_EMAIL, bump)
    return () => {
      window.removeEventListener(EMAIL_STATE_EVENT, bump)
      window.removeEventListener(CONTACTS_EVENT_FOR_EMAIL, bump)
    }
  }, [])

  useEffect(() => {
    if (!token || demo) return
    let cancelled = false
    fetchTexts(token)
      .then((res) => {
        if (!cancelled) setTextItems(res.items)
      })
      .catch(() => {
        // Texts badge is optional; the Texts tab shows its own error.
      })
    return () => {
      cancelled = true
    }
  }, [token, demo, lastSync])

  useEffect(() => {
    const bump = () => setTextVersion((v) => v + 1)
    window.addEventListener(TEXT_STATE_EVENT, bump)
    window.addEventListener('storage', bump)
    return () => {
      window.removeEventListener(TEXT_STATE_EVENT, bump)
      window.removeEventListener('storage', bump)
    }
  }, [])

  async function setAutoReplyPaused(row: TextItem, paused: boolean): Promise<void> {
    const prevRaw = row.rawNotes ?? row.notes ?? ''
    const nextRaw = upsertAutoReplyPausedNote(prevRaw, paused)
    const nextClean = stripMediaMarkers(nextRaw)
    setTextItems((prev) =>
      prev.map((item) => (item.id === row.id ? { ...item, notes: nextClean, rawNotes: nextRaw } : item)),
    )
    if (!demo && token) {
      try {
        await patchTextNotes(token, TEXTS_TABLE_ID, row.id, nextRaw)
      } catch (err) {
        setTextItems((prev) =>
          prev.map((item) => (item.id === row.id ? { ...item, notes: row.notes, rawNotes: prevRaw } : item)),
        )
        throw err
      }
    }
  }

  const manualLocalId = useRef(-1000000)

  /**
   * WAR-119: manual reply typed in Calls -> Auto Replies. Queues an outbound row in Baserow Text Messages
   * (Status Outbox_Pending, Source crm_outbox) for the Google Voice (323) 559-3526 outbox sender.
   * Never writes auto_reply_paused, so auto-replies stay on unless the user clicks Stop Auto-Replies.
   */
  async function sendManualAutoReply(thread: AutoReplyThread, body: string): Promise<boolean> {
    const text = body.trim()
    if (!text) return false
    const messageId = newCrmMessageId()
    const optimistic: TextItem = {
      id: manualLocalId.current--,
      messageId,
      threadPhone: normalizePhone(thread.phone),
      contactName: thread.contactName || '',
      businessName: thread.businessName || '',
      direction: 'outbound',
      body: text,
      sentAt: new Date().toISOString(),
      status: demo ? 'sent' : 'outbox_pending',
      source: 'crm_outbox',
      notes: MANUAL_CRM_REPLY_NOTE,
      rawNotes: MANUAL_CRM_REPLY_NOTE,
      media: [],
    }
    setTextItems((prev) => [...prev, optimistic])
    if (demo) return true
    if (!token) {
      setTextItems((prev) => prev.map((m) => (m.messageId === messageId ? { ...m, status: 'failed' } : m)))
      throw new Error('Connect Baserow to send texts from the CRM.')
    }
    try {
      const created = await createOutboundText(
        token,
        TEXTS_TABLE_ID,
        {
          threadPhone: optimistic.threadPhone,
          contactName: optimistic.contactName,
          businessName: optimistic.businessName,
          body: text,
        },
        messageId,
      )
      setTextItems((prev) => prev.map((m) => (m.messageId === messageId ? { ...created, messageId } : m)))
      queuedAt.current = Date.now()
      setOutboxBump((v) => v + 1)
      return true
    } catch (e) {
      setTextItems((prev) => prev.map((m) => (m.messageId === messageId ? { ...m, status: 'failed' } : m)))
      throw e instanceof Error ? e : new Error('Could not queue this text.')
    }
  }

  const textsUnread = useMemo(() => {
    void textVersion
    return countUnreadTexts(textItems, readTextState())
  }, [textItems, textVersion])

  const emailUnread = useMemo(() => {
    void emailVersion
    const state = readEmailState()
    return emailItems.filter((item) => !isReadEmail(item, state)).length
  }, [emailItems, emailVersion])

  const customerItems = useMemo(() => parseCustomers(data.customers ?? []), [data.customers])
  const invoiceItems = useMemo(() => parseInvoices(data.invoices ?? []), [data.invoices])

  const activeCustomersCount = useMemo(
    () => customerItems.filter((c) => c.status === 'Active').length,
    [customerItems],
  )

  const invoicesAttention = useMemo(() => {
    const sentOrOverdue = invoiceItems.filter((inv) => {
      const st = effectiveInvoiceStatus(inv)
      return st === 'Sent' || st === 'Overdue'
    }).length
    const dueSoonCustomers = customerItems.filter(
      (c) => c.status === 'Active' && isDueWithinDays(c.nextDueDate, 7),
    ).length
    return sentOrOverdue + dueSoonCustomers
  }, [invoiceItems, customerItems])

  // Manual calendar event from the Calendar tab (double-click a day or "+ Add Event").
  async function createManualBooking(draft: ManualBookingDraft): Promise<BaserowRow> {
    if (demo || !token) {
      const id = -Date.now()
      const row = manualBookingDemoRow(draft, id)
      setData((current) => ({ ...current, bookings: [...current.bookings, row] }))
      return row
    }
    const created = await createBookingRow(token, draft)
    setData((current) =>
      current.bookings.some((r) => r.id === created.id) ? current : { ...current, bookings: [...current.bookings, created] },
    )
    void loadLive(token, true)
    return created
  }

  function upsertCustomerLocal(row: BaserowRow) {
    setData((current) => {
      const exists = current.customers.some((r) => r.id === row.id)
      const customers = exists
        ? current.customers.map((r) => (r.id === row.id ? row : r))
        : [row, ...current.customers]
      return { ...current, customers }
    })
  }

  function upsertInvoiceLocal(row: BaserowRow) {
    setData((current) => {
      const exists = current.invoices.some((r) => r.id === row.id)
      const invoices = exists
        ? current.invoices.map((r) => (r.id === row.id ? row : r))
        : [row, ...current.invoices]
      return { ...current, invoices }
    })
  }

  function openInvoiceForCustomer(customer: CustomerItem) {
    setInvoicePrefillCustomer(customer)
    setTab('invoices')
  }

  // Counts always exclude Test rows and ignored bookings, regardless of the Hide Test Rows toggle.
  const realCounts = useMemo<Partial<Record<TabId, number>>>(
    () => ({
      calendar: activeData.bookings.length - countTestRows(activeData.bookings),
      bookings: activeData.bookings.length - countTestRows(activeData.bookings),
      callbacks: data.callbacks.length - countTestRows(data.callbacks),
      // Calls badge = unheard inbound calls only, so it drops each time a call is marked Heard.
      recordings:
        unheardRecordings.filter(isInboundCall).length -
        countTestRows(unheardRecordings.filter(isInboundCall)),
      // SignWell badge = documents that are not ignored (Baserow Status "Ignored" or ignored on this device).
      signwell:
        data.documents.filter((row) => !isIgnoredSignWell(row, ignoredSignWell)).length -
        countTestRows(data.documents.filter((row) => !isIgnoredSignWell(row, ignoredSignWell))),
      leads: data.leads.filter((row) => !isBadLead(row, badLeads)).length,
      contacts: contactList.length,
      customers: activeCustomersCount,
    }),
    [data, activeData, contactList.length, unheardRecordings, ignoredSignWell, badLeads, activeCustomersCount],
  )

  // SignWell agreements still waiting on a signature; respects the Hide Test Rows toggle.
  const signwellPending = useMemo(() => {
    const docs = (hideTest ? data.documents.filter((row) => !isTestRow(row)) : data.documents).filter(
      (row) => !isIgnoredSignWell(row, ignoredSignWell),
    )
    return countPendingSignature(docs)
  }, [data.documents, hideTest, ignoredSignWell])

  const visible = useMemo(() => {
    if (!hideTest) return data
    return {
      ...data,
      bookings: data.bookings.filter((row) => !isTestRow(row)),
      callbacks: data.callbacks.filter((row) => !isTestRow(row)),
      recordings: data.recordings.filter((row) => !isTestRow(row)),
      documents: data.documents.filter((row) => !isTestRow(row)),
    }
  }, [data, hideTest])

  function connect(nextToken: string) {
    saveToken(nextToken)
    setDemo(false)
    setLoading(true)
    setToken(nextToken)
  }

  function startDemo() {
    setDemo(true)
    setData(buildDemoData())
    setTextItems(buildDemoTexts())
    setLastSync(new Date())
    setError('')
  }

  function disconnect() {
    clearToken()
    setToken('')
    setDemo(false)
    setData(EMPTY_DATA)
    setError('')
    setLastSync(null)
    setTab('overview')
  }

  const linkNotifications = useMemo(
    () =>
      buildLinkNotifications({
        recordings: data.recordings,
        leads: data.leads,
        texts: textItems,
        research: notifResearch,
        includeTest: !hideTest,
      }),
    [data.recordings, data.leads, textItems, notifResearch, hideTest],
  )

  const refreshNotifications = useCallback(async () => {
    if (demo) {
      setNotifCheckedAt(new Date())
      return
    }
    if (!token) return
    setNotifRefreshing(true)
    try {
      const [recs, texts] = await Promise.all([fetchTable(token, CASCADE_TABLES.recordings), fetchTexts(token)])
      setData((prev) => ({ ...prev, recordings: recs }))
      setTextItems((prev) => {
        const ids = new Set(texts.items.map((i) => i.messageId))
        const pendingLocal = prev.filter((i) => !ids.has(i.messageId) && (i.status || '').toLowerCase() === 'outbox_pending')
        return [...texts.items, ...pendingLocal]
      })
      setNotifCheckedAt(new Date())
    } catch {
      // Keep the last good list; the next 30s tick retries.
    } finally {
      setNotifRefreshing(false)
    }
  }, [demo, token])

  // Real-time bell: poll Call Recordings + Text Messages every 30 seconds while visible.
  useEffect(() => {
    if (demo || !token) return
    setNotifCheckedAt(new Date())
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshNotifications()
    }, NOTIFICATION_POLL_MS)
    return () => window.clearInterval(id)
  }, [demo, token, refreshNotifications])

  const markNotificationHandled = (id: string) => {
    const next = { ...readHandledNotifications(), [id]: Date.now() }
    writeHandledNotifications(next)
    setHandledNotifications(next)
  }
  const undoNotificationHandled = (id: string) => {
    const next = { ...readHandledNotifications() }
    delete next[id]
    writeHandledNotifications(next)
    setHandledNotifications(next)
  }
  const markAllNotificationsHandled = () => {
    const next = { ...readHandledNotifications() }
    for (const n of linkNotifications) if (!next[n.id]) next[n.id] = Date.now()
    writeHandledNotifications(next)
    setHandledNotifications(next)
  }

  if (!connected) {
    return (
      <ConnectScreen
        error={error}
        onConnect={connect}
        onDemo={startDemo}
      />
    )
  }


  return (
    <div className="min-h-svh bg-zinc-950 text-zinc-100">
      <Header
        demo={demo}
        lastSyncLabel={lastSync ? formatPacificStamp(lastSync) : 'not yet synced'}
        loading={loading}
        hideTest={hideTest}
        silentRefresh={!demo}
        onRefresh={() => {
          if (token && !demo) {
            setLoading(true)
            void loadLive(token)
          }
        }}
        onToggleHideTest={() => {
          setHideTest((value) => {
            writeFlag(HIDE_TEST_KEY, !value)
            return !value
          })
        }}
        onDisconnect={disconnect}
        bell={{
          notifications: linkNotifications,
          handled: handledNotifications,
          loading: notifRefreshing,
          error: '',
          demo,
          lastChecked: notifCheckedAt,
          onRefresh: () => void refreshNotifications(),
          onMarkHandled: markNotificationHandled,
          onUndoHandled: undoNotificationHandled,
          onMarkAllHandled: markAllNotificationsHandled,
        }}
      />
      <TabBar active={tab} onChange={setTab} counts={realCounts} signwellPending={signwellPending} emailUnread={emailUnread} textsUnread={textsUnread} invoicesAttention={invoicesAttention} />

      <main className="safe-bottom mx-auto w-full max-w-6xl px-4 py-4">
        {demo ? (
          <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            Demo Mode is on. Every row below is fictional sample data for layout preview.
          </div>
        ) : null}
        {contactNotice ? (
          <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            {contactNotice}
          </div>
        ) : null}
        {badLeadNotice ? (
          <div className="mb-4 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            {badLeadNotice}
          </div>
        ) : null}
        {ignoreNotice ? (
          <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            {ignoreNotice}
          </div>
        ) : null}
        {error ? (
          <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            {error}
          </div>
        ) : null}
        {loading && data.leads.length === 0 ? (
          <p className="py-16 text-center text-sm text-zinc-400">Syncing Baserow tables…</p>
        ) : null}

        {tab === 'overview' ? (
          <Overview
            data={{
              ...activeData,
              recordings: activeData.recordings.filter((row) => !heardCallSet.has(row.id)),
              // Overview KPIs skip ignored SignWell docs (and ignored bookings via activeData);
              // docs restored via Show ignored > Restore count again.
              documents: activeData.documents.filter((row) => !isIgnoredSignWell(row, ignoredSignWell)),
            }}
            hideTest={hideTest}
            onOpenCalendar={() => setTab('calendar')}
            calledLeads={calledLeads}
            badLeads={badLeads}
            onOpenLeads={(bucket) => {
              setLeadsInitialFilter(bucket)
              setTab('leads')
            }}
            campaignSeed={campaignSeed}
            onOpenCampaigns={() => setTab('campaigns')}
          />
        ) : null}
        {tab === 'calendar' ? <CalendarView bookings={activeData.bookings} hideTest={hideTest} contacts={contacts} onCreateBooking={createManualBooking} /> : null}
        {tab === 'bookings' ? <BookingsView
            bookings={data.bookings}
            hideTest={hideTest}
            ignoredState={ignoredState}
            onIgnore={(row) => void ignoreBooking(row)}
            onRestore={(row) => void restoreBooking(row)}
            contacts={contacts}
            businessOverrides={businessOverrides}
            onEditBusiness={(table, row, business) => void editBusiness(table, row, business)}
          /> : null}
        {tab === 'callbacks' ? <CallbacksView
            callbacks={data.callbacks}
            hideTest={hideTest}
            contacts={contacts}
            businessOverrides={businessOverrides}
            onEditBusiness={(table, row, business) => void editBusiness(table, row, business)}
          /> : null}
        {tab === 'recordings' ? (
          <RecordingsView
            recordings={data.recordings}
            hideTest={hideTest}
            contacts={contacts}
            onRename={(row, name) => void renameCall(row, name)}
            heardIds={heardCalls}
            onHeardChange={changeHeardCalls}
            isBadLeadCall={checkBadLeadCall}
            onMarkBadLeadCall={markBadLeadFromCall}
            onRestoreBadLeadCall={restoreBadLeadFromCall}
            businessOverrides={businessOverrides}
            onEditBusiness={(table, row, business) => void editBusiness(table, row, business)}
            textMessages={textItems}
            onSetAutoReplyPaused={setAutoReplyPaused}
            onSendManualReply={sendManualAutoReply}
            onRefresh={() => {
              if (token && !demo) {
                setLoading(true)
                void loadLive(token)
              }
            }}
            demo={demo}
          />
        ) : null}
        {tab === 'signwell' ? (
          <SignWellView
            documents={data.documents}
            hideTest={hideTest}
            ignoredState={ignoredSignWell}
            onIgnore={(row) => void ignoreSignWellDoc(row)}
            onRestore={(row) => void restoreSignWellDoc(row)}
            notice={signWellIgnoreNotice}
          />
        ) : null}
        {tab === 'leads' ? (
          <LeadsView
            key={leadsInitialFilter ?? 'default'}
            initialCallFilter={leadsInitialFilter ?? undefined}
            leads={visible.leads}
            contacts={contacts}
            businessOverrides={businessOverrides}
            onEditBusiness={(table, row, business) => void editBusiness(table, row, business)}
            badLeads={badLeads}
            onMarkBadLead={(row) => void markBadLeadRows([row])}
            onRestoreBadLead={(row) => void restoreBadLeadRows([row])}
            recordings={data.recordings}
            bookings={data.bookings}
            callbacks={data.callbacks}
            calledLeads={calledLeads}
            onSetLeadOutcome={(row, outcome) => void setLeadOutcome(row, outcome)}
          />
        ) : null}
        {tab === 'bills' ? <BillsView recordings={data.recordings} /> : null}
        {tab === 'email' ? <EmailView token={token} data={data} demo={demo} /> : null}
        {tab === 'texts' ? (
          <TextsView
            lastUpdated={lastSync}
            token={token}
            demo={demo}
            openTarget={textTarget}
            onTargetHandled={() => setTextTarget(null)}
            items={textItems}
            onItemsChange={setTextItems}
            contacts={contacts}
            testPhones={testPhones}
            onEditContact={editContactFromTexts}
            onQueued={() => {
              queuedAt.current = Date.now()
              setOutboxBump((v) => v + 1)
            }}
          />
        ) : null}
        {tab === 'customers' ? (
          <CustomersView
            token={token}
            demo={demo}
            customers={customerItems}
            contacts={contactList}
            onUpsertLocal={upsertCustomerLocal}
            onSendInvoice={openInvoiceForCustomer}
          />
        ) : null}
        {tab === 'invoices' ? (
          <InvoicesView
            token={token}
            demo={demo}
            customers={customerItems}
            invoices={invoiceItems}
            prefillCustomer={invoicePrefillCustomer}
            onPrefillHandled={() => setInvoicePrefillCustomer(null)}
            onUpsertInvoiceLocal={upsertInvoiceLocal}
            onUpsertCustomerLocal={upsertCustomerLocal}
            onQueuedEmail={() => {
              queuedAt.current = Date.now()
              setOutboxBump((v) => v + 1)
            }}
          />
        ) : null}
        {tab === 'payments' ? <PaymentsView token={token} demo={demo} /> : null}
        {tab === 'contacts' ? (
          <ContactsView
            contacts={contactList}
            hideTest={hideTest}
            onSave={saveContactFromView}
            onDelete={deleteContactFromView}
            savedContacts={contacts}
            businessOverrides={businessOverrides}
            onEditBusiness={(contact, business) => void editContactBusiness(contact, business)}
          />
        ) : null}
        {tab === 'campaigns' ? (
          <CampaignsView
            seed={campaignSeed}
            lastUpdated={lastSync}
            live={!demo}
            pollSec={Math.round(livePollMs / 1000)}
            recordings={data.recordings}
            bookings={activeData.bookings}
            hideTest={hideTest}
            onRestoreBadLeadCall={restoreBadLeadFromCall}
            leads={data.leads}
            calledLeads={calledLeads}
            onRecallCalls={(calls, agent) => resubmitCallsForRecall(calls, agent)}
            businessOverrides={businessOverrides}
            onEditBusiness={(table, row, business) => void editBusiness(table, row, business)}
            demo={demo}
            onRefresh={() => {
              if (token && !demo) void loadLive(token, true)
            }}
          />
        ) : null}
      </main>
    </div>
  )
}
