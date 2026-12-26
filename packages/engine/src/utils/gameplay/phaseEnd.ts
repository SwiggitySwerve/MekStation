import type {
  IGameSession,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import type { DiceRoller } from './diceTypes';

import { rollOwedConsciousness } from './coreConsciousness';
import { checkFlawedCooling } from './flawedCooling';
import { createD6RollerFromDiceRoller } from './gameSessionHeat.helpers';
import { resolvePendingPSRs } from './gameSessionPSRResolution';
import { landGliders } from './protomech/gliderLanding';
import { checkSearchlights } from './searchlightOrders';

/**
 * What the end of a movement, weapon, physical or End phase settles: gliders
 * that cannot stay up land, the piloting checks the phase asked for are rolled,
 * then come the rolls on a searchlight a hit reached, a wounded pilot's owed
 * roll to stay conscious and one on a flawed cooling system (MegaMek 48fcb2f64
 * TWPhaseEndManager.java:157, 209-211, 240-245, 305-306).
 */
export function settlePhaseEnd(
  session: IGameSession,
  diceRoller: DiceRoller,
  movementByUnit: ReadonlyMap<string, IMovementCapability>,
  grid?: IHexGrid,
): IGameSession {
  return checkFlawedCooling(
    rollOwedConsciousness(
      checkSearchlights(
        resolvePendingPSRs(
          landGliders(session, movementByUnit),
          diceRoller,
          grid,
        ),
        diceRoller,
      ),
      createD6RollerFromDiceRoller(diceRoller),
    ),
    diceRoller,
  );
}
