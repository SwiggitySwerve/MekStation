import { useEffect, useState } from 'react';
import { z } from 'zod';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { readUnitOwners } from '@/lib/multiplayer/unitCommand';

const matchSchema = z.object({
  meta: z.object({
    unitBootstrap: z
      .array(
        z.object({ unitId: z.string(), ownerPlayerId: z.string().optional() }),
      )
      .optional(),
  }),
});

const NONE: ReadonlySet<string> = new Set();

/**
 * The units this player brought to a co-op battle, as its match recorded them
 * at the launch. Empty until the server has answered, when it does not, and
 * outside a session: whoever reads it then treats all units alike.
 */
export function useOwnBattleUnits(
  sessionId: string | undefined,
  battleId: string,
): ReadonlySet<string> {
  const [own, setOwn] = useState(NONE);
  useEffect(() => {
    setOwn(NONE);
    const token = sessionId ? readCoopCampaignToken(sessionId) : null;
    if (!token) return undefined;
    const left = new AbortController();
    fetch(`/api/multiplayer/matches/${encodeURIComponent(battleId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token.wireToken}` },
      signal: left.signal,
    })
      .then(async (response) => {
        const parsed = matchSchema.safeParse(await response.json());
        if (!parsed.success || left.signal.aborted) return;
        const owners = readUnitOwners(parsed.data.meta.unitBootstrap);
        setOwn(
          new Set(
            Array.from(owners.keys()).filter(
              (unitId) => owners.get(unitId) === token.playerId,
            ),
          ),
        );
      })
      // No answer: the list stays without the player's own units on top.
      .catch(() => undefined);
    return () => left.abort();
  }, [battleId, sessionId]);
  return own;
}
