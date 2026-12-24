/**
 * Whether this browser really hosts a campaign's co-op session.
 *
 * The saved campaign says `coopSession.mode: 'host'` to every profile that
 * opens it on a shared server, so the record cannot answer. The server match
 * can: its host player must be the player whose co-op sign-in this browser
 * holds for that match. Its yes is remembered in this browser (as is starting
 * the session here), so the host's controls do not wait for the server, do
 * not need it to be reachable, and survive the sign-in's tab.
 */

import { useEffect, useState } from 'react';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import {
  readCoopCampaignToken,
  readHostedCoopMatch,
  rememberHostedCoopMatch,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/**
 * True for a host-mode session that this browser is remembered to host, or
 * that the server has just said its signed-in player hosts; false otherwise,
 * including while the server has not answered. A tab signed in as another
 * player than the remembered one is asked about like any other. A session
 * with no match id was never put on a server, so its own mode stands.
 */
export function useHostsCoopSession(
  coopSession: ICoopSession | undefined,
): boolean {
  const matchId = getCoopMatchId(coopSession);
  const token = readCoopCampaignToken(matchId);
  const wireToken = token?.wireToken;
  const playerId = token?.playerId;
  const [, setAnswered] = useState('');
  const claimsHost = coopSession?.mode === 'host';
  const hostPlayerId = matchId ? readHostedCoopMatch(matchId) : null;
  const remembered =
    hostPlayerId !== null &&
    (playerId === undefined || playerId === hostPlayerId);

  useEffect(() => {
    if (!claimsHost || !matchId || !wireToken || !playerId || remembered) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(
          `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
          {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${wireToken}` },
          },
        );
        if (!response.ok) return;
        const body = (await response.json()) as {
          meta?: { hostPlayerId?: string };
        };
        if (body.meta?.hostPlayerId !== playerId) return;
        rememberHostedCoopMatch(matchId, playerId);
        if (!cancelled) setAnswered(matchId);
      } catch {
        // Unconfirmed: no host claim is made.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [claimsHost, matchId, playerId, remembered, wireToken]);

  return claimsHost && (!matchId || remembered);
}
