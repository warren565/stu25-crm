import { useEffect, useState } from 'react'

/**
 * Website-issue research (1,150 verified Las Vegas businesses with confirmed website problems,
 * audited Dec 23, 2026) plus Google / Yelp review cross-reference data.
 * Static file: public/websiteResearch.json (public business directory fields only).
 */
export type ResearchLead = {
  /** Business name */
  n: string
  /** 10-digit phone */
  p: string
  c?: string
  w?: string
  d?: string
  /** City, only when not Las Vegas */
  ct?: string
  /** 1 when this is one of the 1,150 website-issue research leads */
  r?: 1
  /** Verified website issues */
  i?: string
  /** Issue severity: Critical / High / Medium */
  s?: string
  /** Call talking point */
  t?: string
  /** Audit evidence (broken URL / HTTP error) */
  e?: string
  /** Social activity tier: High / Medium / Low */
  at?: string
  as?: number
  /** 1 when a Yelp profile is linked from the business website */
  yl?: 1
  ig?: string
  fb?: string
  /** Google rating */
  gr?: number
  /** Google review count */
  gc?: number
  /** Direct Yelp business page, when known */
  yu?: string
}

type ResearchFile = { generated_at?: string; research_count?: number; leads: ResearchLead[] }

export type ResearchIndex = {
  list: ResearchLead[]
  byPhone: Map<string, ResearchLead>
  byName: Map<string, ResearchLead[]>
  researchCount: number
  generatedAt: string
}

export function digitsOnly(value: string): string {
  return (value || '').replace(/\D/g, '')
}

export function phone10(value: string): string {
  let d = digitsOnly(value)
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return d.length >= 10 ? d.slice(-10) : d
}

export function normName(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function buildResearchIndex(file: ResearchFile): ResearchIndex {
  const list = Array.isArray(file.leads) ? file.leads : []
  const byPhone = new Map<string, ResearchLead>()
  const byName = new Map<string, ResearchLead[]>()
  for (const item of list) {
    const p = phone10(item.p)
    if (p.length === 10 && !byPhone.has(p)) byPhone.set(p, item)
    const key = normName(item.n)
    if (key) {
      const arr = byName.get(key)
      if (arr) arr.push(item)
      else byName.set(key, [item])
    }
  }
  return {
    list,
    byPhone,
    byName,
    researchCount: file.research_count ?? list.filter((l) => l.r).length,
    generatedAt: file.generated_at ?? '',
  }
}

let cache: Promise<ResearchIndex> | null = null

export function loadWebsiteResearch(): Promise<ResearchIndex> {
  if (!cache) {
    cache = fetch(import.meta.env.BASE_URL + 'websiteResearch.json', { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error('websiteResearch.json ' + res.status)
        return res.json() as Promise<ResearchFile>
      })
      .then(buildResearchIndex)
      .catch((err) => {
        cache = null
        throw err
      })
  }
  return cache
}

export function useWebsiteResearch(): { index: ResearchIndex | null; error: string } {
  const [index, setIndex] = useState<ResearchIndex | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    loadWebsiteResearch()
      .then((idx) => {
        if (alive) setIndex(idx)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      alive = false
    }
  }, [])
  return { index, error }
}

/** Match a CRM lead to its research record by 10-digit phone number. */
export function findResearch(index: ResearchIndex | null, phone: string, name: string): ResearchLead | null {
  if (!index) return null
  const p = phone10(phone)
  if (p.length === 10) {
    const hit = index.byPhone.get(p)
    if (hit) return hit
  }
  // Matched by phone only: a CRM row with a different or missing phone can be another location
  // or a duplicate entry, and a name match would show the same website issue twice.
  void name
  return null
}

export function researchCity(item: { ct?: string } | null | undefined): string {
  return item?.ct || 'Las Vegas'
}

/** Google Maps listing / reviews search for this business. */
export function googleReviewsHref(name: string, city = 'Las Vegas'): string {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([name, city, 'NV'].filter(Boolean).join(' '))
}

/** Direct Yelp page when known, otherwise the Las Vegas Yelp search for this business. */
export function yelpReviewsHref(name: string, city = 'Las Vegas', direct?: string): string {
  if (direct) return direct
  return (
    'https://www.yelp.com/search?find_desc=' +
    encodeURIComponent(name) +
    '&find_loc=' +
    encodeURIComponent(city + ', NV')
  )
}

export function formatRating(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value)
}

/**
 * Instant search across business name, phone (any formatting), website domain, category and issue text.
 * Phone queries are compared digit-to-digit, so "7024441417", "(702) 444-1417", "444-1417" and "4441417" all match.
 */
export function matchesLeadSearch(
  query: string,
  fields: { name: string; phones: string[]; texts: string[] },
): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const qDigits = digitsOnly(q)
  const phoneLike = qDigits.length >= 3 && /^[\d\s()+.-]+$/.test(q)
  if (phoneLike) {
    let needle = qDigits
    if (needle.length === 11 && needle.startsWith('1')) needle = needle.slice(1)
    return fields.phones.some((ph) => {
      const d = digitsOnly(ph)
      return d.includes(needle) || (needle.length >= 7 && d.length >= 10 && d.slice(-10).includes(needle))
    })
  }
  const hay = [fields.name, ...fields.texts].map((t) => (t || '').toLowerCase())
  if (hay.some((t) => t.includes(q))) return true
  // Name typed with different punctuation, e.g. "d&b" vs "D and B".
  const qn = normName(q)
  if (qn && normName(fields.name).includes(qn)) return true
  // Mixed query containing a phone fragment, e.g. "fit 444-1417".
  if (qDigits.length >= 4) return fields.phones.some((ph) => digitsOnly(ph).includes(qDigits))
  return false
}
