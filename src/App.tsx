import { useCallback, useEffect, useMemo, useState } from 'react'
import { ConnectScreen } from './components/ConnectScreen'
import { Header } from './components/Header'
import { TabBar } from './components/TabBar'
import { buildDemoData } from './data/demo'
import { fetchCrmData } from './lib/baserow'
import { formatPacificStamp } from './lib/dates'
import { countTestRows, isTestRow } from './lib/fields'
import {
  clearToken,
  consumeHashToken,
  readAutoRefresh,
  readHideTest,
  readToken,
  saveToken,
  writeFlag,
} from './lib/storage'
import { AUTO_REFRESH_KEY, EMPTY_DATA, HIDE_TEST_KEY, type CrmData, type TabId } from './types'
import { BookingsView } from './views/BookingsView'
import { CalendarView } from './views/CalendarView'
import { CallbacksView } from './views/CallbacksView'
import { LeadsView } from './views/LeadsView'
import { Overview } from './views/Overview'
import { RecordingsView } from './views/RecordingsView'
import { SignWellView } from './views/SignWellView'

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
  const [tab, setTab] = useState<TabId>('overview')
  const [hideTest, setHideTest] = useState(readHideTest)
  const [autoRefresh, setAutoRefresh] = useState(readAutoRefresh)

  const connected = Boolean(token) || demo

  const loadLive = useCallback(async (activeToken: string) => {
    try {
      const next = await fetchCrmData(activeToken)
      setData(next)
      setLastSync(new Date())
      setError('')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load Baserow data.'
      setError(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (demo || !token) return
    let cancelled = false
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
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [demo, token])

  useEffect(() => {
    if (!autoRefresh || demo || !token) return
    const id = window.setInterval(() => {
      void loadLive(token)
    }, 3 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [autoRefresh, demo, loadLive, token])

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

  // Counts always exclude Test rows, regardless of the Hide Test Rows toggle.
  const realCounts = useMemo<Partial<Record<TabId, number>>>(
    () => ({
      calendar: data.bookings.length - countTestRows(data.bookings),
      bookings: data.bookings.length - countTestRows(data.bookings),
      callbacks: data.callbacks.length - countTestRows(data.callbacks),
      recordings: data.recordings.length - countTestRows(data.recordings),
      signwell: data.documents.length - countTestRows(data.documents),
      leads: data.leads.length,
    }),
    [data],
  )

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
        autoRefresh={autoRefresh}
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
        onToggleAutoRefresh={() => {
          setAutoRefresh((value) => {
            writeFlag(AUTO_REFRESH_KEY, !value)
            return !value
          })
        }}
        onDisconnect={disconnect}
      />
      <TabBar active={tab} onChange={setTab} counts={realCounts} />

      <main className="safe-bottom mx-auto w-full max-w-6xl px-4 py-4">
        {demo ? (
          <div className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            Demo Mode is on. Every row below is fictional sample data for layout preview.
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
          <Overview data={data} hideTest={hideTest} onOpenCalendar={() => setTab('calendar')} />
        ) : null}
        {tab === 'calendar' ? <CalendarView bookings={data.bookings} hideTest={hideTest} /> : null}
        {tab === 'bookings' ? <BookingsView bookings={data.bookings} hideTest={hideTest} /> : null}
        {tab === 'callbacks' ? <CallbacksView callbacks={data.callbacks} hideTest={hideTest} /> : null}
        {tab === 'recordings' ? <RecordingsView recordings={data.recordings} hideTest={hideTest} /> : null}
        {tab === 'signwell' ? <SignWellView documents={data.documents} hideTest={hideTest} /> : null}
        {tab === 'leads' ? <LeadsView leads={visible.leads} /> : null}
      </main>
    </div>
  )
}
