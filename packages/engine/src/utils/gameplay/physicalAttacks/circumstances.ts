import type { IUnitGameState } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import type { IPhysicalAttackInput } from './types';

import { hasDedicatedPilot, hasDualCockpitGunner } from '../crewSeats';
import { determineArc } from '../firingArcs';
import { isDrivingQuadVee } from '../movement/quadVee';
import { shieldPunchBonus } from '../shields';
import {
  calculateDodgeManeuverModifier,
  calculateJumpingJackModifier,
} from '../spaModifiers/abilityModifiers';
import { unitAbilityIds } from '../spaModifiers/canonicalize';
import {
  calculateAttackerMovementModifier,
  calculateTargetSkiddedModifier,
  calculateTargetSprintedModifier,
  calculateTMM,
} from '../toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '../toHit/stateHydration';
import { vehicleSixSideClass } from '../vehicleSixSides';
import { attackerTorsoArcTo } from '../weaponMountFiringArc';
import { frenzyFacts } from './frenzy';
import { gasAttackFacts } from './gasAttack';
import { isMuleKick } from './kickLeg';
import { legAttackFacts } from './legAttack';
import { swarmFacts } from './swarmAttack';
import { normalizedLamConversionMode } from './unitState';

/**
 * How both units moved this turn and how the target stands, for every number a
 * melee attack is shown or rolled with. Movement counts as it does for weapons
 * (Compute.java:2779-2832, 2990-3085, MegaMek 48fcb2f64).
 */
export function physicalAttackCircumstances(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined | null,
  targetTerrainFeatures: readonly ITerrainFeature[] = [],
): Pick<
  IPhysicalAttackInput,
  | 'attackerMovementModifier'
  | 'attackerSprinted'
  | 'targetMovementModifier'
  | 'targetProne'
  | 'targetImmobile'
  | 'targetDodgeModifier'
  | 'targetIsAirborne'
  | 'attackerHasModularArmor'
  | 'attackerTripodPilot'
  | 'targetIsLarge'
  | 'targetIsLargeSupport'
  | 'shieldPunchBonus'
  | 'attackerCriticalSlots'
  | 'targetCriticalSlots'
  | 'targetArcFromTorso'
  | 'targetArcFromFeet'
  | 'attackerIsTripod'
  | 'attackerOutOfMekMode'
  | 'targetIsDrivingQuadVee'
  | 'muleKick'
  | 'legAttack'
  | 'gasAttack'
  | 'swarm'
  | 'frenzy'
> {
  const attackerMovementModifier =
    calculateAttackerMovementModifier(attacker.movementThisTurn, {
      unitType: attacker.unitType,
      combatStateKind: attacker.combatState?.kind,
      dualCockpitGunner: hasDualCockpitGunner(attacker),
      skiddedThisTurn: attacker.skiddedThisTurn,
    }).value +
    (calculateJumpingJackModifier(
      attacker.abilities ?? [],
      attacker.movementThisTurn,
    )?.value ?? 0);
  const attackerHasModularArmor = hasWorkingModularArmor(attacker);
  const own = {
    attackerMovementModifier,
    attackerSprinted: attacker.sprintedThisTurn,
    attackerHasModularArmor,
    ...(attacker.isTripod &&
      hasDedicatedPilot(attacker) && { attackerTripodPilot: true }),
    attackerCriticalSlots: attacker.criticalSlotManifest,
    shieldPunchBonus: shieldPunchBonus(attacker),
    ...((isDrivingQuadVee(attacker) ||
      normalizedLamConversionMode(attacker.conversionMode) === 'fighter') && {
      attackerOutOfMekMode: true,
    }),
  };
  if (!target) return own;

  // A flyer landed on a roof or bridge earns no flight modifier.
  const facts = buildWeaponAttackTargetToHitState(target, false, [], {
    terrainFeatures: targetTerrainFeatures,
  });
  const legAttack = legAttackFacts(attacker, target);
  const gasAttack = gasAttackFacts(attacker, target);
  const targetArcFromTorso = attackerTorsoArcTo(attacker, target.position);
  // The legs' facing, not the torso's (KickAttackAction.java:256-273).
  const legsArc = determineArc(
    {
      unitId: attacker.id,
      coord: attacker.position,
      facing: attacker.facing,
      prone: false,
    },
    target.position,
  ).arc;
  const swarm = swarmFacts(attacker, target);
  const frenzy = frenzyFacts(attacker, target);
  return {
    ...own,
    targetCriticalSlots: target.criticalSlotManifest,
    ...(legAttack && { legAttack }),
    ...(gasAttack && { gasAttack }),
    ...(target.combatState?.kind === 'vehicle' &&
      vehicleSixSideClass(target.combatState.state.armor, target.unitType) ===
        'large_support' && { targetIsLargeSupport: true }),
    ...(facts.largeTarget && { targetIsLarge: true }),
    ...(isDrivingQuadVee(target) && { targetIsDrivingQuadVee: true }),
    ...(swarm && { swarm }),
    ...(frenzy && { frenzy }),
    targetArcFromTorso,
    // A tripod kicks where its torso faces (KickAttackAction.java:256).
    targetArcFromFeet: attacker.isTripod ? targetArcFromTorso : legsArc,
    attackerIsTripod: attacker.isTripod,
    muleKick: isMuleKick(attacker, target),
    targetMovementModifier:
      calculateTMM(facts.movementType, facts.hexesMoved, facts).value +
      (calculateTargetSprintedModifier(facts.sprintedThisTurn)?.value ?? 0) +
      (calculateTargetSkiddedModifier(facts.skiddedThisTurn)?.value ?? 0),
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
