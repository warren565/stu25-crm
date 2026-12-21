import { AUTO_REFRESH_KEY, HIDE_TEST_KEY, TOKEN_KEY } from '../types'
import { cleanToken } from './baserow'

export function readToken(): string {
  return cleanToken(localStorage.getItem(TOKEN_KEY) ?? '')
}

export function saveToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, cleanToken(token))
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
}

export function consumeHashToken(): string | null {
  const hash = window.location.hash.replace(/^#/, '')
  if (!hash) return null
  const params = new URLSearchParams(hash)
  const raw = params.get('token')
  if (!raw) return null
  const token = cleanToken(raw)
  if (!token) return null
  saveToken(token)
  const clean = `${window.location.pathname}${window.location.search}`
  window.history.replaceState(null, '', clean)
  return token
}

export function readFlag(key: string, fallback = false): boolean {
  const value = localStorage.getItem(key)
  if (value == null) return fallback
  return value === '1'
}

export function writeFlag(key: string, value: boolean): void {
  localStorage.setItem(key, value ? '1' : '0')
}

export function readHideTest(): boolean {
  return readFlag(HIDE_TEST_KEY, false)
}

export function readAutoRefresh(): boolean {
  return readFlag(AUTO_REFRESH_KEY, false)
}
