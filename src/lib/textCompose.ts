/**
 * In-CRM texting bridge. Any "Text" button in the CRM calls requestText(), which asks
 * the app to switch to the Texts tab and open that phone number's conversation (or a
 * pre-filled new conversation). Nothing here ever opens the phone's Messages app.
 */
export const OPEN_TEXT_EVENT = 'stu25-open-text'

export type TextTarget = {
  phone: string
  contactName?: string
  businessName?: string
  /** Unique per tap so the same number can be opened again. */
  nonce: number
}

export function requestText(target: { phone: string; contactName?: string; businessName?: string }): void {
  const detail: TextTarget = {
    phone: (target.phone || '').trim(),
    contactName: (target.contactName || '').trim(),
    businessName: (target.businessName || '').trim(),
    nonce: Date.now() + Math.random(),
  }
  try {
    window.dispatchEvent(new CustomEvent<TextTarget>(OPEN_TEXT_EVENT, { detail }))
  } catch {
    // ignore
  }
}

export function canText(phone: string): boolean {
  return (phone || '').replace(/\D/g, '').length >= 7
}
