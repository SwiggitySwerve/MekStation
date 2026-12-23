import { sha256 } from 'js-sha256';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';

/**
 * Deterministic digest of a campaign state projection — the digest the
 * source derives BEFORE commit and re-derives AFTER applying the committed
 * batch; inequality means the projection is quarantined, never fanned out
 * (D10).
 */
export function computeCampaignStateDigest(
  state: ICampaignAuthoritativeState,
): string {
  return sha256(new TextEncoder().encode(canonicalizeJsonV1(state)));
}
