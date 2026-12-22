import type { BaserowRow } from '../types'

/**
 * MMS image support for the Texts tab.
 * Incoming Google Voice picture messages are stored by the text sync as public image URLs
 * (Baserow user files) inside the row's Notes between [[mms-media]] markers. This module also
 * reads optional Media (file field) / Media_URL / Attachment_URL / Attachments columns, so either
 * storage style renders. Nothing private is bundled: URLs only ever come from live Baserow rows.
 */

export type TextMedia = {
  /** Direct image src for <img>. */
  src: string
  /** Full-size URL to open / download. */
  full: string
  name: string
  mime: string
}

export const MMS_OPEN = '[[mms-media]]'
export const MMS_CLOSE = '[[/mms-media]]'

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif|svg)(\?|#|$)/i

function driveId(url: string): string {
  const m =
    url.match(/drive\.google\.com\/file\/d\/([\w-]+)/) ||
    url.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:[^#]*&)?id=([\w-]+)/) ||
    url.match(/docs\.google\.com\/\w+\/d\/([\w-]+)/)
  return m ? m[1] : ''
}

/** Turn a stored URL into a direct <img> src (Google Drive share links -> thumbnail endpoint). */
export function directImageSrc(url: string, size = 1600): string {
  const id = driveId(url)
  if (id) return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w' + size
  return url
}

function isRenderableUrl(url: string): boolean {
  return /^(https?:\/\/|data:image\/|blob:)/i.test(url)
}

function looksLikeImage(url: string, mime = '', isImage?: boolean): boolean {
  if (isImage === true) return true
  if (mime) return mime.toLowerCase().startsWith('image/')
  if (/^data:image\//i.test(url)) return true
  if (driveId(url)) return true
  if (/\/user_files\//.test(url)) return IMAGE_EXT.test(url) || !/\.[a-z0-9]{2,5}(\?|#|$)/i.test(url)
  return IMAGE_EXT.test(url)
}

function pushUrl(out: TextMedia[], url: string, name = '', mime = '', thumb = '', isImage?: boolean) {
  const u = (url || '').trim()
  if (!u || !isRenderableUrl(u)) return
  if (!looksLikeImage(u, mime, isImage)) return
  const full = driveId(u) ? 'https://drive.google.com/file/d/' + driveId(u) + '/view' : u
  if (out.some((m) => m.full === full || m.src === u)) return
  out.push({ src: thumb && isRenderableUrl(thumb) ? thumb : directImageSrc(u), full, name, mime })
}

function fromFileArray(out: TextMedia[], value: unknown) {
  if (!Array.isArray(value)) return
  for (const f of value) {
    if (typeof f === 'string') {
      pushUrl(out, f)
      continue
    }
    if (!f || typeof f !== 'object') continue
    const o = f as Record<string, unknown>
    const url = typeof o.url === 'string' ? o.url : ''
    const mime = typeof o.mime_type === 'string' ? o.mime_type : ''
    const name = typeof o.visible_name === 'string' ? o.visible_name : typeof o.name === 'string' ? o.name : ''
    const thumbs = o.thumbnails && typeof o.thumbnails === 'object' ? (o.thumbnails as Record<string, { url?: string }>) : {}
    const thumb = thumbs.card_cover?.url || thumbs.small?.url || ''
    pushUrl(out, url, name, mime, thumb, typeof o.is_image === 'boolean' ? o.is_image : undefined)
  }
}

/** URLs from a string: plain URL, newline / comma / whitespace separated list, or JSON. */
function fromString(out: TextMedia[], value: unknown) {
  if (typeof value !== 'string') return
  const s = value.trim()
  if (!s) return
  if (s.startsWith('[') || s.startsWith('{')) {
    try {
      const parsed = JSON.parse(s) as unknown
      if (Array.isArray(parsed)) {
        fromFileArray(out, parsed)
        return
      }
      if (parsed && typeof parsed === 'object') {
        fromFileArray(out, [parsed])
        return
      }
    } catch {
      // fall through to plain splitting
    }
  }
  for (const part of s.split(/[\s,]+/)) pushUrl(out, part.replace(/^[<"'(]+|[>"')\]]+$/g, ''))
}

/** Image attachments on a Baserow Text Messages row. */
export function extractTextMedia(row: BaserowRow): TextMedia[] {
  const out: TextMedia[] = []
  for (const key of ['Media', 'Attachments', 'Images', 'Files']) fromFileArray(out, row[key])
  for (const key of ['Media_URL', 'Media_Urls', 'Media_URLs', 'Attachment_URL', 'Attachment_URLs', 'Image_URL']) {
    const v = row[key]
    if (Array.isArray(v)) fromFileArray(out, v)
    else fromString(out, v)
  }
  const notes = typeof row.Notes === 'string' ? row.Notes : ''
  if (notes.includes(MMS_OPEN)) {
    const re = /\[\[mms-media\]\]([\s\S]*?)\[\[\/mms-media\]\]/g
    let m: RegExpExecArray | null
    while ((m = re.exec(notes))) fromString(out, m[1])
  }
  return out
}

/** Notes without the hidden media markers (for any place Notes is shown). */
export function stripMediaMarkers(notes: string): string {
  return (notes || '').replace(/\s*\[\[mms-media\]\][\s\S]*?\[\[\/mms-media\]\]\s*/g, '\n').trim()
}

const PLACEHOLDER = /^\s*(MMS Received|<Media omitted>|\[image\]|\[media\](\s.*)?|📷 Photo)\s*$/i

export function isMediaPlaceholder(body: string): boolean {
  return PLACEHOLDER.test(body || '')
}

/** Thread-list preview: "📷 Photo" / "📷 Photo · caption" when the latest message has image(s). */
export function mediaPreview(body: string, count: number): string {
  const label = count > 1 ? '📷 ' + count + ' Photos' : '📷 Photo'
  const caption = (body || '').replace(/\s+/g, ' ').trim()
  if (!caption || isMediaPlaceholder(caption)) return label
  return label + ' · ' + caption
}
