import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import {
  isSetupRuleOn,
  USE_DESIGN_QUIRKS,
} from '@/constants/scenario/battleSetupRules';
import { unitsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { nowIso } from '@/types/multiplayer/Protocol';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

/**
 * What the host set up, for the lobby. The goal and the units come from the
 * battle the server has already built, so they are the ones that start. With
 * fog of war no unit is named.
 */
function matchSetup(
  { config, seats }: IMatchMeta,
  { currentState, units }: IGameSession,
): ILobbyUpdated['match'] {
  return {
    mapRadius: config.mapRadius,
    goal: battleGoal(currentState, config.turnLimit).label,
    quirks: isSetupRuleOn(USE_DESIGN_QUIRKS, config.optionalRules),
    units: config.fogOfWar
      ? {}
      : Object.fromEntries(
          Array.from(unitsOfSeats(seats ?? [], units), ([slotId, owned]) => [
            slotId,
            owned.map((unit) => unit.name),
          ]),
        ),
  };
}

/** The lobby as every member sees it; the setup only until the launch. */
export function lobbyUpdate(
  meta: IMatchMeta,
  session: IGameSession,
  intentId?: string,
): ILobbyUpdated {
  return {
    kind: 'LobbyUpdated',
    ...(intentId !== undefined && { intentId }),
    matchId: meta.matchId,
    ts: nowIso(),
    seats: [...(meta.seats ?? [])],
    status: meta.status,
    hostPlayerId: meta.hostPlayerId,
    ...(meta.status === 'lobby' && { match: matchSetup(meta, session) }),
  };
}
