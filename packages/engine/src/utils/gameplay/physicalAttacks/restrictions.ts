/**
 * The restriction every caller asks: the declaration, the offered rows, the
 * to-hit and the computer. What a chain whip grip forbids is added here.
 */
import type { IPhysicalAttackInput, IPhysicalAttackRestriction } from './types';

import { chainWhipAttackRestriction } from '../chainWhipHold';
import {
  canMeleeWeapon as meleeWeaponRestriction,
  canPunch as punchRestriction,
} from './restrictionBasic';
import { canPush as pushRestriction } from './restrictionChargePush';
import {
  canGrapplePhysical as grappleRestriction,
  canTripPhysical as tripRestriction,
} from './restrictionSpecial';

function unlessGripped(
  restriction: (input: IPhysicalAttackInput) => IPhysicalAttackRestriction,
): (input: IPhysicalAttackInput) => IPhysicalAttackRestriction {
  return (input) => {
    const gripped = chainWhipAttackRestriction(input);
    return gripped.allowed ? restriction(input) : gripped;
  };
}

export const canPunch = unlessGripped(punchRestriction);
export const canMeleeWeapon = unlessGripped(meleeWeaponRestriction);
export const canPush = unlessGripped(pushRestriction);
export const canTripPhysical = unlessGripped(tripRestriction);
export const canGrapplePhysical = unlessGripped(grappleRestriction);

export { physicalTargetObjectInvalidReason } from './restrictionValidationShared';
export { canKick } from './restrictionBasic';
export { canFrenzy } from './frenzy';
export { canLegAttack } from './legAttack';
export { canStopSwarm, canSwarmAttack } from './swarmAttack';
export { canDFA, canCharge } from './restrictionChargePush';
export {
  canBrushOffPhysical,
  canBreakGrapplePhysical,
  canThrashPhysical,
  canJumpJetAttackPhysical,
} from './restrictionSpecial';
