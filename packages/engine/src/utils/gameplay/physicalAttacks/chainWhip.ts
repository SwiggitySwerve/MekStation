/**
 * A chain whip that hits a 'Mech's leg may snare it: on a second 2d6 that
 * meets the attack number, 2 easier with active TSM, the target rolls to stay
 * up at +3 (TWGameManager.java:14642-14697). A hit on a biped's arm or a limb of
 * a ProtoMech may grapple it instead (14663-14723), with no optional rule asked; the grip is rolled
 * for again at the end of each later physical attack phase (17773-17831).
 */
import type {
  CombatLocation,
  IDamageAppliedPayload,
  IGameEvent,
  IGameState,
  IPhysicalAttackResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { getWeightClass, MECH_WEIGHT_CLASSES } from '@/types/enums/WeightClass';
import { GameEventType } from '@/types/gameplay';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import type { D6Roller } from '../diceTypes';
import type { IPhysicalAttackInput, IPhysicalAttackResult } from './types';

import { type ChainWhipArm, chainWhipPartnerId } from '../chainWhipHold';
import { armShields, shieldCapacity } from '../shields';
import { getUnitOperability } from '../unitOperability';
import { grappleToHitNumber } from './toHitSpecial';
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
  // Industrial TSM does not count here (TWGameManager.java:14678).
  const bonus = attackerHasActiveTsm(attack) ? 2 : 0;
  return d6Roller() + d6Roller() >= result.toHitNumber - bonus;
}

const PROTO_LIMBS: Partial<Record<string, ICaughtLimb>> = {
  [ProtoLocation.LEFT_ARM]: { targetArm: 'left' },
  [ProtoLocation.RIGHT_ARM]: { targetArm: 'right' },
  [ProtoLocation.LEGS]: {},
  [ProtoLocation.FRONT_LEGS]: {},
  [ProtoLocation.REAR_LEGS]: {},
};

interface ICaughtLimb {
  readonly targetArm?: ChainWhipArm;
}

/** The limb of the target the whip can hold: struck, and still on. */
function caughtLimb(
  location: CombatLocation | undefined,
  target: IUnitGameState,
  blow: readonly IGameEvent[],
): ICaughtLimb | undefined {
  if (target.combatState?.kind === 'proto') {
    // Only its own hit table knows where a ProtoMech was struck.
    const struck = blow.find(
      ({ type, payload }) =>
        type === GameEventType.DamageApplied &&
        (payload as IDamageAppliedPayload).unitId === target.id,
    )?.payload as IDamageAppliedPayload | undefined;
    return struck && !struck.locationDestroyed
      ? PROTO_LIMBS[struck.location]
      : undefined;
  }
  if (
    (location !== 'left_arm' && location !== 'right_arm') ||
    target.isQuad ||
    target.combatState !== undefined ||
    target.destroyedLocations.includes(location) ||
    armShields(target).some(
      (shield) => shield.arm === location && shieldCapacity(target, shield) > 0,
    )
  )
    return undefined;
  return { targetArm: location === 'left_arm' ? 'left' : 'right' };
}

/**
 * The grapple a hit on a limb rolls for, or nothing: an arm must be left
 * standing without a working shield, and neither unit already grappled
 * (TWGameManager.java:14663-14680, 15063). `target` is the unit as the hit's
 * damage left it, `blow` the events of the hit.
 */
export function rollChainWhipGrapple(
  attack: IPhysicalAttackInput,
  result: Pick<IPhysicalAttackResult, 'hit' | 'hitLocation'>,
  attacker: IUnitGameState,
  target: IUnitGameState,
  blow: readonly IGameEvent[],
  d6Roller: D6Roller,
): IPhysicalAttackResolvedPayload | undefined {
  const limb = caughtLimb(result.hitLocation, target, blow);
  if (
    attack.attackType !== 'chain-whip' ||
    !result.hit ||
    !limb ||
    !getUnitOperability(target).onField ||
    !getUnitOperability(attacker).onField ||
    attacker.grappledUnitId !== undefined ||
    target.grappledUnitId !== undefined
  )
    return undefined;
  // The whip's arm grips (TWGameManager.java:14707-14722).
  return grappleRoll(
    attack,
    {
      attackerArm:
        attack.limb === 'leftArm' || attack.arm === 'left' ? 'left' : 'right',
      ...limb,
    },
    d6Roller,
  );
}

/**
 * The holder of each grip that must roll to keep it: every one not made this
 * round (TWGameManager.java:17773-17778). MegaMek stops at the first grip that
 * holds, leaving the rest unrolled; here each rolls.
 */
export function chainWhipGripsToCheck(
  state: IGameState,
): readonly IUnitGameState[] {
  return Object.values(state.units).filter(
    (unit) =>
      chainWhipPartnerId(unit) !== undefined &&
      unit.isGrappleAttacker === true &&
      unit.grappledThisRound !== true,
  );
}

/** `attack` is the holder's grapple on the unit it holds, as things stand. */
export function rollChainWhipHold(
  attack: IPhysicalAttackInput,
  holder: IUnitGameState,
  held: IUnitGameState,
  d6Roller: D6Roller,
): IPhysicalAttackResolvedPayload {
  return grappleRoll(
    attack,
    {
      attackerArm: holder.grappleSide === 'left' ? 'left' : 'right',
      ...((held.grappleSide === 'left' || held.grappleSide === 'right') && {
        targetArm: held.grappleSide,
      }),
      check: 'hold',
    },
    d6Roller,
  );
}

/** A 'Mech's weight class by number, light 1 to assault 4. */
function weightClass(tonnage: number | undefined): number | undefined {
  return tonnage === undefined
    ? undefined
    : MECH_WEIGHT_CLASSES.indexOf(getWeightClass(tonnage));
}

function grappleRoll(
  attack: IPhysicalAttackInput,
  grip: {
    readonly attackerArm: ChainWhipArm;
    readonly targetArm?: ChainWhipArm;
    readonly check?: 'hold';
  },
  d6Roller: D6Roller,
): IPhysicalAttackResolvedPayload {
  const { finalToHit } = grappleToHitNumber({
    ...attack,
    attackType: 'grapple',
    grappleSide: grip.attackerArm,
    attackerWeightClass: weightClass(attack.attackerTonnage),
    targetWeightClass: weightClass(attack.targetTonnage),
  });
  const roll = d6Roller() + d6Roller();
  return {
    attackerId: attack.attackerId ?? '',
    targetId: attack.targetId ?? '',
    attackType: 'grapple',
    roll,
    toHitNumber: finalToHit,
    hit: roll >= finalToHit,
    chainWhipGrapple: grip,
  };
}
