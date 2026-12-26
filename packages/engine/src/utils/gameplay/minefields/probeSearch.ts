/**
 * Active probes look for hidden mines at the end of the movement phase
 * (MegaMek 48fcb2f64 ServerHelper.java:228-306, TWPhaseEndManager.java:149),
 * and with the advanced probe rule from every hex as the unit enters it.
 * One owner for the player's battle, a hosted match and the simulator. Only the
 * side that finds a field learns of it (TWGameManager.java:8643-8647,
 * `hiddenMinefields.ts`).
 */
import {
  GameEventType,
  type ICombatLog,
  type IHexCoordinate,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import { probeRange } from '../electronicWarfare/probe';
import { createMinefieldChangedEvent } from '../gameEvents/status';
import { appendEvent } from '../gameSessionEvents';
import { hexDistance, keyToCoord } from '../hexMath';
import { roll2d6, type D6Roller } from '../hitLocation';
import { getUnitOperability } from '../unitOperability';
import { minesMetOnTheWay } from './mineState';

/** A field laid before the battle is found on 10 or more (Minefield.java:297). */
const FOUND_ON = 10;

/**
 * The hexes a unit still searches from when the phase ends: where it stands.
 * With the advanced probe rule a unit that moved has searched as it went
 * (ServerHelper.java:235-240). A jump searches here, from every hex it passed.
 */
function searchedFrom(
  { currentState, events }: ICombatLog,
  unit: IUnitGameState,
): readonly IHexCoordinate[] {
  if (!currentState.probesSeeThroughWoods) return [unit.position];
  const moves = events.flatMap(({ type, turn, payload }) => {
    if (type !== GameEventType.MovementDeclared) return [];
    if (turn !== currentState.turn) return [];
    const move = payload as IMovementDeclaredPayload;
    const entered = move.path?.slice(1) ?? [];
    return move.unitId === unit.id && entered.length > 0
      ? [{ move, entered }]
      : [];
  });
  if (moves.length === 0) return [unit.position];
  return moves.flatMap(({ move, entered }) =>
    minesMetOnTheWay(currentState, move) ? [] : entered,
  );
}

/** One unit's search from `hexes`; the same log when it finds nothing. */
function searchFrom<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  hexes: readonly IHexCoordinate[],
  d6Roller: D6Roller,
): Log {
  if (log.currentState.electromagneticInterference) return log;
  const range = getUnitOperability(unit).onField ? probeRange(unit) : 0;
  if (range <= 0) return log;
  let current = log;
  for (const from of hexes) {
    const fields = Object.entries(current.currentState.minefields ?? {});
    for (const [key, minefield] of fields) {
      if (!minefield.hidden || minefield.revealed || minefield.detonated)
        continue;
      if (minefield.detectedBySides?.includes(unit.side)) continue;
      const hex = keyToCoord(key);
      const distance = hexDistance(from, hex);
      if (distance < 1 || distance > range) continue;
      if (roll2d6(d6Roller).total < FOUND_ON) continue;
      const { id, events, currentState } = current;
      current = appendEvent(
        current,
        createMinefieldChangedEvent(
          id,
          events.length,
          currentState.turn,
          currentState.phase,
          {
            operation: 'detect',
            hex,
            minefield,
            detectingSide: unit.side,
            reason: 'detection',
          },
        ),
      );
    }
  }
  return current;
}

/** A unit enters `hex` on the ground (MovePathHandler.java:4025-4037). */
export function searchFromHexEntered<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  hex: IHexCoordinate | undefined,
  d6Roller: D6Roller,
): Log {
  const unit = log.currentState.units[unitId];
  return unit && hex && log.currentState.probesSeeThroughWoods
    ? searchFrom(log, unit, [hex], d6Roller)
    : log;
}

/**
 * Every working probe rolls 2d6 for each field in its reach that its side does
 * not know of; the hex it searches from is not in its reach. Dice are drawn only for
 * such a field, so a battle without hidden mines rolls nothing.
 */
export function searchForMines<Log extends ICombatLog>(
  log: Log,
  d6Roller: D6Roller,
): Log {
  let current = log;
  for (const unit of Object.values(log.currentState.units))
    current = searchFrom(current, unit, searchedFrom(log, unit), d6Roller);
  return current;
}
