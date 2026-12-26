/**
 * Who commands which unit of a shared battle. The server and the screen
 * both read it here, so an order the screen offers is one the server takes.
 *
 * Each player commands only their own unit (owner decision, 24 December
 * 2026). While its owner is away, a teammate or the computer stands in.
 */
import type { IGameState } from '@/types/gameplay/GameSessionInterfaces';
import type { IAwayState } from '@/types/multiplayer/Protocol';

import { isSpectatorPlayer } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  battleSidesOfSeats,
  unitsOfSeats,
} from '@/lib/multiplayer/server/sideAssignments';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { GIVES_UP } from '@/types/multiplayer/Protocol';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

/** Unit id to the player it belongs to; null for a unit the computer plays. */
export type UnitOwners = ReadonlyMap<string, string | null>;

type BattleUnits = IGameState['units'];

/** Owners as recorded when a co-op mission launched. They never change. */
export function readUnitOwners(
  units:
    | readonly {
        readonly unitId: string;
        readonly ownerPlayerId?: string;
        readonly playedBy?: 'computer';
      }[]
    | undefined,
): UnitOwners {
  const owners = new Map<string, string | null>();
  for (const { unitId, ownerPlayerId, playedBy } of units ?? [])
    if (ownerPlayerId) owners.set(unitId, ownerPlayerId);
    else if (playedBy) owners.set(unitId, null);
  return owners;
}

/**
 * Owners in a hosted match: the units of a seat belong to who sits in it.
 * Nothing about it is stored, so a match from before this rule has owners
 * too. A match without seats names none and keeps the rule of its sides.
 */
export function seatUnitOwners(
  seats: readonly IMatchSeat[],
  units: readonly { readonly id: string; readonly side: string }[],
): UnitOwners {
  const owned = unitsOfSeats(seats, units);
  const owners = new Map<string, string | null>();
  for (const { kind, slotId, occupant } of seats) {
    const owner = kind === 'ai' ? null : occupant?.playerId;
    if (owner === undefined) continue;
    for (const { id } of owned.get(slotId) ?? []) owners.set(id, owner);
  }
  return owners;
}

/**
 * Owners in a stored match: a mission recorded them, a lobby seats them. A
 * co-op campaign session pools every unit on one side and names no owner.
 */
export function matchUnitOwners(
  match: {
    readonly coopMission?: object;
    readonly coopCampaign?: object;
    readonly unitBootstrap?: Parameters<typeof readUnitOwners>[0];
    readonly seats?: readonly IMatchSeat[];
  },
  units: Parameters<typeof seatUnitOwners>[1],
): UnitOwners {
  if (match.coopCampaign) return new Map();
  return match.coopMission
    ? readUnitOwners(match.unitBootstrap)
    : seatUnitOwners(match.seats ?? [], units);
}

/** The player whose orders the unit takes now: its owner, or a stand-in. */
export function unitCommander(
  owners: UnitOwners,
  units: BattleUnits,
  unitId: string,
): string | null | undefined {
  const owner = owners.get(unitId);
  return owner && (units[unitId]?.controllerPlayerId ?? owner);
}

/**
 * The one answer to "may this player command this unit". Undefined when the
 * match names no owner for it; the caller then decides.
 */
export function mayCommandUnit(
  owners: UnitOwners,
  units: BattleUnits,
  unitId: string,
  playerId: string,
): boolean | undefined {
  const commander = unitCommander(owners, units, unitId);
  return commander === undefined ? undefined : commander === playerId;
}

/** Whether the player owns, or stands in for the owner of, any unit. */
export function commandsAnyUnit(
  owners: UnitOwners,
  units: BattleUnits,
  playerId: string,
): boolean {
  return Array.from(owners.keys()).some(
    (unitId) => mayCommandUnit(owners, units, unitId, playerId) === true,
  );
}

export interface ICommandedUnit {
  readonly unitId: string;
  readonly side: string;
  readonly owner: string;
  readonly commander: string;
}

/** Every player's unit, also one that is lost, with its owner and commander. */
export function ownedCommands(
  owners: UnitOwners,
  units: BattleUnits,
): readonly ICommandedUnit[] {
  return Array.from(owners).flatMap(([unitId, owner]) => {
    const unit = units[unitId];
    return owner && unit
      ? [
          {
            unitId,
            side: unit.side,
            owner,
            commander: unit.controllerPlayerId ?? owner,
          },
        ]
      : [];
  });
}

/** Every player's unit still on the field, with its owner and commander. */
export const fieldCommands = (
  owners: UnitOwners,
  units: BattleUnits,
): readonly ICommandedUnit[] =>
  ownedCommands(owners, units).filter(
    ({ unitId }) => getUnitOperability(units[unitId]!).onField,
  );

/**
 * The players of the side who are here and have a unit on the field. They give
 * up only together. Somebody who is away is not asked, whoever plays their
 * units meanwhile.
 */
