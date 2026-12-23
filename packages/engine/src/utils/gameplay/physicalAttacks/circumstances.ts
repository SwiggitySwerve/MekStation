import type { IUnitGameState } from '@/types/gameplay';

import type { IPhysicalAttackInput } from './types';

import { calculateJumpingJackModifier } from '../spaModifiers/abilityModifiers';
import {
  calculateAttackerMovementModifier,
  calculateTargetSprintedModifier,
  calculateTMM,
} from '../toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '../toHit/stateHydration';

/**
 * How both units moved this turn and how the target stands, for every number a
 * melee attack is shown or rolled with. Movement counts as it does for weapons
 * (Compute.java:2779-2832, 2990-3085, MegaMek 48fcb2f64).
 */
export function physicalAttackCircumstances(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined | null,
): Pick<
  IPhysicalAttackInput,
  | 'attackerMovementModifier'
  | 'targetMovementModifier'
  | 'targetProne'
  | 'targetImmobile'
  | 'targetIsAirborne'
> {
  const attackerMovementModifier =
    calculateAttackerMovementModifier(attacker.movementThisTurn, {
      unitType: attacker.unitType,
      combatStateKind: attacker.combatState?.kind,
    }).value +
    (calculateJumpingJackModifier(
      attacker.abilities ?? [],
      attacker.movementThisTurn,
    )?.value ?? 0);
  if (!target) return { attackerMovementModifier };

  const facts = buildWeaponAttackTargetToHitState(target, false);
  return {
    attackerMovementModifier,
    targetMovementModifier:
      calculateTMM(facts.movementType, facts.hexesMoved, facts).value +
      (calculateTargetSprintedModifier(facts.sprintedThisTurn)?.value ?? 0),
    targetProne: facts.prone,
    targetImmobile: facts.immobile,
    // A fighter's flight is recorded in its aerospace state.
    targetIsAirborne:
      target.isAirborne === true ||
      (target.combatState?.kind === 'aero' &&
        target.combatState.state.airborneState === 'airborne'),
  };
}
