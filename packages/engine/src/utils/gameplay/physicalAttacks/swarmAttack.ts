/**
 * The order that attaches a squad to the 'Mech or vehicle in its hex, and the
 * order that lets go (MegaMek 48fcb2f64, Compute.java:6126-6218). MegaMek has
 * both in the weapon phase, as the unit's only attack; here they are melee
 * orders, the first for a squad that fired nothing this turn.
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

/** What a swarm attack reads from the infantry and from its target. */
export interface ISwarmFacts extends IAntiMekFacts {
  /** A conventional platoon, not battle armor. */
  readonly platoon?: true;
  /** A platoon without anti-'Mek gear, whose skill is no better than 8. */
  readonly noAntiMekGear?: true;
  readonly activeTroopers: number;
  readonly magneticClaws: boolean;
  /** Too heavy, or without the hands for it. */
  readonly cannotClimb: boolean;
  readonly swims: boolean;
  readonly targetSwarmed: boolean;
  /** Ground, naval and VTOL vehicles alike (Compute.java:6139). */
  readonly targetVehicle?: true;
  /** A VTOL or WiGE in the air (Compute.java:5984-5987). */
  readonly targetAirborne?: true;
  /** The squad is attached to this target. */
  readonly attachedToTarget: boolean;
}

/** The facts of a swarm attack, or undefined when the attacker is no infantry. */
export function swarmFacts(
  attacker: IUnitGameState,
  target: IUnitGameState,
): ISwarmFacts | undefined {
  const shared = antiMekFacts(attacker, target);
  if (!shared) return undefined;
  const attached = {
    ...shared,
    targetSwarmed: target.swarmedByUnitId !== undefined,
    ...(target.combatState?.kind === 'vehicle'
      ? {
          targetVehicle: true as const,
          targetAirborne:
            (target.combatState.state.altitude ?? 0) > 0
              ? (true as const)
              : undefined,
        }
      : {}),
    attachedToTarget: swarmHostId(attacker) === target.id,
  };
  if (attacker.combatState?.kind === 'platoon') {
    const platoon = attacker.combatState.state;
    return {
      ...attached,
      platoon: true,
      noAntiMekGear: platoon.hasAntiMechTraining ? undefined : true,
      activeTroopers: platoon.survivingTroopers,
      magneticClaws: false,
      // What bars leg attacks bars swarming; very large beasts bar only
      // swarming (TestInfantry.java:678-692, InfantryMount.java:49-53).
      cannotClimb:
        platoon.cannotLegAttack === true ||
        platoon.cannotSwarm === true ||
        platoon.damagePerTrooper === undefined,
      swims: platoon.motion === 'umu',
    };
  }
  if (attacker.combatState?.kind !== 'squad') return undefined;
  const squad = attacker.combatState.state;
  return {
    ...attached,
    activeTroopers: getSurvivingTroopers(squad),
    magneticClaws: squad.hasMagneticClaws === true,
    cannotClimb: squad.cannotClimbLegs === true,
    swims: squad.motion === 'umu',
  };
}

/** A platoon needs 16 troopers, and more than 21 to do well (Compute.java:6188-6197). */
function troopersModifier({ activeTroopers, platoon }: ISwarmFacts): number {
  if (platoon) return activeTroopers >= 22 ? 2 : 5;
  return activeTroopers >= 4 ? 2 : 5;
}

/** Whether a squad or platoon may try to swarm the unit in its own hex now. */
export function canSwarmAttack(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const shared = sharedPhysicalTargetRestriction(input);
  if (!shared.allowed) return shared;
  const facts = input.swarm;
  if (!facts || facts.activeTroopers === 0) {
    return blocked('Only infantry can swarm', 'AttackerNotSquad');
  }
  if (facts.platoon && facts.cannotClimb) {
    return blocked('This platoon cannot swarm', 'SquadCannotClimb');
  }
  if (facts.platoon && facts.activeTroopers < 16) {
    return blocked('Fewer than 16 troopers are left', 'SquadCannotClimb');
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
  if (!knownMekUnitType(input.targetUnitType) && !facts.targetVehicle) {
    return blocked(
      "Swarm attacks require a 'Mech or vehicle target",
      'TargetNotMek',
    );
  }
  if (facts.targetAirborne) {
    return blocked('Airborne units cannot be swarmed', 'TargetAirborne');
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
      value: troopersModifier(facts),
      source: 'other',
    },
    ...antiMekModifiers(input, facts),
  ];
  const add = (name: string, value: number, source: string): void => {
    modifiers.push({ name, value, source });
  };
  if (facts.magneticClaws) add('Magnetic claws', -1, 'other');
  if (facts.targetVehicle) add('Vehicle target', -2, 'target');
  if ((input.targetTonnage ?? 0) > 100) add('Superheavy target', -1, 'target');
  if (input.targetProne) add('Target prone', -2, 'target');
  if (input.targetImmobile) add('Target immobile', -4, 'target');
  // ConvInfantry.java:279-285, as for a leg attack.
  const skill = facts.noAntiMekGear
    ? Math.max(input.pilotingSkill, 8)
    : input.pilotingSkill;
  return {
    baseToHit: skill,
    finalToHit: modifiers.reduce((sum, { value }) => sum + value, skill),
    modifiers,
    allowed: true,
  };
}

/** Only an attached squad can let go of the unit it is on. */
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
