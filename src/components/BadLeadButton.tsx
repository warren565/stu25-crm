type Props = {
  bad: boolean
  matched?: boolean
  onMark: () => void
  onRestore: () => void
  title?: string
}

/**
 * "Bad Lead" button for Calls / Campaigns cards: marks the matching Las Vegas lead
 * as a Bad Lead (Baserow War_Status + localStorage stu25_bad_leads_v1). When it is
 * already a Bad Lead, shows a badge and a Restore button.
 */
export function BadLeadButton({ bad, matched = true, onMark, onRestore, title }: Props) {
  if (bad) {
    return (
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        <span className="inline-flex rounded-full border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-200">
          Bad Lead
        </span>
        <button
          type="button"
          onClick={onRestore}
          className="inline-flex min-h-10 items-center rounded-xl border border-zinc-700 px-3 text-xs font-semibold text-zinc-200"
          title={title ? 'Restore lead: ' + title : 'Restore this lead'}
        >
          Restore lead
        </button>
      </div>
    )
  }
  return (
    <div className="mt-2 flex justify-end">
      <button
        type="button"
        onClick={onMark}
        data-testid="bad-lead-button"
        className="inline-flex min-h-10 items-center rounded-xl border border-rose-400/50 bg-rose-500/10 px-3 text-xs font-semibold text-rose-200"
        title={
          (title ? 'Mark as Bad Lead: ' + title : 'Mark as Bad Lead') +
          (matched ? '' : ' (no matching lead row; remembered by phone)')
        }
      >
        ✕ Bad Lead
      </button>
    </div>
  )
}
