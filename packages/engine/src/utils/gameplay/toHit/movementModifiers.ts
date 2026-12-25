import {
  MovementType,
  type IAttackerState,
  type ITargetState,
  type IToHitModifierDetail,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { hasAerospaceUnitType } from '../groundToGround';
import { infantryKind } from '../infantry/identity';
import { ATTACKER_MOVEMENT_MODIFIERS, TMM_BRACKETS } from './constants';

export function calculateAttackerMovementModifier(
  movementType: MovementType,
  attacker?: Pick<
    IAttackerState,
    | 'unitType'
    | 'combatStateKind'
    | 'dualCockpitGunner'
    | 'isAirborne'
    | 'skiddedThisTurn'
  >,
): IToHitModifierDetail {
  // MegaMek 48fcb2f64, Compute.java:2791-2794, before the Jumping Jack branch.
  const infantry = attacker && infantryKind(attacker);
  // Safe and over-thrust are not walking or running (Compute.java:2807-2830).
  const flying =
    attacker?.combatStateKind === 'aero' && attacker.isAirborne === true;
  const exempt = infantry || flying;
  // A skid replaces the walk or run number with +3 (Compute.java:2811-2812).
  const skidded = !exempt && attacker?.skiddedThisTurn === true;
  const full = exempt
    ? 0
    : skidded
      ? 3
      : ATTACKER_MOVEMENT_MODIFIERS[movementType];
  // Compute.java:2797-2820.
  const value = attacker?.dualCockpitGunner ? Math.trunc(full / 2) : full;
  return {
    name: 'Attacker Movement',
    value,
    source: 'attacker_movement',
    description: infantry
      ? 'Infantry movement has no attack penalty'
      : flying
        ? 'Flight has no attack penalty'
        : skidded
          ? `Attacker ran and skidded: +${value}`
          : `Attacker ${movementType}: +${value}`,
  };
}

type TargetMovementFacts = Pick<
  ITargetState,
  | 'unitType'
  | 'combatStateKind'
  | 'isAirborne'
  | 'motionType'
  | 'dualCockpitPilot'
>;

/** MegaMek 48fcb2f64, Compute.java:3011-3013 and Aero.java:2900-2902. */
export function usesAerospaceMovement(target: TargetMovementFacts): boolean {
  return target.combatStateKind === undefined
    ? hasAerospaceUnitType(target.unitType)
    : target.combatStateKind === 'aero';
}

// Compute.java:3037-3060,3102-3145 and MoveStep.java:2467-2476,2521-2530.
// A hovering VTOL qualifies at zero distance. WiGE needs a flight move.
function earnsFlightModifier(
  movement: MovementType,
  target: TargetMovementFacts,
): boolean {
  if (target.motionType === GroundMotionType.VTOL) {
    return target.isAirborne === true || movement !== MovementType.Stationary;
  }
  return (
    target.motionType === GroundMotionType.WIGE &&
    target.isAirborne === true &&
    movement !== MovementType.Stationary
  );
}

export function calculateTMM(
  movementType: MovementType,
  hexesMoved: number,
  target?: TargetMovementFacts,
): IToHitModifierDetail {
  const aerospace = target && usesAerospaceMovement(target);
  const flight = target && earnsFlightModifier(movementType, target);
  const jumped = movementType === MovementType.Jump;
  if (
    aerospace ||
    (!flight &&
      !jumped &&
      (movementType === MovementType.Stationary || hexesMoved === 0))
  ) {
    return {
      name: 'Target Movement (TMM)',
      value: 0,
      source: 'target_movement',
      description: aerospace
        ? 'Aerospace targets have no ground movement modifier'
        : 'Target is stationary',
    };
  }

  let tmm =
    TMM_BRACKETS.find((bracket) => {
      return hexesMoved >= bracket.min && hexesMoved <= bracket.max;
    })?.tmm ?? 0;

  if (flight || jumped) {
    tmm += 1;
  }

  // DefensiveMovementModifier.java:70-80, Compute.java:3062-3071.
  const pilot = target?.dualCockpitPilot && !jumped && hexesMoved > 0;
  if (pilot) tmm += 1;

  return {
    name: 'Target Movement (TMM)',
    value: tmm,
    source: 'target_movement',
    description: `Target moved ${hexesMoved} hexes${flight ? ' (flight)' : jumped ? ' (jumped)' : pilot ? ' (dual cockpit)' : ''}: +${tmm}`,
  };
}

export function calculateTargetEvasionModifier(
  isEvading: boolean | undefined,
  isProne: boolean,
  evasionBonus?: number,
): IToHitModifierDetail | null {
  if (isEvading !== true || isProne) return null;

  const bonus =
    evasionBonus === undefined
      ? 1
      : Number.isFinite(evasionBonus)
        ? Math.min(3, Math.max(0, Math.trunc(evasionBonus)))
        : 0;
  if (bonus <= 0) return null;

  return {
    name: 'Target Evasion',
    value: bonus,
    source: 'target_movement',
    description: `Target is evading: +${bonus}`,
  };
}

/** +2 against a unit that skidded this turn (Compute.java:3074-3076). */
export function calculateTargetSkiddedModifier(
  skiddedThisTurn: boolean | undefined,
): IToHitModifierDetail | null {
  if (skiddedThisTurn !== true) return null;

  return {
    name: 'Target Skidded',
    value: 2,
    source: 'target_movement',
    description: 'Target skidded this turn: +2',
  };
}

export function calculateTargetSprintedModifier(
  sprintedThisTurn: boolean | undefined,
): IToHitModifierDetail | null {
  if (sprintedThisTurn !== true) return null;

  return {
    name: 'Target Sprinted',
    value: -1,
    source: 'target_movement',
    description: 'Target sprinted this turn: -1',
  };
}
