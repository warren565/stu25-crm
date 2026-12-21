import type { ReactNode } from 'react'
import { mapsHref, telHref } from '../lib/links'
import { canText, requestText } from '../lib/textCompose'

export function StatusBadge({ value }: { value: string }) {
  const text = value || 'Unknown'
  const key = text.toLowerCase()
  let tone = 'border-zinc-600 bg-zinc-800 text-zinc-200'
  if (/(confirm|complete|signed|won|booked|handled)/.test(key)) {
    tone = 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
  } else if (/(pending|sent|open|new|draft)/.test(key)) {
    tone = 'border-sky-500/40 bg-sky-500/15 text-sky-300'
  } else if (/(cancel|lost|fail|void)/.test(key)) {
    tone = 'border-zinc-500/40 bg-zinc-700/40 text-zinc-300'
  } else if (/(urgent|high)/.test(key)) {
    tone = 'border-amber-500/40 bg-amber-500/15 text-amber-300'
  }
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${tone}`}>
      {text}
    </span>
  )
}

export function TestBadge() {
  return (
    <span className="inline-flex rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-200">
      Test
    </span>
  )
}

export function UrgencyBadge({ value }: { value: string }) {
  const key = value.toLowerCase()
  const hot = key === 'high' || key === 'urgent'
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
        hot
          ? 'border-amber-400/60 bg-amber-400/20 text-amber-200'
          : 'border-zinc-600 bg-zinc-800 text-zinc-300'
      }`}
    >
      {value || 'normal'}
    </span>
  )
}

export function CallButton({ phone }: { phone: string }) {
  const href = telHref(phone)
  if (!href) {
    return <span className="text-sm text-zinc-500">No phone</span>
  }
  return (
    <a
      href={href}
      className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
    >
      Call {phone}
    </a>
  )
}

/**
 * In-CRM Text button: opens this number's conversation in the Texts tab (or a pre-filled
 * new conversation) instead of launching the phone's external Messages app.
 */
export function TextButton({
  phone,
  contactName,
  businessName,
}: {
  phone: string
  contactName?: string
  businessName?: string
}) {
  if (!canText(phone)) return null
  return (
    <button
      type="button"
      data-testid="crm-text-button"
      onClick={() => requestText({ phone, contactName, businessName })}
      aria-label={'Text ' + phone + ' in the CRM'}
      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200 active:bg-sky-500/30"
    >
      Text
    </button>
  )
}

export function MapButton({ location }: { location: string }) {
  const href = mapsHref(location)
  if (!href) {
    return <span className="text-sm text-zinc-500">No location</span>
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
    >
      Directions
    </a>
  )
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/60 px-4 py-10 text-center">
      <p className="text-base font-semibold text-zinc-100">{title}</p>
      <p className="mt-1 text-sm text-zinc-400">{detail}</p>
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2"
    />
  )
}

export function SelectField({
  value,
  onChange,
  children,
  label,
}: {
  value: string
  onChange: (value: string) => void
  children: ReactNode
  label: string
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-zinc-400">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100 outline-none"
      >
        {children}
      </select>
    </label>
  )
}

export function ToggleChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
        active
          ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
          : 'border-zinc-700 bg-zinc-900 text-zinc-300'
      }`}
    >
      {children}
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <article className={`rounded-2xl border border-zinc-800 bg-zinc-900 p-4 shadow-sm ${className}`}>{children}</article>
}

/** Small muted note under a count: "3 test excluded". Renders nothing when count is 0. */
export function TestExcludedNote({ count, hidden = false }: { count: number; hidden?: boolean }) {
  if (count <= 0) return null
  return (
    <span className="block text-[11px] font-medium text-zinc-500">
      {count} test {hidden ? 'hidden' : 'excluded'}
    </span>
  )
}
