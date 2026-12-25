/**
 * General Ability Modifiers
 * Blood Stalker, Multi-Tasker, Jumping/Hopping Jack, Dodge, Melee Specialist,
 * Tactical Genius, Iron Man, Hot Dog, Cluster Hitter, and related abilities.
 */

import type { IToHitModifierDetail } from '@/types/gameplay';

import { hasRepresentedActiveDNI } from '@/lib/spa/neuralInterface';
import { MovementType } from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';

import { hasSPA } from './canonicalize';

function isMekTargetUnitType(unitType?: string): boolean {
  if (!unitType) return true;

  const normalized = unitType.replace(/[\s_-]/g, '').toLowerCase();
  return (
    normalized === 'battlemech' ||
    normalized === 'omnimech' ||
    normalized === 'industrialmech'
  );
}

function isMekOrProtoMekUnitType(unitType?: string): boolean {
  if (!unitType) return true;

  const normalized = unitType.replace(/[\s_-]/g, '').toLowerCase();
  return (
    normalized === 'battlemech' ||
    normalized === 'omnimech' ||
    normalized === 'industrialmech' ||
    normalized === 'protomech'
  );
}

/**
 * Blood Stalker: -1 vs designated target, +2 vs all others.
 */
export function calculateBloodStalkerModifier(
  abilities: readonly string[],
  targetId?: string,
  designatedTargetId?: string,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'blood_stalker')) return null;
  if (!targetId || !designatedTargetId) return null;

  const isDesignated = targetId === designatedTargetId;
  return {
    name: 'Blood Stalker',
    value: isDesignated ? -1 : 2,
    source: 'spa',
    description: isDesignated
      ? 'Blood Stalker (designated target): -1'
      : 'Blood Stalker (non-designated target): +2',
  };
}

/**
 * Multi-Tasker: -1 to secondary target penalty.
 */
export function calculateMultiTaskerModifier(
  abilities: readonly string[],
  isSecondaryTarget?: boolean,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'multi_tasker')) return null;
  if (!isSecondaryTarget) return null;

  return {
    name: 'Multi-Tasker',
    value: -1,
    source: 'spa',
    description: 'Multi-Tasker: -1 secondary target penalty',
  };
}

/**
 * Cluster Hitter: +1 column shift on cluster hit table.
 * This doesn't return a to-hit modifier — it's a damage modifier.
 * Used when resolving cluster weapon hits.
 */
export function getClusterHitterBonus(abilities: readonly string[]): number {
  return hasSPA(abilities, 'cluster_hitter') ? 1 : 0;
}

/**
 * Jumping Jack reduces jump attack modifier from +3 to +1.
 * Hopping Jack reduces jump attack modifier from +3 to +2.
 */
export function calculateJumpingJackModifier(
  abilities: readonly string[],
  movementType: MovementType,
): IToHitModifierDetail | null {
  if (movementType !== MovementType.Jump) return null;

  if (hasSPA(abilities, 'jumping_jack')) {
    return {
      name: 'Jumping Jack',
      value: -2,
      source: 'spa',
      description: 'Jumping Jack: jump modifier reduced to +1 (instead of +3)',
    };
  }

  if (hasSPA(abilities, 'hopping_jack')) {
    return {
      name: 'Hopping Jack',
      value: -1,
      source: 'spa',
      description: 'Hopping Jack: jump modifier reduced to +2 (instead of +3)',
    };
  }

  return null;
}

/**
 * Dodge Maneuver: +2 to physical attacks on a 'Mech that is dodging, never to
 * weapon fire (Compute.java:2907-2910, MegaMek 48fcb2f64a1b).
 */
export function calculateDodgeManeuverModifier(
  targetAbilities: readonly string[],
  isDodging?: boolean,
  targetUnitType?: string,
): IToHitModifierDetail | null {
  if (!hasSPA(targetAbilities, 'dodge_maneuver')) return null;
  if (!isDodging) return null;
  if (!isMekTargetUnitType(targetUnitType)) return null;

  return {
    name: 'Dodge Maneuver',
    value: 2,
    source: 'spa',
    description: 'Dodge Maneuver: target is dodging (+2)',
  };
}

