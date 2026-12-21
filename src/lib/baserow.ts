import { TABLES, type BaserowRow, type CrmData } from '../types'

type BaserowPage = {
  count?: number
  next?: string | null
  results?: BaserowRow[]
}

function resolveNext(next: string | null | undefined): string | null {
  if (!next) return null
  if (next.startsWith('http://') || next.startsWith('https://')) return next
  return new URL(next, 'https://api.baserow.io').toString()
}

export async function fetchTable(token: string, tableId: number): Promise<BaserowRow[]> {
  const rows: BaserowRow[] = []
  let url: string | null =
    `https://api.baserow.io/api/database/rows/table/${tableId}/?user_field_names=true&size=200`
  let pages = 0

  while (url) {
    pages += 1
    if (pages > 80) {
      throw new Error('Baserow pagination exceeded the safety limit.')
    }

    const response = await fetch(url, {
      headers: {
        Authorization: `Token ${token}`,
      },
    })

    if (response.status === 401 || response.status === 403) {
      throw new Error('Baserow rejected this token. Disconnect and paste a valid database token.')
    }
    if (!response.ok) {
      throw new Error(`Baserow request failed (${response.status}) for table ${tableId}.`)
    }

    const page = (await response.json()) as BaserowPage
    if (Array.isArray(page.results)) {
      rows.push(...page.results)
    }
    url = resolveNext(page.next)
  }

  return rows
}

export async function fetchCrmData(token: string): Promise<CrmData> {
  const [leads, bookings, callbacks, recordings, documents] = await Promise.all([
    fetchTable(token, TABLES.leads),
    fetchTable(token, TABLES.bookings),
    fetchTable(token, TABLES.callbacks),
    fetchTable(token, TABLES.recordings),
    fetchTable(token, TABLES.documents),
  ])

  return { leads, bookings, callbacks, recordings, documents }
}
