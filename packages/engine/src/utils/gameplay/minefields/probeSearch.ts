/**
 * Active probes look for hidden mines at the end of the movement phase
 * (MegaMek 48fcb2f64 ServerHelper.java:228-306, TWPhaseEndManager.java:149).
 * One owner for the player's battle, a hosted match and the simulator. Only the
 * side that finds a field learns of it (TWGameManager.java:8643-8647,
 * `hiddenMinefields.ts`). Not represented: a unit that finds mines halfway
 * through its move does not stop there.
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

/** A field laid before the battle is found on 10 or more (Minefield.java:297). */
const FOUND_ON = 10;

/**
 * The hexes a unit searches from: where it stands, or with the advanced active
 * probe rule every hex it entered this turn (MovePathHandler.java:4025-4037).
 */
function searchedFrom(
  { currentState, events }: ICombatLog,
  unit: IUnitGameState,
): readonly IHexCoordinate[] {
  const entered = currentState.probesSeeThroughWoods
    ? events.flatMap(({ type, turn, payload }) => {
        if (type !== GameEventType.MovementDeclared) return [];
        if (turn !== currentState.turn) return [];
        const move = payload as IMovementDeclaredPayload;
        return move.unitId === unit.id ? (move.path ?? []).slice(1) : [];
      })
    : [];
  return entered.length > 0 ? entered : [unit.position];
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
  if (log.currentState.electromagneticInterference) return log;
  let current = log;
  for (const unit of Object.values(log.currentState.units)) {
    const range = getUnitOperability(unit).onField ? probeRange(unit) : 0;
    if (range <= 0) continue;
    for (const from of searchedFrom(log, unit)) {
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
  }
  return current;
}
