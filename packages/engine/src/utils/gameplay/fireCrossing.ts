/**
 * A move through burning hexes: which of them a unit walked into, and the heat
 * of walking out of them. Read from the moves of the turn, so nothing more is
 * recorded. Rules: hexFire.RULES.md. MegaMek 48fcb2f64a1b,
 * MovePathHandler.java:3954-4010.
 */
import {
  GameEventType,
  MovementType,
  type IGameEvent,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import { hasIntactHeatDissipatingArmor } from './damage/targetHeat';
import { isBurning } from './hexFire';
import { terrainFeaturesAt } from './sessionTerrain';

/** Heat of leaving one burning hex. */
const LEAVING_FIRE = 2;

interface ICrossing {
  readonly path: readonly IHexCoordinate[];
  readonly jumped: boolean;
}

/** The hexes of each move the unit made in these events, origin first. */
function movesOf(
  turnEvents: readonly IGameEvent[],
  unitId: string,
): readonly ICrossing[] {
  const moves: ICrossing[] = [];
  for (const event of turnEvents) {
    if (event.type === GameEventType.MovementDeclared) {
      const move = event.payload as IMovementDeclaredPayload;
      // An aircraft in flight passes over the fires.
      if (move.unitId === unitId && !move.flight)
        moves.push({
          path: move.path ?? [],
          jumped: move.movementType === MovementType.Jump,
        });
    } else if (event.type === GameEventType.MovementInterrupted) {
      // The move ended early: these are the hexes really entered.
      const stopped = event.payload as IMovementInterruptedPayload;
      const last = moves.at(-1);
      if (stopped.unitId === unitId && last)
        moves[moves.length - 1] = { ...last, path: stopped.path };
    }
  }
  return moves;
}

const burnsAt = (grid: IHexGrid | undefined) => (hex: IHexCoordinate) =>
  isBurning(terrainFeaturesAt(grid, hex));

/** How many burning hexes the unit walked into; a jump passes over them. */
export function firesEntered(
  turnEvents: readonly IGameEvent[],
  unitId: string,
  board: IHexGrid | undefined,
): number {
  return movesOf(turnEvents, unitId)
    .filter(({ jumped }) => !jumped)
    .reduce(
      (total, { path }) => total + path.slice(1).filter(burnsAt(board)).length,
      0,
    );
}

/**
 * The outside heat of the burning hexes a unit left. A jump leaves only the
 * one it started in. Heat-dissipating armor halves each hex's heat
 * (MovePathHandler.java:3978-3982); the armor counts as it is when the heat is
 * taken, not as it was during the move.
 */
export function fireCrossingHeat(
  turnEvents: readonly IGameEvent[],
  unit: Pick<
    IUnitGameState,
    'id' | 'armor' | 'armorTypeByLocation' | 'combatState'
  >,
  board: IHexGrid | undefined,
): number {
  const perHex = LEAVING_FIRE / (hasIntactHeatDissipatingArmor(unit) ? 2 : 1);
  // A hex a shot lit this turn did not burn yet when the unit moved.
  const burnedThen = (hex: IHexCoordinate) =>
    burnsAt(board)(hex) &&
    !terrainFeaturesAt(board, hex).some(({ justLit }) => justLit);
  return movesOf(turnEvents, unit.id).reduce(
    (total, { path, jumped }) =>
      total +
      perHex *
        path.slice(0, jumped ? 1 : -1).filter(burnedThen).length *
        Number(path.length > 1),
    0,
  );
}
