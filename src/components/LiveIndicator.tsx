/** Subtle "Live · Updated h:mm:ss" stamp so Warren can see the CRM revolving live. */
export function LiveIndicator({
  lastUpdated,
  live = true,
  pollSec = 10,
}: {
  lastUpdated: Date | null
  live?: boolean
  pollSec?: number
}) {
  const label = lastUpdated
    ? lastUpdated.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
    : 'waiting…'
  return (
    <span
      data-testid="live-indicator"
      title={
        live
          ? `Live: silently checks for new calls, campaign updates and texts every ${pollSec} seconds`
          : 'Demo mode'
      }
      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300"
    >
      <span className={'h-1.5 w-1.5 rounded-full bg-emerald-400' + (live ? ' animate-pulse' : '')} aria-hidden="true" />
      {live ? 'Live' : 'Demo'} · Updated {label}
    </span>
  )
}
