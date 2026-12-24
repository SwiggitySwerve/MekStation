import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { PLAY_WITHOUT_QUIRKS } from '@/constants/scenario/battleSetupRules';
import { unitsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { nowIso } from '@/types/multiplayer/Protocol';

/**
 * What the host set up, for the lobby. The units come from the battle the
 * server has already built, so they are the ones that start. With fog of war
 * no unit is named.
 */
function matchSetup(
  { config, seats }: IMatchMeta,
  units: IGameSession['units'],
): ILobbyUpdated['match'] {
  return {
    mapRadius: config.mapRadius,
    turnLimit: config.turnLimit,
    quirks: !config.optionalRules?.includes(PLAY_WITHOUT_QUIRKS.id),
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
  units: IGameSession['units'],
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
    ...(meta.status === 'lobby' && { match: matchSetup(meta, units) }),
  };
}
