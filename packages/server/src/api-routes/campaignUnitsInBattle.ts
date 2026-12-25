/**
 * A unit fighting in a co-op battle stays on the roster until the battle is
 * over. The host's browser does not mark such a unit, so the server, which
 * holds the battle, refuses a save that takes it off or that brings a game
 * master's correction of its condition, which the battle's end would undo.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

type Body = SerializedCampaign['body'];

/** The players' units in the active battles of the co-op session. */
async function unitsFighting(sessionId: string): Promise<ReadonlySet<string>> {
  const matches = await getDefaultMatchStore().listMatches({
    status: 'active',
  });
  return new Set(
    matches
      .filter((match) => match.coopMission?.sessionId === sessionId)
      .flatMap((match) => match.unitBootstrap ?? [])
      .filter((unit) => unit.side === 'player')
      .map((unit) => unit.unitId),
  );
}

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
  const fighting = await unitsFighting(sessionId);
  return removed.some((unit) => fighting.has(unit.unitId));
}

/**
 * True when `incoming` holds a correction of a unit's condition that `stored`
 * does not, and the unit is in an active battle of the session.
 */
export async function correctsUnitInBattle(
  sessionId: string,
  stored: Body,
  incoming: Body,
): Promise<boolean> {
  const known = new Set(
    stored.gmInterventionEvents?.map((event) => event.interventionId),
  );
  const corrected = (incoming.gmInterventionEvents ?? []).flatMap((event) =>
    event.family === 'base-unit-state' && !known.has(event.interventionId)
      ? [event.unitId]
      : [],
  );
  if (corrected.length === 0) return false;
  const fighting = await unitsFighting(sessionId);
  return corrected.some((unitId) => fighting.has(unitId));
}
