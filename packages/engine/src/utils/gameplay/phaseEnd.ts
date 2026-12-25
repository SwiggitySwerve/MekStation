import type {
  IGameSession,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import type { DiceRoller } from './diceTypes';

import { checkFlawedCooling } from './flawedCooling';
import { fallFromLostLegs } from './gameSessionPSRResolution';
import { landGliders } from './protomech/gliderLanding';
import { checkSearchlights } from './searchlightOrders';

/**
 * What the end of a movement, weapon, physical or End phase settles: gliders
 * that cannot stay up land, 'Mechs that lost a leg fall, then come the rolls on a searchlight a hit reached
 * and on a flawed cooling system.
 */
export function settlePhaseEnd(
  session: IGameSession,
  diceRoller: DiceRoller,
  movementByUnit: ReadonlyMap<string, IMovementCapability>,
  grid?: IHexGrid,
): IGameSession {
  return checkFlawedCooling(
    checkSearchlights(
      fallFromLostLegs(landGliders(session, movementByUnit), diceRoller, grid),
      diceRoller,
    ),
    diceRoller,
  );
}
