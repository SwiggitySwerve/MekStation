/**
 * Whether this browser really hosts a campaign's co-op session.
 *
 * The saved campaign says `coopSession.mode: 'host'` to every profile that
 * opens it on a shared server, so the record cannot answer. The server match
 * can: its host player must be the player whose co-op sign-in this browser
 * holds for that match.
 */

import { useEffect, useState } from 'react';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** `matchId:playerId` pairs the server has confirmed since this page loaded. */
const confirmedHosts = new Set<string>();

/**
 * True for a host-mode session whose match the server says this browser's
 * player hosts; false until the server has said so. A session with no match
 * id was never put on a server, so its own mode stands.
 */
export function useHostsCoopSession(
  coopSession: ICoopSession | undefined,
): boolean {
  const matchId = getCoopMatchId(coopSession);
  const token = readCoopCampaignToken(matchId);
  const wireToken = token?.wireToken;
  const playerId = token?.playerId;
  const key = `${matchId}:${playerId}`;
  const [, setAnswered] = useState('');
  const claimsHost = coopSession?.mode === 'host';

  useEffect(() => {
    if (!claimsHost || !matchId || !wireToken) return;
    if (confirmedHosts.has(key)) return;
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
        confirmedHosts.add(key);
        if (!cancelled) setAnswered(key);
      } catch {
        // Unconfirmed: no host claim is made.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [claimsHost, key, matchId, playerId, wireToken]);

  if (!claimsHost) return false;
  return !matchId || (wireToken !== undefined && confirmedHosts.has(key));
}
