/**
 * An artillery shell may clear the mines where it lands: on 10 or more, after
 * its damage (MegaMek 48fcb2f64 ArtilleryWeaponDistantFireHandler.java:534-540,
 * Minefield.java:62, TWGameManager.java:8268-8344).
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { roll2d6, type D6Roller } from '../diceTypes';
import { createMinefieldChangedEvent } from '../gameEvents/status';
import { appendEvent } from '../gameSessionEvents';
import { coordToKey } from '../hexMath';

const CLEAR_BY_ACCIDENT = 10;

/** Rolls only where live mines lie. */
export function clearMinesByBlast<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  sourceUnitId: string,
  d6Roller: D6Roller,
): Log {
  const { minefields, turn, phase } = log.currentState;
  const minefield = minefields?.[coordToKey(hex)];
  if (!minefield || minefield.detonated) return log;
  if (roll2d6(d6Roller).total < CLEAR_BY_ACCIDENT) return log;
  return appendEvent(
    log,
    createMinefieldChangedEvent(log.id, log.events.length, turn, phase, {
      operation: 'remove',
      hex,
      // Tells a reader of the log whether anyone knew of it.
      minefield,
      reason: 'clearing',
      sourceUnitId,
    }),
  );
}
