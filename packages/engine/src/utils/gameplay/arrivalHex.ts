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
import { groundOccupantsByHex } from './movement/occupancy';
import { effectiveSessionGrid } from './sessionTerrain';
import { startNeeds } from './startHexes';

/** Rows of the board, from the edge inward, in which a unit may arrive. */
const ARRIVAL_ROWS = 3;

/** The first player's edge is the south, that of the others the north. */
export const arrivesFromSouth = (side: GameSide): boolean =>
  side === GameSide.Player;

/**
 * The hexes the unit covers when it arrives in one, and whether the ground lets
 * it arrive in a hex of its own edge.
 */
function arrivalGround(session: IGameSession, board: IHexGrid, unitId: string) {
  const held = session.currentState.reinforcements?.[unitId];
  const unit = session.units.find(({ id }) => id === unitId);
  if (!held || held.aboard || !unit) return undefined;
  const grid = effectiveSessionGrid(session, board) ?? board;
  const { cells, allows } = startNeeds(grid, unit, held.unit);
  const nearest = grid.config.radius - ARRIVAL_ROWS + 1;
  return {
    cells,
    suits: (hex: IHexCoordinate) =>
      (arrivesFromSouth(held.unit.side) ? hex.r : -hex.r) >= nearest &&
      cells(hex).every((cell) => getHex(grid, cell) !== undefined) &&
      allows(hex),
  };
}

/** The hexes the unit may be told to arrive in; none once it has arrived. */
export function arrivalHexes(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
): readonly IHexCoordinate[] {
  const { status, reinforcements = {} } = session.currentState;
  const ground = arrivalGround(session, board, unitId);
  if (!ground || status !== GameStatus.Active) return [];
  // Two of a side cannot be sent to one hex; a DropShip covers seven.
  const side = reinforcements[unitId]!.unit.side;
  const promised = new Set(
    Object.entries(reinforcements).flatMap(([id, { hex, unit }]) =>
      hex && id !== unitId && unit.side === side
        ? (arrivalGround(session, board, id)?.cells(hex) ?? []).map(coordToKey)
        : [],
    ),
  );
  return Array.from(board.hexes.values()).flatMap(({ coord }) =>
    !ground.cells(coord).some((cell) => promised.has(coordToKey(cell))) &&
    ground.suits(coord)
      ? [coord]
      : [],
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

/**
 * The chosen hex, if the unit can take it now that it is due. Only those who
 * stand on the ground are in its way, not one that has left or been destroyed.
 */
export function chosenHexIfFree(
  session: IGameSession,
  board: IHexGrid,
  unitId: string,
): IHexCoordinate | undefined {
  const { reinforcements, units } = session.currentState;
  const hex = reinforcements?.[unitId]?.hex;
  const ground = arrivalGround(session, board, unitId);
  if (!hex || !ground?.suits(hex)) return undefined;
  const occupied = groundOccupantsByHex(units);
  return ground.cells(hex).some((cell) => occupied.has(coordToKey(cell)))
    ? undefined
    : hex;
}
