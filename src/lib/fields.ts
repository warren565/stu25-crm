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

export function isTestRow(row: BaserowRow): boolean {
  return field(row, 'Category', 'category').toLowerCase() === 'test'
}

export function matchesQuery(haystacks: string[], query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return haystacks.some((part) => part.toLowerCase().includes(q))
}
