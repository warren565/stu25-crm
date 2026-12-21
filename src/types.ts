export type BaserowRow = Record<string, unknown> & { id: number }

export type TabId =
  | 'overview'
  | 'calendar'
  | 'bookings'
  | 'callbacks'
  | 'recordings'
  | 'signwell'
  | 'leads'
  | 'bills'
  | 'contacts'
  | 'campaigns'
  | 'email'
  | 'texts'
  | 'payments'
  | 'customers'
  | 'invoices'

export type CalendarRange = 'today' | 'tomorrow' | 'week' | 'upcoming' | 'all'

export type CrmData = {
  leads: BaserowRow[]
  bookings: BaserowRow[]
  callbacks: BaserowRow[]
  recordings: BaserowRow[]
  documents: BaserowRow[]
  customers: BaserowRow[]
  invoices: BaserowRow[]
}

export const EMPTY_DATA: CrmData = {
  leads: [],
  bookings: [],
  callbacks: [],
  recordings: [],
  documents: [],
  customers: [],
  invoices: [],
}

export const TABLES = {
  leads: 1398836,
  bookings: 1398837,
  callbacks: 1398838,
  recordings: 1398839,
  documents: 1398840,
  emails: 1399311,
  customers: 1399624,
  invoices: 1399625,
} as const

export const STU25_WORKSPACE_ID = 267280

export const BASEROW_APP_URL =
  'https://baserow.io/database/902376/table/1398836/2830662'

export const TOKEN_KEY = 'stu25_baserow_token'
export const HIDE_TEST_KEY = 'stu25_hide_test'
export const AUTO_REFRESH_KEY = 'stu25_auto_refresh'
export const PACIFIC_TZ = 'America/Los_Angeles'
