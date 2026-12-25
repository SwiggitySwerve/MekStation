/**
 * What an artillery flechette round does to one unit. Its damage counts dice.
 * Rules: RULES.md. MegaMek 48fcb2f64 AreaEffectHelper.java:593-673.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller } from '../diceTypes';

/** Wheels and skirts are torn: a motive roll and nothing else. */
export function losesMotiveToFlechettes({
  combatState,
}: IUnitGameState): boolean {
  return (
    combatState?.kind === 'vehicle' &&
    (combatState.state.motionType === GroundMotionType.WHEELED ||
      combatState.state.motionType === GroundMotionType.HOVER)
  );
}

/**
 * Infantry takes the dice, doubled. A vehicle with thin armor takes their
 * number in the hex that is hit, and all other armor stops them.
 */
export function flechetteDamage(
  { combatState }: IUnitGameState,
  dice: number,
  thinArmorHere: boolean,
  d6Roller: D6Roller,
): number {
  if (combatState?.kind === 'platoon')
    return (
      2 *
      Array.from({ length: dice }, d6Roller).reduce((sum, die) => sum + die, 0)
    );
  return thinArmorHere ? dice : 0;
}
