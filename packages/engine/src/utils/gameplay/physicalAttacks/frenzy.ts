/**
 * The frenzy, a ProtoMech's only melee attack: it strikes a unit in its own
 * hex with everything it has (MegaMek 48fcb2f64,
 * ProtoMekPhysicalAttackAction.java). It may fire its weapons as well.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { hasSPA } from '../spaModifiers/canonicalize';
import { strikesWithDischarge } from '../tasers';
import { physicalElevationRestriction } from './elevation';
import {
  blocked,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';
import {
  appendCommonModifiers,
  appendDarknessPhysicalModifiers,
  appendPilotAdvantageModifiers,
} from './toHitValidationCommon';

/** The same for every pilot (ProtoMekPhysicalAttackAction.java:205). */
const FRENZY_BASE_TO_HIT = 4;

/** What a frenzy reads from the ProtoMech. */
export interface IFrenzyFacts {
  /** Its working melee weapon or quad melee system. */
  readonly meleeSystem?: 'standard' | 'quad';
  /** It shocks a platoon with its Electric Discharge armor. */
  readonly shocksPlatoon?: true;
}

/** The facts of a frenzy, or undefined when the attacker is no ProtoMech. */
export function frenzyFacts(
  attacker: IUnitGameState,
  target?: IUnitGameState,
): IFrenzyFacts | undefined {
  if (attacker.combatState?.kind !== 'proto') return undefined;
  const { meleeSystem } = attacker.combatState.state;
  const lost = attacker.destroyedEquipment?.some((name) => /melee/i.test(name));
  return {
    ...(meleeSystem && !lost && { meleeSystem }),
    ...(target?.combatState?.kind === 'platoon' &&
      strikesWithDischarge(attacker) && { shocksPlatoon: true }),
  };
}

export function canFrenzy(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  if (!input.frenzy) {
    return blocked('Only a ProtoMech can go into a frenzy', 'AttackerNotProto');
  }
  // ProtoMekPhysicalAttackAction.java:182-185, the bounds of a kick.
  const elevation = physicalElevationRestriction(
    'kick',
    input.elevationContext,
  );
  return elevation
    ? blocked(elevation, 'TargetElevationNotInRange')
    : { allowed: true };
}

/**
 * 4, how both units moved and where they stand; no skill counts, nor does what
 * PhysicalAttackAction.java adds to other melee attacks for the build of
 * either unit (ProtoMekPhysicalAttackAction.java:204-242).
 */
export function calculateFrenzyToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canFrenzy(input);
  if (!restriction.allowed) {
    return {
      baseToHit: FRENZY_BASE_TO_HIT,
      finalToHit: Infinity,
      modifiers: [],
      allowed: false,
      restrictionReason: restriction.reason,
      restrictionReasonCode: restriction.reasonCode,
    };
  }
  const modifiers: IPhysicalModifier[] = [];
  appendCommonModifiers(modifiers, {
    ...input,
    attackerSpotting: undefined,
    attackerHasModularArmor: undefined,
    attackerTripodPilot: undefined,
    targetIsLargeSupport: undefined,
    targetUnitType: undefined,
  });
  appendPilotAdvantageModifiers(modifiers, input);
  appendDarknessPhysicalModifiers(modifiers, input);
  return {
    baseToHit: FRENZY_BASE_TO_HIT,
    finalToHit: modifiers.reduce(
      (sum, { value }) => sum + value,
      FRENZY_BASE_TO_HIT,
    ),
    modifiers,
    allowed: true,
  };
}

/**
 * 1 to 3 points by weight, more with a melee weapon, 1 more from Electric
 * Discharge armor against a platoon, half under water and
 * twice for a Melee Master (ProtoMekPhysicalAttackAction.java:79-117).
 */
export function calculateFrenzyDamage(input: IPhysicalAttackInput): number {
  if (!input.frenzy) return 0;
  const { attackerTonnage: tons } = input;
  const { meleeSystem } = input.frenzy;
  let damage = tons < 6 ? 1 : tons <= 9 ? 2 : 3;
  if (meleeSystem) {
    damage += Math.ceil(tons / 5) * (meleeSystem === 'quad' ? 2 : 1);
  }
  if (input.frenzy.shocksPlatoon) damage += 1;
  // Any water covers a ProtoMech's torso.
  if ((input.attackerWaterDepth ?? 0) > 0) damage = Math.ceil(damage / 2);
  return hasSPA(input.pilotAbilities ?? [], 'melee_master')
    ? damage * 2
    : damage;
}
