import { FiringArc, type IUnitGameState } from '@/types/gameplay';

import type { IPhysicalAttackInput } from './types';

import { determineArc } from '../firingArcs';
import {
  calculateDodgeManeuverModifier,
  calculateJumpingJackModifier,
} from '../spaModifiers/abilityModifiers';
import { unitAbilityIds } from '../spaModifiers/canonicalize';
import {
  calculateAttackerMovementModifier,
  calculateTargetSprintedModifier,
  calculateTMM,
} from '../toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '../toHit/stateHydration';
import { vehicleSixSideClass } from '../vehicleSixSides';
import { attackerTorsoArcTo } from '../weaponMountFiringArc';
import { gasAttackFacts } from './gasAttack';
import { legAttackFacts } from './legAttack';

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
  | 'targetDodgeModifier'
  | 'targetIsAirborne'
  | 'attackerHasModularArmor'
  | 'targetIsLargeSupport'
  | 'attackerCriticalSlots'
  | 'targetArcFromTorso'
  | 'muleKick'
  | 'legAttack'
  | 'gasAttack'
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
  const attackerHasModularArmor = hasWorkingModularArmor(attacker);
  const own = {
    attackerMovementModifier,
    attackerHasModularArmor,
    attackerCriticalSlots: attacker.criticalSlotManifest,
  };
  if (!target) return own;

  const facts = buildWeaponAttackTargetToHitState(target, false);
  const legAttack = legAttackFacts(attacker, target);
  const gasAttack = gasAttackFacts(attacker, target);
  return {
    ...own,
    ...(legAttack && { legAttack }),
    ...(gasAttack && { gasAttack }),
    ...(target.combatState?.kind === 'vehicle' &&
      vehicleSixSideClass(target.combatState.state.armor, target.unitType) ===
        'large_support' && { targetIsLargeSupport: true }),
    targetArcFromTorso: attackerTorsoArcTo(attacker, target.position),
    // The legs' facing, not the torso's (KickAttackAction.java:269-273).
    muleKick:
      attacker.isQuad === true &&
      determineArc(
        {
          unitId: attacker.id,
          coord: attacker.position,
          facing: attacker.facing,
          prone: false,
        },
        target.position,
      ).arc === FiringArc.Rear,
    targetMovementModifier:
      calculateTMM(facts.movementType, facts.hexesMoved, facts).value +
      (calculateTargetSprintedModifier(facts.sprintedThisTurn)?.value ?? 0),
    targetProne: facts.prone,
    targetImmobile: facts.immobile,
    targetDodgeModifier: calculateDodgeManeuverModifier(
      unitAbilityIds(target),
      target.isDodging,
      target.unitType,
    )?.value,
    // A fighter's flight is recorded in its aerospace state.
    targetIsAirborne:
      target.isAirborne === true ||
      (target.combatState?.kind === 'aero' &&
        target.combatState.state.airborneState === 'airborne'),
  };
}

/** An undestroyed mount in a location that is still there (Entity.java:14919). */
function hasWorkingModularArmor(unit: IUnitGameState): boolean {
  return Object.entries(unit.criticalSlotManifest ?? {}).some(
    ([location, slots]) =>
      !unit.destroyedLocations?.includes(location) &&
      slots.some(
        (slot) =>
          !slot.destroyed &&
          !slot.missing &&
          /modular\s*armor/i.test(slot.componentName),
      ),
  );
}
