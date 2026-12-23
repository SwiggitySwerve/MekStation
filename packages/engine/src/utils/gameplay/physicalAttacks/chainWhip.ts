/**
 * A chain whip that hits a 'Mech's leg may snare it: on a second 2d6 that
 * meets the attack number, 2 easier with active TSM, the target rolls to stay
 * up at +3 (TWGameManager.java:14642-14697). The whip's grapple on an arm is
 * not built.
 */
import type { CombatLocation } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';
import type { IPhysicalAttackInput, IPhysicalAttackResult } from './types';

import { attackerHasActiveTsm } from './toHitValidationCommon';

export const CHAIN_WHIP_SNARE_PSR = {
  reason: 'Snared by chain whip',
  additionalModifier: 3,
  triggerSource: 'chain_whip_snare',
} as const;

const LEGS: readonly string[] = ['left_leg', 'right_leg', 'center_leg'];
/** A quad's front legs are where a biped's arms are. */
const QUAD_FRONT_LEGS: readonly string[] = ['left_arm', 'right_arm'];

/** `target` is the unit as the hit's damage left it. */
export function rollChainWhipSnare(
  attack: IPhysicalAttackInput,
  result: Pick<IPhysicalAttackResult, 'hit' | 'toHitNumber' | 'hitLocation'>,
  target: {
    readonly destroyed?: boolean;
    readonly destroyedLocations?: readonly string[];
    readonly isQuad?: boolean;
  },
  d6Roller: D6Roller,
): boolean {
  const location: CombatLocation | undefined = result.hitLocation;
  if (
    attack.attackType !== 'chain-whip' ||
    !result.hit ||
    location === undefined ||
    target.destroyed ||
    target.destroyedLocations?.includes(location) ||
    !(
      LEGS.includes(location) ||
      (target.isQuad && QUAD_FRONT_LEGS.includes(location))
    )
  ) {
    return false;
  }
  const bonus =
    attack.hasIndustrialTSM === true || attackerHasActiveTsm(attack) ? 2 : 0;
  return d6Roller() + d6Roller() >= result.toHitNumber - bonus;
}