function hasAnyTerrain(
  terrainFeatures: readonly ITerrainFeature[],
  types: readonly TerrainType[],
): boolean {
  return terrainFeatures.some((feature) => types.includes(feature.type));
}

/**
 * Terrain Master defensive gunnery variants.
 */
export function calculateTerrainMasterDefensiveToHitModifier(
  targetAbilities: readonly string[],
  targetMovementType: MovementType,
  targetTerrainFeatures: readonly ITerrainFeature[],
): IToHitModifierDetail | null {
  if (
    hasSPA(targetAbilities, 'tm_forest_ranger') &&
    targetMovementType === MovementType.Walk &&
    hasAnyTerrain(targetTerrainFeatures, [
      TerrainType.LightWoods,
      TerrainType.HeavyWoods,
    ])
  ) {
    return {
      name: 'Forest Ranger',
      value: 1,
      source: 'spa',
      description:
        'Terrain Master: Forest Ranger: walking target in woods (+1)',
    };
  }

  if (
    hasSPA(targetAbilities, 'tm_swamp_beast') &&
    movementModeForPath(targetMovementType) === 'run' &&
    hasAnyTerrain(targetTerrainFeatures, [TerrainType.Mud, TerrainType.Swamp])
  ) {
    return {
      name: 'Swamp Beast',
      value: 1,
      source: 'spa',
      description:
        'Terrain Master: Swamp Beast: running target in mud/swamp (+1)',
    };
  }

  return null;
}

/**
 * Shaky Stick: +1 enemy to-hit for airborne targets attacked from the ground.
 */
export function calculateShakyStickModifier(
  targetAbilities: readonly string[],
  targetIsAirborne?: boolean,
  attackerIsAirborne?: boolean,
): IToHitModifierDetail | null {
  if (!hasSPA(targetAbilities, 'shaky_stick')) return null;
  if (targetIsAirborne !== true) return null;
  if (attackerIsAirborne === true) return null;

  return {
    name: 'Shaky Stick',
    value: 1,
    source: 'spa',
    description: 'Shaky Stick: airborne target attacked from ground (+1)',
  };
}

/**
 * Neural interfaces grant ranged attack target-number modifiers while active.
 */
export function calculateVdniRangedToHitModifier(
  abilities: readonly string[],
  neuralInterfaceActive = true,
): IToHitModifierDetail | null {
  if (!hasRepresentedActiveDNI(abilities, neuralInterfaceActive)) return null;
  if (hasSPA(abilities, 'proto_dni')) {
    return {
      name: 'Prototype DNI',
      value: -2,
      source: 'spa',
      description: 'Prototype DNI: -2 ranged attack to-hit',
    };
  }
  if (!hasSPA(abilities, 'vdni') && !hasSPA(abilities, 'bvdni')) return null;

  return {
    name: 'VDNI',
    value: -1,
    source: 'spa',
    description: 'VDNI/BVDNI: -1 ranged attack to-hit',
  };
}

/**
 * Sensory implants: -1 for a platoon with a laser or multi-modal implant, or
 * for anyone with a multi-modal one and an active direct neural interface;
 * they never stack (ComputeAttackerToHitMods.java:474-510).
 */
export function calculateSensoryImplantModifier(
  abilities: readonly string[],
  conventionalInfantry: boolean,
  neuralInterfaceActive = true,
): IToHitModifierDetail | null {
  const laser = conventionalInfantry && hasSPA(abilities, 'cyber_imp_laser');
  if (
    !laser &&
    !hasSPA(abilities, 'mm_implants') &&
    !hasSPA(abilities, 'enh_mm_implants')
  ) {
    return null;
  }
  if (
    !conventionalInfantry &&
    !hasRepresentedActiveDNI(abilities, neuralInterfaceActive)
  ) {
    return null;
  }

  return {
    name: 'Sensory implants',
    value: -1,
    source: 'spa',
    description: 'Sensory implants: -1 ranged attack to-hit',
  };
}

interface INeuralInterfacePilotingModifier {
  readonly name: 'Prototype DNI' | 'VDNI';
  readonly value: number;
}

/**
 * Melee Specialist: -1 to-hit for physical attacks.
 */
export function calculateMeleeSpecialistModifier(
  abilities: readonly string[],
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'melee_specialist')) return null;

  return {
    name: 'Melee Specialist',
    value: -1,
    source: 'spa',
    description: 'Melee Specialist: -1 physical attack',
  };
}

