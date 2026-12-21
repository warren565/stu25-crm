import { useMemo, useState } from 'react'
import { formatTimestamp } from '../lib/dates'
import { matchesQuery } from '../lib/fields'
import { formatPhone, normalizePhone, type DerivedContact } from '../lib/contacts'
import { canText, requestText } from '../lib/textCompose'
import { telHref } from '../lib/links'
import type { CrmData } from '../types'
import { EditableName } from '../components/EditableName'
import { displayContactBusiness, type BusinessOverrides } from '../components/BusinessName'
import type { ContactMap } from '../lib/contacts'
import { Card, EmptyState, SearchField, TestBadge } from '../components/ui'

export type ContactDraft = {
  phone: string
  name: string
  business: string
  notes: string
}

type Props = {
  contacts: DerivedContact[]
  hideTest?: boolean
  onSave: (contact: DerivedContact | null, draft: ContactDraft) => void
  onDelete: (contact: DerivedContact) => void
  savedContacts?: ContactMap
  businessOverrides?: BusinessOverrides
  onEditBusiness?: (contact: DerivedContact, business: string) => void
}

const inputClass =
  'min-h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100 outline-none ring-emerald-400/40 placeholder:text-zinc-500 focus:ring-2'

function ContactForm({
  initial,
  phoneLocked,
  onSubmit,
  onCancel,
  submitLabel,
}: {
  initial: ContactDraft
  phoneLocked?: boolean
  onSubmit: (draft: ContactDraft) => void
  onCancel: () => void
  submitLabel: string
}) {
  const [draft, setDraft] = useState(initial)
  const set = (key: keyof ContactDraft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }))
  const canSave = draft.name.trim().length > 0 && (phoneLocked || normalizePhone(draft.phone).length > 0 || draft.phone.trim() === '')
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave) onSubmit(draft)
      }}
    >
      <input className={inputClass} value={draft.name} onChange={set('name')} placeholder="Name" aria-label="Name" autoFocus />
      <input
        className={inputClass}
        value={draft.phone}
        onChange={set('phone')}
        placeholder="Phone"
        aria-label="Phone"
        inputMode="tel"
        disabled={phoneLocked}
      />
      <input className={inputClass} value={draft.business} onChange={set('business')} placeholder="Business" aria-label="Business" />
      <textarea
        className={inputClass + ' min-h-20 py-2'}
        value={draft.notes}
        onChange={set('notes')}
        placeholder="Rapport / relationship notes"
        aria-label="Rapport / relationship notes"
      />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!canSave}
          className="min-h-11 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 disabled:opacity-40"
        >
          {submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-xl border border-zinc-600 px-4 text-sm font-semibold text-zinc-200"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

export function ContactsView({ contacts, onSave, onDelete, savedContacts = {}, businessOverrides = {}, onEditBusiness }: Props) {
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const visible = useMemo(
    () =>
      contacts.filter((c) =>
        matchesQuery([c.name, c.business, c.notes, c.relationship, c.phoneRaw, c.phone, c.email ?? '', formatPhone(c.phoneRaw)], query),
      ),
    [contacts, query],
  )

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Contacts <span className="text-base font-medium text-zinc-400">({contacts.length})</span>
          </h2>
          <p className="text-xs text-zinc-500">
            People you added with + Add Contact, plus everyone you talked to on the phone (AI calls, bookings, callbacks) or reached by text, email, contract or invoice, merged by phone. Cold leads are not listed here. Saved names show everywhere for the same number. Double-click a name (or tap {'\u270e'}) to rename.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAdding((v) => !v)
            setEditingKey(null)
          }}
          className="min-h-11 shrink-0 rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
        >
          {adding ? 'Close' : '+ Add Contact'}
        </button>
      </div>

      {adding ? (
        <Card>
          <p className="mb-2 text-sm font-semibold text-white">New contact</p>
          <ContactForm
            initial={{ phone: '', name: '', business: '', notes: '' }}
            submitLabel="Add Contact"
            onCancel={() => setAdding(false)}
            onSubmit={(draft) => {
              onSave(null, draft)
              setAdding(false)
            }}
          />
        </Card>
      ) : null}

      <SearchField value={query} onChange={setQuery} placeholder="Search name, phone, business, or rapport notes" />

      {visible.length === 0 ? (
        <EmptyState
          title="No contacts yet"
          detail="Rename a caller in Calls, or tap + Add Contact to add someone."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((c) => {
            const phone = c.phoneRaw || (/^(name|email):/.test(c.phone) ? '' : c.phone)
            const tel = telHref(phone)
            const sms = canText(phone)
            const editing = editingKey === c.phone
            return (
              <Card key={c.phone}>
                {editing ? (
                  <ContactForm
                    initial={{ phone: formatPhone(phone), name: c.name, business: c.business, notes: c.notes }}
                    phoneLocked
                    submitLabel="Save"
                    onCancel={() => setEditingKey(null)}
                    onSubmit={(draft) => {
                      onSave(c, draft)
                      setEditingKey(null)
                    }}
                  />
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 [overflow-wrap:anywhere]">
                        <p className="text-base font-semibold text-white">
                          <EditableName
                            value={c.name}
                            emptyLabel="Add name"
                            allowEmpty
                            label={'Edit name for ' + c.name}
                            onSave={(name) => onSave(c, { phone, name, business: c.business, notes: c.notes })}
                          />
                        </p>
                        {(() => {
                          const business = displayContactBusiness(c.phone, c.business, savedContacts, businessOverrides)
                          if (!business && !onEditBusiness) return null
                          return (
                            <p className="flex flex-wrap items-center gap-1 text-sm text-zinc-300">
                              <span className="text-zinc-500">Business:</span>
                              {onEditBusiness ? (
                                <EditableName
                                  value={business}
                                  emptyLabel="Add business name"
                                  allowEmpty
                                  label={'Edit business for ' + c.name}
                                  onSave={(next) => onEditBusiness(c, next)}
                                />
                              ) : (
                                <span>{business}</span>
                              )}
                            </p>
                          )
                        })()}
                        {phone ? (
                          <p className="text-sm text-zinc-400">{formatPhone(phone)}</p>
                        ) : c.phone.startsWith('email:') ? (
                          <p className="text-sm text-zinc-400">{c.email || c.phone.slice(6)}</p>
                        ) : (
                          <p className="text-sm text-zinc-500">No phone</p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {c.saved ? (
                          <span className="inline-flex rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                            Saved
                          </span>
                        ) : null}
                        {c.isTest ? <TestBadge /> : null}
                      </div>
                    </div>
                    {c.notes || c.relationship ? (
                      <p className="mt-3 whitespace-pre-line text-sm leading-6 text-zinc-200">
                        {[c.relationship, c.notes].filter(Boolean).join(' · ')}
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-zinc-500">No rapport notes yet.</p>
                    )}
                    <p className="mt-2 text-xs text-zinc-500">
                      {c.calls} {c.calls === 1 ? 'call' : 'calls'}
                      {c.lastCall ? ' · last call ' + formatTimestamp(c.lastCall) : ''}
                      {c.sources.length ? ' · ' + c.sources.join(', ') : ''}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {tel ? (
                        <a
                          href={tel}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
                        >
                          Call
                        </a>
                      ) : null}
                      {sms ? (
                        <button
                          type="button"
                          data-testid="crm-text-button"
                          onClick={() =>
                            requestText({
                              phone,
                              contactName: c.name,
                              businessName: displayContactBusiness(c.phone, c.business, savedContacts, businessOverrides),
                            })
                          }
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-sm font-semibold text-sky-200"
                        >
                          Text
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKey(c.phone)
                          setAdding(false)
                        }}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-600 bg-zinc-800 px-3 text-sm font-semibold text-zinc-200"
                      >
                        Edit
                      </button>
                      {c.saved ? (
                        confirmDelete === c.phone ? (
                          <span className="ml-auto flex gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onDelete(c)
                                setConfirmDelete(null)
                              }}
                              className="min-h-11 rounded-xl border border-red-400/50 bg-red-500/15 px-3 text-sm font-semibold text-red-200"
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(null)}
                              className="min-h-11 rounded-xl border border-zinc-600 px-3 text-sm font-semibold text-zinc-200"
                            >
                              Keep
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(c.phone)}
                            className="ml-auto min-h-11 rounded-xl border border-zinc-700 px-3 text-sm font-semibold text-zinc-400"
                          >
                            Delete
                          </button>
                        )
                      ) : null}
                    </div>
                  </>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </section>
  )
}

export type { CrmData }
