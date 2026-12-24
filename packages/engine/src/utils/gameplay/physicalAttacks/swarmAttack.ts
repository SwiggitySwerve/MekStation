/**
 * The order that attaches a squad to the 'Mech in its hex, and the order that
 * lets go (MegaMek 48fcb2f64, Compute.java:6126-6218). MegaMek has both in the
 * weapon phase, as the unit's only attack; here they are melee orders, the
 * first for a squad that fired nothing this turn. Vehicles cannot be swarmed
 * here.
 */

import type { IUnitGameState } from '@/types/gameplay';

import type { IAntiMekFacts } from './antiMek';
import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

import { getSurvivingTroopers } from '../battlearmor/state';
import { swarmHostId } from '../battlearmor/swarm';
import { antiMekFacts, antiMekModifiers, antiMekRestriction } from './antiMek';
import {
  blocked,
  knownMekUnitType,
  sharedPhysicalTargetRestriction,
} from './restrictionValidationShared';

/** What a swarm attack reads from the squad and from the 'Mech. */
export interface ISwarmFacts extends IAntiMekFacts {
  readonly activeTroopers: number;
  readonly magneticClaws: boolean;
  /** Too heavy, or without the hands for it. */
  readonly cannotClimb: boolean;
  readonly swims: boolean;
  readonly targetSwarmed: boolean;
  /** The squad is attached to this target. */
  readonly attachedToTarget: boolean;
}

/** The facts of a swarm attack, or undefined when the attacker is no squad. */
export function swarmFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): ISwarmFacts | undefined {
  const shared = antiMekFacts(attacker, target);
  if (!shared || attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    ...shared,
    activeTroopers: getSurvivingTroopers(squad),
    magneticClaws: squad.hasMagneticClaws === true,
    cannotClimb: squad.cannotClimbLegs === true,
    swims: squad.motion === 'umu',
    targetSwarmed: target.swarmedByUnitId !== undefined,
    attachedToTarget: swarmHostId(attacker) === target.id,
  };
}

/** Whether a squad may try to swarm the 'Mech in its own hex now. */
export function canSwarmAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  const facts = input.swarm;
  if (!facts || facts.activeTroopers === 0) {
    return blocked('Only battle armor can swarm', 'AttackerNotSquad');
  }
  if (facts.cannotClimb) {
    return blocked(
      'The suits are too heavy, or lack the hands, to swarm',
      'SquadCannotClimb',
    );
  }
  if (facts.swims) {
    return blocked('Swimming squads cannot swarm', 'SquadCannotClimb');
  }
  if (!knownMekUnitType(input.targetUnitType)) {
    return blocked("Swarm attacks require a 'Mech target", 'TargetNotMek');
  }
  if (facts.targetSwarmed) {
    return blocked('Another squad is swarming it', 'TargetSwarming');
  }
  if ((input.weaponsFiredFromArm?.length ?? 0) > 0) {
    return blocked('The squad fired weapons this turn', 'SquadFiredThisTurn');
  }
  return antiMekRestriction(facts);
}

/**
 * The anti-'Mech skill, how many troopers are left, magnetic claws and what
 * the target is and does (Compute.java:6172-6216, ComputeToHit.java:1210-1220).
 */
export function calculateSwarmAttackToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canSwarmAttack(input);
  const facts = input.swarm;
  if (!restriction.allowed || !facts) return refused(input, restriction);
  const modifiers: IPhysicalModifier[] = [
    {
      name: 'Troopers active',
      value: facts.activeTroopers >= 4 ? 2 : 5,
      source: 'other',
    },
    ...antiMekModifiers(input, facts),
  ];
  const add = (name: string, value: number, source: string): void => {
    modifiers.push({ name, value, source });
  };
  if (facts.magneticClaws) add('Magnetic claws', -1, 'other');
  if ((input.targetTonnage ?? 0) > 100) add('Superheavy target', -1, 'target');
  if (input.targetProne) add('Target prone', -2, 'target');
  if (input.targetImmobile) add('Target immobile', -4, 'target');
  return {
    baseToHit: input.pilotingSkill,
    finalToHit: modifiers.reduce(
      (sum, { value }) => sum + value,
      input.pilotingSkill,
    ),
    modifiers,
    allowed: true,
  };
}

/** Only an attached squad can let go of its own 'Mech. */
export function canStopSwarm(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  return input.swarm?.attachedToTarget
    ? { allowed: true }
    : blocked('The squad is not swarming this unit', 'SquadNotSwarming');
}

/** Letting go never fails (StopSwarmAttackHandler.java). */
export function calculateStopSwarmToHit(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult {
  const restriction = canStopSwarm(input);
  if (!restriction.allowed) return refused(input, restriction);
  return {
    baseToHit: 0,
    finalToHit: 0,
    modifiers: [],
    allowed: true,
    automaticHit: true,
    automaticHitReason: 'Letting go',
  };
}

function refused(
  input: IPhysicalAttackInput,
  restriction: IPhysicalAttackRestriction,
): IPhysicalToHitResult {
  return {
    baseToHit: input.pilotingSkill,
    finalToHit: Infinity,
    modifiers: [],
    allowed: false,
    restrictionReason: restriction.reason,
    restrictionReasonCode: restriction.reasonCode,
  };
}
