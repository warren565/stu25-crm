export function telHref(phone: string): string | null {
  const trimmed = phone.trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/[^\d+]/g, '')
  if (digits.replace(/\D/g, '').length < 7) return null
  return `tel:${digits}`
}

export function mapsHref(location: string): string | null {
  const trimmed = location.trim()
  if (!trimmed) return null
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(trimmed)}`
}

export function websiteHref(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://${trimmed}`
}

export function instagramHref(handle: string): string | null {
  const trimmed = handle.trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  const clean = trimmed.replace(/^@/, '')
  return `https://instagram.com/${encodeURIComponent(clean)}`
}
