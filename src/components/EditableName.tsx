import { useEffect, useRef, useState } from 'react'

type Props = {
  value: string
  onSave: (next: string) => void
  className?: string
  /** Accessible label for the edit button, e.g. "Edit caller name". */
  label?: string
  placeholder?: string
  /** Text shown (muted) when value is empty, e.g. "Add business name". */
  emptyLabel?: string
  /**
   * Allow saving an empty value (clearing the name). Used for business names and
   * caller names so Warren can delete a wrong name entirely.
   */
  allowEmpty?: boolean
}

/**
 * Inline-editable text: double-click the text, or tap the pencil (works on
 * iPhone Safari where double-tap zooms). Enter / Save commits, Esc / Cancel reverts.
 */
export function EditableName({ value, onSave, className = '', label = 'Edit name', placeholder, emptyLabel, allowEmpty = false }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  function start() {
    setDraft(value)
    setEditing(true)
  }

  function commit() {
    const next = draft.trim()
    setEditing(false)
    if (next !== value && (next || allowEmpty)) onSave(next)
  }

  if (editing) {
    return (
      <span className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={draft}
          placeholder={placeholder ?? value}
          aria-label={label}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
          }}
          className="min-h-10 w-full min-w-0 max-w-xs flex-1 rounded-lg border border-emerald-400/60 bg-zinc-950 px-2 text-base text-white outline-none focus:ring-2 focus:ring-emerald-400/40"
        />
        <button
          type="button"
          onClick={commit}
          className="min-h-10 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-zinc-950"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="min-h-10 rounded-lg border border-zinc-600 px-3 text-sm font-semibold text-zinc-200"
        >
          Cancel
        </button>
      </span>
    )
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span
        onDoubleClick={start}
        title="Double-click to rename"
        className={'min-w-0 cursor-text select-none ' + className + (!value && emptyLabel ? ' italic text-zinc-500' : '')}
      >
        {value || emptyLabel || value}
      </span>
      <button
        type="button"
        onClick={start}
        aria-label={label}
        title={label}
        className="-my-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 active:bg-zinc-700"
      >
        <span aria-hidden="true">{'\u270e'}</span>
      </button>
    </span>
  )
}