/**
 * Terrain Master: Frogman: -1 to physical to-hit in depth-2+ water.
 */
export function calculateFrogmanPhysicalToHitModifier(
  abilities: readonly string[],
  attackerWaterDepth?: number,
  attackerUnitType?: string,
): IToHitModifierDetail | null {
  if (!hasSPA(abilities, 'tm_frogman')) return null;
  if (!isMekOrProtoMekUnitType(attackerUnitType)) return null;
  if ((attackerWaterDepth ?? 0) <= 1) return null;

  return {
    name: 'Frogman',
    value: -1,
    source: 'spa',
    description: 'Frogman: -1 physical attack to-hit in depth-2+ water',
  };
}

/**
 * Terrain Master: Frogman: -1 to entering depth-2+ water PSRs.
 */
export function getFrogmanWaterPSRModifier(
  abilities: readonly string[],
  waterDepth?: number,
  unitType?: string,
): number {
  if (!hasSPA(abilities, 'tm_frogman')) return 0;
  if (!isMekOrProtoMekUnitType(unitType)) return 0;
  if ((waterDepth ?? 0) <= 1) return 0;

  return -1;
}

/**
 * Terrain Master: Mountaineer: -1 to entering-rubble PSRs.
 */
export function getMountaineerRubblePSRModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'tm_mountaineer') ? -1 : 0;
}

/**
 * Terrain Master: Swamp Beast: -1 to avoid-bog-down PSRs.
 */
export function getSwampBeastBogDownPSRModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'tm_swamp_beast') ? -1 : 0;
}

/**
 * Melee Specialist: +1 physical attack damage bonus.
 * Not a to-hit modifier -- returns a damage bonus.
 */
export function getMeleeSpecialistDamageBonus(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'melee_specialist') ? 1 : 0;
}

/**
 * Melee Master grants an additional physical attack, not flat damage.
 */
export function getMeleeMasterDamageBonus(
  _abilities: readonly string[],
): number {
  return 0;
}

interface IHeavyLifterGroundObjectCapacityInput {
  readonly unitTonnage: number;
  readonly abilities?: readonly string[];
  readonly leftHandAvailable?: boolean;
  readonly rightHandAvailable?: boolean;
  readonly tsmPickupModifier?: number;
}

interface IHeavyLifterGroundObjectCapacityCheckInput extends IHeavyLifterGroundObjectCapacityInput {
  readonly objectTonnage: number;
}

interface IHeavyLifterGroundObjectCapacityCheckResult {
  readonly allowed: boolean;
  readonly objectTonnage: number;
  readonly capacityTonnage: number;
  readonly capacityMarginTonnage: number;
}

/**
 * Heavy Lifter multiplies ground-object lift capacity by 1.5.
 */
export function getHeavyLifterGroundObjectLiftMultiplier(
  abilities: readonly string[] = [],
): number {
  return hasSPA(abilities, 'hvy_lifter') ? 1.5 : 1;
}

/**
 * MegaMek's MekWithArms lift capacity is 5% of tonnage per available hand,
 * then Heavy Lifter and active TSM pickup modifiers multiply that base.
 */
export function calculateGroundObjectLiftCapacity({
  unitTonnage,
  abilities = [],
  leftHandAvailable = true,
  rightHandAvailable = true,
  tsmPickupModifier = 1,
}: IHeavyLifterGroundObjectCapacityInput): number {
  const availableHandCount =
    (leftHandAvailable ? 1 : 0) + (rightHandAvailable ? 1 : 0);
  if (unitTonnage <= 0 || availableHandCount === 0) return 0;

  return (
    unitTonnage *
    availableHandCount *
    0.05 *
    getHeavyLifterGroundObjectLiftMultiplier(abilities) *
    Math.max(0, tsmPickupModifier)
  );
}

/**
 * Represented carry/throw object capacity gate. This only checks whether a
 * ground-object payload is within lift capacity; it does not model action
 * declaration, carried-object state, throw range, or thrown-object damage.
 */
