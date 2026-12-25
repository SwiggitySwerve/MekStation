/**
 * The hex a player chooses for a reinforcement. MegaMek 48fcb2f64 gives the
 * unit a deployment turn when it is due, within the three rows at its side's
 * edge (Player.java:104, Board.java:1077-1090). Here the order is given at any
 * time while the unit is on its way, so nobody has to wait for it; without one,
 * or when the hex is not to be had, the rule in `reinforcements` places the
 * unit.
 *
 * The order never says whether somebody stands in the hex, which the player
 * might not know in a hidden match.
 */
import type { IGameSession, IHexCoordinate, IHexGrid } from '@/types/gameplay';
import type { IArrivalHexChosenPayload } from '@/types/gameplay/GameSessionStatusEvents';

import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';

import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { getHex } from './hexGrid';
import { coordToKey, hexEquals } from './hexMath';
import { effectiveSessionGrid } from './sessionTerrain';
import { startNeeds } from './startHexes';

/** Rows of the board, from the edge inward, in which a unit may arrive. */
const ARRIVAL_ROWS = 3;

/** The first player's edge is the south, that of the others the north. */
export const arrivesFromSouth = (side: GameSide): boolean =>
  side === GameSide.Player;

/** Whether the ground lets the unit arrive in a hex of its own edge. */
function arrivalGround(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
): ((hex: IHexCoordinate) => boolean) | undefined {
  const held = session.currentState.reinforcements?.[unitId];
  const unit = session.units.find(({ id }) => id === unitId);
  if (!held || !unit) return undefined;
  const grid = effectiveSessionGrid(session, board) ?? board;
  const { cells, allows } = startNeeds(grid, unit, held.unit);
  const nearest = grid.config.radius - ARRIVAL_ROWS + 1;
  return (hex) =>
    (arrivesFromSouth(held.unit.side) ? hex.r : -hex.r) >= nearest &&
    cells(hex).every((cell) => getHex(grid, cell) !== undefined) &&
    allows(hex);
}

/** The hexes the unit may be told to arrive in; none once it has arrived. */
export function arrivalHexes(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
): readonly IHexCoordinate[] {
  const { status, reinforcements = {} } = session.currentState;
  const suits = arrivalGround(session, board, unitId);
  if (!suits || status !== GameStatus.Active) return [];
  // Two of a side cannot be sent to one hex.
  const side = reinforcements[unitId]!.unit.side;
  const promised = new Set(
    Object.entries(reinforcements).flatMap(([id, { hex, unit }]) =>
      hex && id !== unitId && unit.side === side ? [coordToKey(hex)] : [],
    ),
  );
  return Array.from(board.hexes.values()).flatMap(({ coord }) =>
    !promised.has(coordToKey(coord)) && suits(coord) ? [coord] : [],
  );
}

/** The session with the order recorded, or unchanged if it is refused. */
export function chooseArrivalHex(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
  hex: IHexCoordinate | null,
): IGameSession {
  const { turn, phase, reinforcements } = session.currentState;
  const held = reinforcements?.[unitId];
  if (
    !held ||
    (hex
      ? (held.hex && hexEquals(held.hex, hex)) ||
        !arrivalHexes(session, board, unitId).some((may) => hexEquals(may, hex))
      : !held.hex)
  )
    return session;
  return recordChoice(session, turn, phase, {
    unitId,
    hex: hex && { q: hex.q, r: hex.r },
  });
}

/** Records that the unit is due and its chosen hex is not to be had. */
export const chosenHexGone = (
  session: IGameSession,
  unitId: string,
): IGameSession =>
  recordChoice(session, session.currentState.turn, GamePhase.Initiative, {
    unitId,
    hex: null,
    taken: true,
  });

const recordChoice = (
  session: IGameSession,
  turn: number,
  phase: GamePhase,
  payload: IArrivalHexChosenPayload,
): IGameSession =>
  appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.ArrivalHexChosen,
      turn,
      phase,
      payload.unitId,
    ),
    payload,
  });

/** The chosen hex, if the unit can take it now that it is due. */
export function chosenHexIfFree(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
  taken: ReadonlySet<string>,
): IHexCoordinate | undefined {
  const held = session.currentState.reinforcements?.[unitId];
  const unit = session.units.find(({ id }) => id === unitId);
  if (!held?.hex || !unit) return undefined;
  const { cells } = startNeeds(board, unit, held.unit);
  return arrivalGround(session, board, unitId)?.(held.hex) &&
    !cells(held.hex).some((cell) => taken.has(coordToKey(cell)))
    ? held.hex
    : undefined;
}
