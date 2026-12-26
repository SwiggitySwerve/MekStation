import type { NextApiRequest } from 'next';

import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';

import {
  authenticateRequest,
  expectedScopeForSocket,
} from '@/lib/multiplayer/server/auth';

/**
 * Who a write to a campaign held by the live co-op host `live` comes from,
 * decided only from the verified bearer. The caller never names its own
 * role: `body.coopSession` is a client-written field and is not read here.
 * The scope is the live session's, taken from the registry entry, so a
 * token minted for another session is refused.
 */
export async function judgeLiveWrite(
  req: NextApiRequest,
  live: ICampaignHostRegistryEntry,
): Promise<
  | { readonly kind: 'host' }
  | { readonly kind: 'member'; readonly reason: 'not-live-host' }
  | { readonly kind: 'unverified'; readonly reason: string }
> {
  const auth = await authenticateRequest(
    // Record writes require a bearer header; the shared verifier also serves
    // clients that use query tokens, so omit that transport fallback here.
    Object.create(req, { query: { value: {} } }) as NextApiRequest,
    undefined,
    expectedScopeForSocket('campaign', live.matchId),
  );
  if (!auth.ok) return { kind: 'unverified', reason: auth.reason };
  return auth.playerId === live.hostPlayerId
    ? { kind: 'host' }
    : { kind: 'member', reason: 'not-live-host' };
}
