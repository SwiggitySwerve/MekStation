/** Open a hosted co-op session for a saved campaign on the server. */

import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';
import type { ICampaign } from '@/types/campaign/Campaign';

import { buildCampaignAuthoritativeState } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { rememberHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';

const COOP_MATCH_CONFIG: IMatchConfig = {
  mapRadius: 8,
  turnLimit: 20,
  fogOfWar: false,
};

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta?: { readonly roomCode?: string };
}

/**
 * The server's new match for `campaign`, which must already be saved there.
 * This browser is remembered as its host.
 * Throws the server's reason when it refuses. `roomCode` is absent only when
 * the server answered without one.
 */
export async function createCoopCampaignMatch(
  campaign: ICampaign,
  rosterUnits: Parameters<typeof buildCampaignAuthoritativeState>[1],
  auth: {
    readonly wireToken: string;
    readonly displayName: string;
    readonly token: { readonly playerId: string };
  },
): Promise<{ readonly matchId: string; readonly roomCode?: string }> {
  const res = await fetch('/api/multiplayer/matches', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${auth.wireToken}`,
    },
    body: JSON.stringify({
      config: COOP_MATCH_CONFIG,
      layout: '1v1',
      hostSeatKind: 'spectator',
      displayName: auth.displayName,
      coopCampaign: {
        campaignId: campaign.id,
        state: buildCampaignAuthoritativeState(campaign, rosterUnits),
        arbitrationMode: 'host-review',
      },
    }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  const data = (await res.json()) as ICreateMatchResponse;
  rememberHostedCoopMatch(data.matchId, auth.token.playerId);
  return {
    matchId: data.matchId,
    roomCode: data.roomCode ?? data.meta?.roomCode,
  };
}