export function checkGroundObjectLiftCapacity({
  objectTonnage,
  ...capacityInput
}: IHeavyLifterGroundObjectCapacityCheckInput): IHeavyLifterGroundObjectCapacityCheckResult {
  const normalizedObjectTonnage =
    Number.isFinite(objectTonnage) && objectTonnage > 0 ? objectTonnage : 0;
  const capacityTonnage = calculateGroundObjectLiftCapacity(capacityInput);

  return {
    allowed:
      normalizedObjectTonnage > 0 && normalizedObjectTonnage <= capacityTonnage,
    objectTonnage: normalizedObjectTonnage,
    capacityTonnage,
    capacityMarginTonnage: capacityTonnage - normalizedObjectTonnage,
  };
}

/**
 * Maneuvering Ace: -1 to the movement-before-skid PSR modifier.
 */
export function getManeuveringAceSkidModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'maneuvering_ace') ? -1 : 0;
}

/**
 * Maneuvering Ace: -1 to represented out-of-control control rolls.
 */
export function getManeuveringAceOutOfControlModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'maneuvering_ace') ? -1 : 0;
}

/**
 * Maneuvering Ace: -1 to flanking-and-turning side-slip checks.
 */
export function getManeuveringAceFlankingTurningModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'maneuvering_ace') ? -1 : 0;
}

/**
 * Animal Mimicry: QuadMeks receive -1 on piloting rolls.
 */
export function getAnimalMimicryPSRModifier(
  abilities: readonly string[],
  isQuadMek: boolean,
): number {
  return isQuadMek && hasSPA(abilities, 'animal_mimic') ? -1 : 0;
}

/**
 * Active neural interfaces grant BattleMech piloting-roll modifiers.
 */
export function calculateNeuralInterfacePilotingModifier(
  abilities: readonly string[],
  unitType?: string,
  neuralInterfaceActive = true,
): INeuralInterfacePilotingModifier | null {
  if (!hasRepresentedActiveDNI(abilities, neuralInterfaceActive)) return null;
  if (!isMekTargetUnitType(unitType)) return null;
  if (hasSPA(abilities, 'proto_dni')) {
    return { name: 'Prototype DNI', value: -3 };
  }
  return drivesWithVdni(abilities, neuralInterfaceActive)
    ? { name: 'VDNI', value: -1 }
    : null;
}

/**
 * A working VDNI helps to pilot or drive; a buffered one does not
 * (Tank.java:1517-1525).
 */
export function drivesWithVdni(
  abilities: readonly string[],
  neuralInterfaceActive = true,
): boolean {
  return (
    hasRepresentedActiveDNI(abilities, neuralInterfaceActive) &&
    hasSPA(abilities, 'vdni') &&
    !hasSPA(abilities, 'bvdni')
  );
}

/**
 * Legacy numeric wrapper for callers that only need the PSR modifier value.
 */
export function getVdniPilotingModifier(
  abilities: readonly string[],
  unitType?: string,
  neuralInterfaceActive = true,
): number {
  return (
    calculateNeuralInterfacePilotingModifier(
      abilities,
      unitType,
      neuralInterfaceActive,
    )?.value ?? 0
  );
}

/**
 * Tactical Genius is an initiative reroll gate, not a flat initiative bonus.
 */
export function getTacticalGeniusBonus(_abilities: readonly string[]): number {
  return 0;
}

/**
 * MegaMek uses Pain Resistance for consciousness/wake-up rolls and
 * ammunition-explosion pilot damage, not ranged to-hit wound relief.
 */
export function getEffectiveWounds(
  _abilities: readonly string[],
  pilotWounds: number,
): number {
  return pilotWounds;
}

/**
 * MegaMek Iron Man reduces ammunition-explosion pilot damage only.
 */
export function getIronManModifier(_abilities: readonly string[]): number {
  return 0;
}

/**
 * Hot Dog: -1 to heat check target numbers.
 */
export function getHotDogHeatTargetNumberModifier(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'hot_dog') ? -1 : 0;
}

/**
 * Some Like It Hot: reduce heat-induced to-hit penalties by 1.
 */
export function getSomeLikeItHotHeatPenaltyReduction(
  abilities: readonly string[],
): number {
  return hasSPA(abilities, 'some_like_it_hot') ||
    hasSPA(abilities, 'some-like-it-hot')
    ? 1
    : 0;
}
