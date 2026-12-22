import { useEffect, useState } from 'react'
import { SEED_CAMPAIGNS, normalizeCampaign, type Campaign } from './campaigns'

/** How often the CRM silently re-polls Baserow + campaigns.json while the tab is visible. */
export const LIVE_POLL_MS = 10_000

/** Faster silent background poll while any campaign is Pending or Finalizing. */
export const LIVE_CAMPAIGN_ACTIVE_POLL_MS = 8_000

export const LIVE_CAMPAIGNS_EVENT = 'stu25-live-campaigns'

let liveSeed: Campaign[] = SEED_CAMPAIGNS
let lastRaw = ''

export function getLiveCampaignSeed(): Campaign[] {
  return liveSeed
}

/**
 * Re-fetch the deployed campaigns.json (public/) with no-store so a campaign flipped
 * Pending -> Completed on the server shows up without a page reload or new JS bundle.
 * Falls back silently to the bundled seed on any error.
 */
export async function refreshLiveCampaignSeed(): Promise<void> {
  try {
    const url = new URL('campaigns.json', document.baseURI)
    url.searchParams.set('t', String(Date.now()))
    const res = await fetch(url.toString(), { cache: 'no-store' })
    if (!res.ok) return
    const json = (await res.json()) as { campaigns?: unknown }
    if (!Array.isArray(json.campaigns)) return
    const raw = JSON.stringify(json.campaigns)
    if (raw === lastRaw) return
    lastRaw = raw
    liveSeed = (json.campaigns as (Partial<Campaign> & Record<string, unknown>)[]).map(normalizeCampaign)
    window.dispatchEvent(new Event(LIVE_CAMPAIGNS_EVENT))
  } catch {
    // Silent: keep the last good campaign list.
  }
}

/** Campaign seed that follows the live campaigns.json poll. */
export function useLiveCampaignSeed(): Campaign[] {
  const [seed, setSeed] = useState<Campaign[]>(getLiveCampaignSeed)
  useEffect(() => {
    const onChange = () => setSeed(getLiveCampaignSeed())
    window.addEventListener(LIVE_CAMPAIGNS_EVENT, onChange)
    onChange()
    return () => window.removeEventListener(LIVE_CAMPAIGNS_EVENT, onChange)
  }, [])
  return seed
}
