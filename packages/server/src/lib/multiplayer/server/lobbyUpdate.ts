import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IImportedBoard } from '@/types/encounter';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import { unitsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { nowIso } from '@/types/multiplayer/Protocol';
import { hashHexes } from '@/utils/gameplay/battlefield/origin';
import { hiddenInformationSummary } from '@/utils/gameplay/hiddenInformation';
import { minefieldSummary } from '@/utils/gameplay/minefields/minefieldSetting';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';
import { terrainSummary } from '@/utils/gameplay/terrainSummary';

import type { IPlayerPresence } from './playerPresence';

import { disconnectedSlots } from './lobby/lobbyPresence';
import { matchRoles } from './lobby/matchRoles';
import { picksUnitsInLobby } from './lobby/sealedPicks';

/** The boards named last, by match; a few more than one host may keep open. */
const named = new Map<
  string,
  { readonly text: string; readonly hash: string }
>();
const NAMED_KEPT = 16;

/**
 * `hashHexes` of a match's board, worked out again only for another board. The
 * store reads a match anew each time, so the text says whether it is the same.
 */
function boardHashOf(matchId: string, board: IImportedBoard): string {
  const text = JSON.stringify(board);
  const known = named.get(matchId);
  if (known?.text === text) return known.hash;
  const hash = hashHexes(board);
  named.delete(matchId);
  named.set(matchId, { text, hash });
  const [oldest] = named.keys();
  if (named.size > NAMED_KEPT && oldest !== undefined) named.delete(oldest);
  return hash;
}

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
    // A board is too large to send with every change of the lobby.
    ...(config.board
      ? { boardHash: boardHashOf(meta.matchId, config.board) }
      : {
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
 * What is said of players who may be away: what is stored, and the times that
 * run in the match host. Undefined when there is nothing to say.
 */
function awayNow(
  { away, coopCampaign, seats, status }: IMatchMeta,
  lost: readonly string[],
  { asked, answered, isReconnecting }: IPlayerPresence,
): ILobbyUpdated['away'] {
  if (status !== 'active') return away;
  const reconnecting = (coopCampaign ? [] : (seats ?? [])).flatMap(
    ({ occupant, slotId }) =>
      occupant &&
      lost.includes(slotId) &&
      isReconnecting(occupant.playerId) &&
      !away?.marked.includes(occupant.playerId)
        ? [occupant.playerId]
        : [],
  );
  const running = {
    ...(asked.players().length > 0 && { asked: [...asked.players()] }),
    ...(answered.players().length > 0 && { answered: [...answered.players()] }),
    ...(reconnecting.length > 0 && {
      reconnecting: Array.from(new Set(reconnecting)),
    }),
  };
  return Object.keys(running).length > 0
    ? { marked: [], votes: [], ...away, ...running }
    : away;
}

/**
 * The lobby as it is now: the setup until the launch, the seats whose player
 * lost the connection, and who counts as away or is asked whether they are
 * there. What it says of giving up is for one side: see `awayFor`.
 */
export function lobbyUpdate(
  meta: IMatchMeta,
  session: IGameSession,
  presence: IPlayerPresence,
  playerRefs: ReadonlyMap<string, IPlayerRef>,
  intentId?: string,
): ILobbyUpdated {
  const lost = disconnectedSlots(meta, presence.isConnected);
  const away = awayNow(meta, lost, presence);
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
