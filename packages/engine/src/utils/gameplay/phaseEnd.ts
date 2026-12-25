import type { IMovementCapability } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import type { DiceRoller } from './diceTypes';

import { rollOwedConsciousness } from './coreConsciousness';
import { checkFlawedCooling } from './flawedCooling';
import { createD6RollerFromDiceRoller } from './gameSessionHeat.helpers';
import { landGliders } from './protomech/gliderLanding';
import { checkSearchlights } from './searchlightOrders';

/**
 * What the end of a movement, weapon, physical or End phase settles: gliders
 * that cannot stay up land, then come the rolls on a searchlight a hit reached,
 * a wounded pilot's owed roll to stay conscious and one on a flawed cooling
 * system.
 */
export function settlePhaseEnd<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
  movementByUnit: ReadonlyMap<string, IMovementCapability>,
): Log {
  return checkFlawedCooling(
    rollOwedConsciousness(
      checkSearchlights(landGliders(session, movementByUnit), diceRoller),
      createD6RollerFromDiceRoller(diceRoller),
    ),
    diceRoller,
  );
}
