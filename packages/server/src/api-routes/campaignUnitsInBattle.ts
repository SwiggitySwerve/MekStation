/**
 * A unit fighting in a co-op battle stays on the roster until the battle is
 * over. The host's browser does not mark such a unit, so the server, which
 * holds the battle, refuses a save that takes it off.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

type Body = SerializedCampaign['body'];

/**
 * True when `incoming` drops a roster unit of `stored` that is in an active
 * battle of the co-op session `sessionId`.
 */
export async function removesUnitInBattle(
  sessionId: string,
  stored: Body,
  incoming: Body,
): Promise<boolean> {
  const kept = new Set(
    incoming.rosterProjection?.units.map((unit) => unit.unitId),
  );
  const removed = (stored.rosterProjection?.units ?? []).filter(
    (unit) => !kept.has(unit.unitId),
  );
  if (removed.length === 0) return false;
  const matches = await getDefaultMatchStore().listMatches({
    status: 'active',
  });
  const fighting = new Set(
    matches
      .filter((match) => match.coopMission?.sessionId === sessionId)
      .flatMap((match) => match.unitBootstrap ?? [])
      .filter((unit) => unit.side === 'player')
      .map((unit) => unit.unitId),
  );
  return removed.some((unit) => fighting.has(unit.unitId));
}
