import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { usesCoreImmobileCharge } from '@/utils/gameplay/coreRules';
import {
  calculateEnvironmentalSpecialistPhysicalToHitModifier,
  calculateNightPhysicalModifiers,
} from '@/utils/gameplay/environmentalModifiers';
import {
  getBattleFistPunchToHitModifier,
  hasOverheadArms,
} from '@/utils/gameplay/quirkModifiers';
import {
  calculateFrogmanPhysicalToHitModifier,
  calculateMeleeSpecialistModifier,
} from '@/utils/gameplay/spaModifiers';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';
import { calculateTargetEvasionModifier } from '@/utils/gameplay/toHit/movementModifiers';

import type {
  IPhysicalAttackInput,
  IPhysicalModifier,
  IPhysicalToHitResult,
  PhysicalAttackType,
} from './types';

import {
  LOWER_ARM_PUNCH_MODIFIER,
  TSM_ACTIVATION_HEAT,
  UPPER_ARM_PUNCH_MODIFIER,
} from './constants';
import { selectedArmActuatorDown } from './restrictionLimbValidationHelpers';
import { meleeWeaponIsArmMounted } from './restrictionMeleeWeaponValidationHelpers';
import { legacyOrMekUnitType } from './restrictionValidationShared';
import { appendBuildModifiers } from './toHitBuildModifiers';

export const AUTOMATIC_SUCCESS_TO_HIT = 0;
const GUN_EMPLACEMENT_AUTOMATIC_HIT_REASON =
  'Targeting adjacent gun emplacement.';
export const THRASH_AUTOMATIC_HIT_REASON = 'Thrash attacks always hit.';
const PLAYTEST_3_OPTIONAL_RULES = new Set([
  'playtest_3',
  'playtest3',
  'tacops_playtest_3',
]);

export function hasPlaytest3Rule(
  optionalRules: readonly string[] | undefined,
): boolean {
  return (
    optionalRules?.some((rule) =>
      PLAYTEST_3_OPTIONAL_RULES.has(rule.toLowerCase()),
    ) ?? false
  );
}

export function gunEmplacementAutomaticSuccess(
  input: IPhysicalAttackInput,
): IPhysicalToHitResult | undefined {
  if (input.targetObjectType !== 'gunEmplacement') return undefined;
  if (input.attackType === 'push' || input.attackType === 'charge') {
    return undefined;
  }

  return {
    baseToHit: input.pilotingSkill,
    finalToHit: AUTOMATIC_SUCCESS_TO_HIT,
    modifiers: [
      {
        name: 'Targeting adjacent gun emplacement',
        value: 0,
        source: 'target-object',
      },
    ],
    allowed: true,
    automaticHit: true,
    automaticHitReason: GUN_EMPLACEMENT_AUTOMATIC_HIT_REASON,
  };
}

/**
 * The target's hex, and -2 against a target that is bogged down
 * (Compute.java:3184-3337, 48fcb2f64). A Death from Above and brushing off
 * infantry ignore both.
 */
function appendTargetTerrain(
  modifiers: IPhysicalModifier[],
  { terrainContext }: IPhysicalAttackInput,
): void {
  const terrain = terrainContext?.targetTerrainModifier ?? 0;
  if (terrain !== 0) {
    modifiers.push({
      name: 'Target terrain',
      value: terrain,
      source: 'terrain',
    });
  }
  if (terrainContext?.targetStuck) {
    modifiers.push({ name: 'Target stuck', value: -2, source: 'terrain' });
  }
}

/**
 * What every melee attack counts: how both units moved, the target's hex and
 * how it stands (PhysicalAttackAction.java:206-272, ChargeAttackAction.java:
 * 283-341, PushAttackAction.java:300-335, DfaAttackAction.java:350-393, MegaMek
 * 48fcb2f64). The attacker's own hex matters in space only
 * (Compute.java:3153-3166).
 */
export function appendCommonModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const movement = (name: string, value = 0) => {
    if (value !== 0) modifiers.push({ name, value, source: 'movement' });
  };
  movement('Attacker movement modifier', input.attackerMovementModifier);
  movement('Target movement modifier', input.targetMovementModifier);
  // A unit that jumps on its target does not care about the hex.
  if (input.attackType !== 'dfa') appendTargetTerrain(modifiers, input);
  if (input.targetImmobile) {
    modifiers.push({ name: 'Target immobile', value: -4, source: 'target' });
  }
  if (input.targetProne) {
    modifiers.push({ name: 'Target prone', value: -2, source: 'target' });
  }
  if (input.targetDodgeModifier) {
    modifiers.push({
      name: 'Dodge Maneuver',
      value: input.targetDodgeModifier,
      source: 'target',
    });
  }
  appendTargetEvasion(modifiers, input);
  appendAttackerSpotting(modifiers, input);
  appendBuildModifiers(modifiers, input);
}

function appendTargetEvasion(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const modifier = calculateTargetEvasionModifier(
    input.targetEvading,
    input.targetProne === true,
    input.targetEvasionBonus,
  );
  if (!modifier) return;

  modifiers.push({
    name: modifier.name,
    value: modifier.value,
    source: 'movement',
  });
}

