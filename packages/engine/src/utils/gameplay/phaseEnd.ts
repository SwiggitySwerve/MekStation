import type { IMovementCapability } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import type { DiceRoller } from './diceTypes';

import { checkFlawedCooling } from './flawedCooling';
import { landGliders } from './protomech/gliderLanding';
import { checkSearchlights } from './searchlightOrders';

/**
 * What the end of a movement, weapon, physical or End phase settles: gliders
 * that cannot stay up land, then come the rolls on a searchlight a hit reached
 * and on a flawed cooling system.
 */
export function settlePhaseEnd<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
  movementByUnit: ReadonlyMap<string, IMovementCapability>,
): Log {
  return checkFlawedCooling(
    checkSearchlights(landGliders(session, movementByUnit), diceRoller),
    diceRoller,
  );
}
