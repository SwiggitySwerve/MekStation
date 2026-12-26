import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import { unitsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { nowIso } from '@/types/multiplayer/Protocol';
import { hiddenInformationSummary } from '@/utils/gameplay/hiddenInformation';
import { minefieldSummary } from '@/utils/gameplay/minefields/minefieldSetting';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';
import { terrainSummary } from '@/utils/gameplay/terrainSummary';

import { disconnectedSlots } from './lobby/lobbyPresence';
import { matchRoles } from './lobby/matchRoles';
import { picksUnitsInLobby } from './lobby/sealedPicks';

/**
 * What the host set up, for the lobby. The goal and the units come from the
 * battle the server has already built, so they are the ones that start. With
 * fog of war no unit is named.
 */
function matchSetup(
  meta: IMatchMeta,
  { currentState, units }: IGameSession,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
): ILobbyUpdated['match'] {
  const { config, seats } = meta;
  return {
    mapRadius: config.mapRadius,
    // A loaded board is too large to send with every change of the lobby.
    ...(!config.board && {
      terrain: config.terrain,
      mapNumber: config.mapNumber,
      ...(config.mission?.kind === 'convoy' && { mission: config.mission }),
    }),
    goal: battleGoal(currentState, config.turnLimit).label,
    rules: [
      terrainSummary(config),
      config.customObjective || undefined,
      ...changedRuleLabels(config.optionalRules),
      minefieldSummary(config.minefields),
      config.environmentalConditions &&
        describeBattleConditions(config.environmentalConditions),
      hiddenInformationSummary(config),
    ].filter((label) => label !== undefined),
    roles: matchRoles(meta, playerRefs),
    ...(config.fogOfWar && { hiddenInformation: true as const }),
    ...(picksUnitsInLobby(meta) && { choosesUnits: true as const }),
    ...(config.unitsPerPlayer && { unitsPerPlayer: config.unitsPerPlayer }),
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

/**
 * The lobby as every member sees it now: the setup until the launch, the
 * seats whose player lost the connection, and who counts as away or is asked
 * whether they are there.
 */
export function lobbyUpdate(
  meta: IMatchMeta,
  session: IGameSession,
  isConnected: (playerId: string) => boolean,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
  askedPlayers: readonly string[],
  intentId?: string,
): ILobbyUpdated {
  const lost = disconnectedSlots(meta, isConnected);
  const away =
    askedPlayers.length > 0
      ? { marked: [], votes: [], ...meta.away, asked: [...askedPlayers] }
      : meta.away;
  return {
    kind: 'LobbyUpdated',
    ...(intentId !== undefined && { intentId }),
    matchId: meta.matchId,
    ts: nowIso(),
    seats: [...(meta.seats ?? [])],
    status: meta.status,
    hostPlayerId: meta.hostPlayerId,
    ...(meta.firstHost && { firstHostPlayerId: meta.firstHost.playerId }),
    ...(meta.status === 'lobby' && {
      match: matchSetup(meta, session, playerRefs),
    }),
    ...(lost.length > 0 && { disconnectedSlots: lost }),
    ...(away && { away }),
  };
}