function appendAttackerSpotting(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  if (!input.attackerSpotting) return;

  modifiers.push({
    name: 'Attacker spotting',
    value: 1,
    source: 'other',
  });
}

/** Attacks that setCommonModifiers, and so Enhanced Imaging, leaves out. */
const ENHANCED_IMAGING_EXCLUDED: ReadonlySet<PhysicalAttackType> = new Set([
  'charge',
  'dfa',
  'push',
  'brush-off',
]);

/**
 * What the pilot brings to a physical attack: Melee Specialist in a Mek and
 * Clan Pilot Training (Compute.java:2893-2905), and Enhanced Imaging
 * (PhysicalAttackAction.java:201).
 */
export function appendPilotAdvantageModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const abilities = input.pilotAbilities ?? [];
  const melee = legacyOrMekUnitType(input.attackerUnitType)
    ? calculateMeleeSpecialistModifier(abilities)
    : null;
  if (melee) {
    modifiers.push({
      name: melee.name,
      value: melee.value,
      source: melee.source,
    });
  }
  if (hasSPA(abilities, 'clan_pilot_training')) {
    modifiers.push({ name: 'Clan Pilot Training', value: 1, source: 'spa' });
  }
  if (
    !ENHANCED_IMAGING_EXCLUDED.has(input.attackType) &&
    hasRepresentedActiveEI(abilities, input.neuralInterfaceActive)
  ) {
    modifiers.push({ name: 'Enhanced Imaging', value: -1, source: 'spa' });
  }
}

export function appendFrogmanPhysicalModifier(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const modifier = calculateFrogmanPhysicalToHitModifier(
    input.pilotAbilities ?? [],
    input.attackerWaterDepth,
    input.attackerUnitType,
  );
  if (!modifier) return;

  modifiers.push({
    name: modifier.name,
    value: modifier.value,
    source: modifier.source,
  });
}

/** Darkness on a physical attack, then what a Light specialist takes off. */
export function appendDarknessPhysicalModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  for (const { name, value, source } of calculateNightPhysicalModifiers(
    input.environmentalLight,
    input,
  )) {
    modifiers.push({ name, value, source });
  }
  const modifier = calculateEnvironmentalSpecialistPhysicalToHitModifier(
    input.environmentalLight,
    {
      designatedEnvironment: input.designatedEnvironment,
      pilotAbilities: input.pilotAbilities,
      targetIlluminated: input.targetIlluminated,
    },
  );
  if (!modifier) return;

  modifiers.push({
    name: modifier.name,
    value: modifier.value,
    source: modifier.source,
  });
}

function selectedPunchArmLocation(
  input: IPhysicalAttackInput,
): 'left_arm' | 'right_arm' {
  if (input.arm === 'left' || input.limb === 'leftArm') return 'left_arm';
  return 'right_arm';
}

function oppositeArmLocation(
  location: 'left_arm' | 'right_arm',
): 'left_arm' | 'right_arm' {
  return location === 'left_arm' ? 'right_arm' : 'left_arm';
}

function locationActuatorDestroyed(
  input: IPhysicalAttackInput,
  location: 'left_arm' | 'right_arm',
  actuator: ActuatorType,
): boolean {
  return (
    input.componentDamage.actuatorsByLocation?.[location]?.[actuator] === true
  );
}

/**
 * +2 each for a destroyed upper and lower arm actuator on the arm that swings
 * the weapon (ClubAttackAction.java:532-539, 48fcb2f64).
 */
export function appendMeleeArmActuatorModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  if (!meleeWeaponIsArmMounted(input)) return;
  appendOverheadArmsModifier(modifiers, input);
  if (selectedArmActuatorDown(input, ActuatorType.UPPER_ARM)) {
    modifiers.push({
      name: 'Upper arm actuator destroyed',
      value: UPPER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }
  if (selectedArmActuatorDown(input, ActuatorType.LOWER_ARM)) {
    modifiers.push({
      name: 'Lower arm actuator missing or destroyed',
      value: LOWER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }
}

export function appendZweihanderOffArmActuatorModifiers(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  if (input.twoHandedZweihander !== true) return;

  const offArm = oppositeArmLocation(selectedPunchArmLocation(input));
  if (locationActuatorDestroyed(input, offArm, ActuatorType.UPPER_ARM)) {
    modifiers.push({
      name: 'Off-arm upper arm actuator destroyed',
      value: UPPER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }

  if (locationActuatorDestroyed(input, offArm, ActuatorType.LOWER_ARM)) {
    modifiers.push({
      name: 'Off-arm lower arm actuator destroyed',
      value: LOWER_ARM_PUNCH_MODIFIER,
      source: 'actuator',
    });
  }
}

export function normalizedUnitType(unitType: string | undefined): string {
  return unitType?.toLowerCase().replace(/[\s_-]+/g, '') ?? '';
}

export function appendDfaTargetClassModifier(
  modifiers: IPhysicalModifier[],
  targetUnitType: string | undefined,
): void {
  // Battle armor is infantry too (DfaAttackAction.java:336-343).
  const type = normalizedUnitType(targetUnitType);
  if (type === 'infantry' || type === 'battlearmor') {
    modifiers.push({
      name: 'Infantry target',
      value: 3,
      source: 'target-class',
    });
  }
}

/**
 * Charge and Death from Above (TWRulesPhysical.java:379). The Core house rule
 * counts an immobile target's piloting as 4 (CoreRulesPhysical.java:295-303).
 */
export function appendPilotingDifferentialModifier(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const attackerPilotingSkill = input.pilotingSkill;
  const targetPilotingSkill =
    input.targetImmobile && usesCoreImmobileCharge(input.optionalRules)
      ? 4
      : input.targetPilotingSkill;
  if (
    targetPilotingSkill === undefined ||
    attackerPilotingSkill === targetPilotingSkill
  ) {
    return;
  }

  modifiers.push({
    name: 'Piloting skill differential',
    value: attackerPilotingSkill - targetPilotingSkill,
    source: 'pilot-skill',
  });
}

export function selectedPunchArmHasClaw(input: IPhysicalAttackInput): boolean {
  if (input.arm === 'left' || input.limb === 'leftArm') {
    return input.leftArmHasClaw === true;
  }
  if (input.arm === 'right' || input.limb === 'rightArm') {
    return input.rightArmHasClaw === true;
  }
  return input.rightArmHasClaw === true || input.leftArmHasClaw === true;
}

export function selectedPunchArm(
  input: IPhysicalAttackInput,
): 'left' | 'right' {
  if (input.arm === 'left' || input.limb === 'leftArm') return 'left';
  return 'right';
}

export function selectedBrushOffArmHasClaw(
  input: IPhysicalAttackInput,
): boolean {
  if (input.arm === 'left' || input.limb === 'leftArm') {
    return input.leftArmHasClaw === true;
  }
  return input.rightArmHasClaw === true;
}

export function brushOffModifierSource(reasonCode: string): string {
  if (reasonCode.includes('Actuator') || reasonCode === 'ArmAES') {
    return 'actuator';
  }
  if (reasonCode === 'UsingClaws') return 'physical-equipment';
  if (reasonCode === 'DefenderMagneticClaws') return 'target-equipment';
  if (reasonCode.includes('Sensor')) return 'sensor';
  return 'physical-action';
}

export function grappleModifierSource(reasonCode: string): string {
  if (reasonCode.includes('Actuator') || reasonCode === 'ArmAES') {
    return 'actuator';
  }
  if (reasonCode === 'TSMActiveBonus') return 'myomer';
  if (reasonCode === 'WeightClassDifference') return 'weight-class';
  return 'physical-action';
}

export function breakGrappleModifierSource(reasonCode: string): string {
  if (reasonCode.includes('Actuator') || reasonCode === 'ArmAES') {
    return 'actuator';
  }
  if (reasonCode === 'WeightClassDifference') return 'weight-class';
  return 'physical-action';
}

export function selectedGrappleSide(
  input: IPhysicalAttackInput,
): 'left' | 'right' | 'both' {
  if (input.grappleSide) return input.grappleSide;
  if (input.limb === 'leftArm' || input.arm === 'left') return 'left';
  if (input.limb === 'rightArm' || input.arm === 'right') return 'right';
  return 'both';
}

export function attackerHasActiveTsm(input: IPhysicalAttackInput): boolean {
  return input.hasTSM === true && (input.heat ?? 0) >= TSM_ACTIVATION_HEAT;
}

export function grappleUnitKind(
  unitType: string | undefined,
): 'mek' | 'protoMek' {
  return unitType?.toLowerCase().includes('proto') === true
    ? 'protoMek'
    : 'mek';
}

export function attackerIsMekForGrapple(input: IPhysicalAttackInput): boolean {
  const canonical =
    input.attackerUnitType?.toLowerCase().replace(/[^a-z0-9]/g, '') ?? '';
  return (
    canonical === '' ||
    ((canonical.includes('mek') || canonical.includes('mech')) &&
      !canonical.includes('proto'))
  );
}

export function appendBattleFistModifier(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  const actuators = input.componentDamage.actuators;
  if (input.handActuatorPresent === false || actuators[ActuatorType.HAND]) {
    return;
  }

  const modifier = getBattleFistPunchToHitModifier(
    input.unitQuirks ?? [],
    selectedPunchArm(input),
  );
  if (modifier === 0) return;

  modifiers.push({
    name: 'Battle Fists',
    value: modifier,
    source: 'quirk',
  });
}

/** +2 to punch or to swing a weapon mounted in an arm. */
export function appendOverheadArmsModifier(
  modifiers: IPhysicalModifier[],
  input: IPhysicalAttackInput,
): void {
  if (hasOverheadArms(input.unitQuirks ?? [])) {
    modifiers.push({ name: 'Overhead Arms', value: 2, source: 'quirk' });
  }
}

export function jumpJetTargetObjectIsAutomaticSuccess(
  input: IPhysicalAttackInput,
): boolean {
  return (
    input.targetObjectType === 'building' ||
    input.targetObjectType === 'fuelTank' ||
    input.targetObjectType === 'gunEmplacement'
  );
}