export function playersWhoFight(
  owners: UnitOwners,
  units: BattleUnits,
  side: string,
  isHere: (playerId: string) => boolean,
): readonly string[] {
  const players = fieldCommands(owners, units).flatMap((unit) =>
    unit.side === side && isHere(unit.owner) ? [unit.owner] : [],
  );
  return Array.from(new Set(players));
}

export function playersGivingUp(
  ...args: Parameters<typeof concessionVotes>
): readonly string[] {
  return concessionVotes(...args).map(({ by }) => by);
}

/** The votes to give up for this side, in the order they were cast. */
export function concessionVotes(
  votes: IAwayState['votes'],
  seats: readonly IMatchSeat[],
  side: string,
  units?: readonly { readonly side: string }[],
): IAwayState['votes'] {
  const playing = seats.filter(isPlayingSeat);
  const sides = battleSidesOfSeats(playing, units);
  return votes.filter(({ slotId, standIn }) => {
    const seat = playing.find((each) => each.slotId === slotId);
    return standIn === GIVES_UP && seat && sides.get(seat.side) === side;
  });
}

/**
 * Whether `by` may have the player asked if they are there: only while the
 * battle waits for that player, not for whoever asks. It waits for their next
 * order, which `awaited` says, or for their answer about somebody away that
 * `by` has given already.
 */
export function waitsForPlayer(
  playerId: string,
  by: string,
  {
    awaited,
    votes,
    seats,
    hostPlayerId,
    isHere,
  }: {
    readonly awaited: readonly string[];
    readonly votes: IAwayState['votes'];
    readonly seats: readonly IMatchSeat[];
    readonly hostPlayerId: string;
    readonly isHere: (playerId: string) => boolean;
  },
): boolean {
  if (awaited.includes(playerId) && !awaited.includes(by)) return true;
  return votes.some(
    (vote) =>
      vote.by === by &&
      vote.standIn !== null &&
      vote.standIn !== GIVES_UP &&
      awayDeciders(seats, hostPlayerId, vote.slotId, isHere).includes(
        playerId,
      ) &&
      votes.every(
        (each) => each.slotId !== vote.slotId || each.by !== playerId,
      ),
  );
}

/** How a pause names a mission player, who has no lobby seat. */
export const missionSlotId = (playerId: string): string => `coop:${playerId}`;

/**
 * The mission player whose units the host may take over now: the one the
 * awaited slot names, at once, as in a hosted match. A host who brought no
 * unit takes nobody over.
 */
export function missionTakeOverPlayer(
  owners: UnitOwners,
  awaitedSlots: readonly string[],
  slotId: string,
  hostPlayerId: string,
): string | undefined {
  const players = Array.from(owners.values());
  if (!awaitedSlots.includes(slotId) || !players.includes(hostPlayerId))
    return undefined;
  return (
    players.find(
      (player) =>
        player !== null &&
        player !== hostPlayerId &&
        missionSlotId(player) === slotId,
    ) ?? undefined
  );
}

/** Every other player who is here, with whether they share the seat's side. */
function playersBeside(
  seats: readonly IMatchSeat[],
  slotId: string,
  isHere: (playerId: string) => boolean,
): readonly { readonly playerId: string; readonly teammate: boolean }[] {
  const playing = seats.filter(isPlayingSeat);
  const sides = battleSidesOfSeats(playing);
  const seat = playing.find((each) => each.slotId === slotId);
  const others = new Map<string, boolean>();
  for (const { kind, occupant, side } of playing) {
    if (kind !== 'human' || !occupant || !seat?.occupant) continue;
    const { playerId } = occupant;
    if (playerId === seat.occupant.playerId || !isHere(playerId)) continue;
    const teammate = sides.get(side) === sides.get(seat.side);
    others.set(playerId, teammate || others.get(playerId) === true);
  }
  return Array.from(others, ([playerId, teammate]) => ({ playerId, teammate }));
}

/**
 * Who may command the units of the seat while its player is away: the
 * teammates who are here. Anybody else would see for two sides, or play
 * against their own orders.
 */
export function standInsFor(
  seats: readonly IMatchSeat[],
  slotId: string,
  isHere: (playerId: string) => boolean,
): readonly string[] {
  return playersBeside(seats, slotId, isHere).flatMap(
    ({ playerId, teammate }) => (teammate ? [playerId] : []),
  );
}

/**
 * Who decides that the player of a seat is away and who plays for them (owner
 * decision, 25 December 2026): a game master who holds no side; without one
 * the teammates who are here; without those everybody else who is here. All
 * who decide have to give the same answer.
 */
export function awayDeciders(
  seats: readonly IMatchSeat[],
  hostPlayerId: string,
  slotId: string,
  isHere: (playerId: string) => boolean,
): readonly string[] {
  if (isSpectatorPlayer(seats, hostPlayerId))
    return isHere(hostPlayerId) ? [hostPlayerId] : [];
  const teammates = standInsFor(seats, slotId, isHere);
  return teammates.length > 0
    ? teammates
    : playersBeside(seats, slotId, isHere).map(({ playerId }) => playerId);
}
