import type { IFormula } from '@/types/equipment/VariableEquipment';

import { formulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import physicalWeaponFormulas from '@/types/equipment/physicalWeaponFormulas.json';
import { hasReinforcedLegs } from '@/utils/gameplay/quirkModifiers';
import { getMeleeSpecialistDamageBonus } from '@/utils/gameplay/spaModifiers';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import { vibrobladeIn, weaponLocationOfLimb } from './carriedWeapons';
import {
  CHARGE_DAMAGE_DIVISOR,
  DFA_ATTACKER_DAMAGE_DIVISOR,
  DFA_DAMAGE_MULTIPLIER,
  DFA_TARGET_DAMAGE_DIVISOR,
  KICK_DAMAGE_DIVISOR,
  LANCE_CHARGE_DAMAGE_MULTIPLIER,
  PUNCH_DAMAGE_DIVISOR,
} from './constants';
import {
  getJumpJetAttackDamage,
  type JumpJetAttackSelectedLeg,
} from './jumpJetAttackEligibility';
import { kickActuatorDestroyed } from './kickLeg';
import { selectedArmActuatorDown } from './restrictionLimbValidationHelpers';
import { spikeChargeDamage } from './spikes';
import { getThrashAttackDamageForWeight } from './thrashEligibility';
import {
  attackerHasActiveTsm,
  normalizedUnitType,
} from './toHitValidationCommon';
import {
  type IPhysicalAttackInput,
  isZweihanderPhysicalAttackType,
} from './types';

const weaponFormulas = physicalWeaponFormulas as Readonly<
  Record<keyof typeof physicalWeaponFormulas, { readonly damage: IFormula }>
>;

export { getPhysicalMissConsequences } from './missConsequences';
export { calculatePhysicalDamage } from './physicalDamage';
export {
  selectPhysicalHitTable,
  splitPhysicalDamageIntoClusters,
} from './physicalHitTable';

/**
 * Base damage of a hand weapon from the formula the equipment data uses.
 * MegaMek 48fcb2f64 ClubAttackAction.java:114-150 and, for claws,
 * PunchAttackAction.java:395-399.
 */
function handWeaponBaseDamage(
  weapon: Exclude<keyof typeof physicalWeaponFormulas, 'talons'>,
  effectiveWeight: number,
): number {
  const formula: IFormula = weaponFormulas[weapon].damage;
  return formulaEvaluator.evaluate(formula, { tonnage: effectiveWeight });
}

/**
 * What active Triple Strength Myomer multiplies melee damage by: the standard
 * kind from heat 9, the industrial kind always (Mek.java:1591-1612). It applies
 * to the weight-based damage after that is rounded, never to the tonnage
 * (PunchAttackAction.java:421-425, KickAttackAction.java:122-133,
 * ClubAttackAction.java:185-199).
 */
function tsmMultiplier(input: IPhysicalAttackInput): number {
  return input.hasIndustrialTSM === true || attackerHasActiveTsm(input) ? 2 : 1;
}

export function applyUnderwaterModifier(
  damage: number,
  isUnderwater: boolean,
): number {
  if (isUnderwater) {
    return Math.floor(damage / 2);
  }
  return damage;
}

function physicalDamageBonus(input: IPhysicalAttackInput): number {
  return getMeleeSpecialistDamageBonus(input.pilotAbilities ?? []);
}

function punchDamageBonus(input: IPhysicalAttackInput): number {
  return physicalDamageBonus(input);
}

export function isTwoHandedZweihanderAttack(
  input: IPhysicalAttackInput,
): boolean {
  return (
    isZweihanderPhysicalAttackType(input.attackType) &&
    input.twoHandedZweihander === true &&
    hasSPA(input.pilotAbilities ?? [], 'zweihander')
  );
}

function twoHandedZweihanderDamageBonus(input: IPhysicalAttackInput): number {
  if (!isTwoHandedZweihanderAttack(input)) return 0;
  return Math.floor(input.attackerTonnage / PUNCH_DAMAGE_DIVISOR);
}

/** A hand weapon TSM strengthens: its damage, two hands included, then TSM. */
function strengthenedWeaponDamage(
  input: IPhysicalAttackInput,
  base: number,
): number {
  return finishedWeaponDamage(
    input,
    (base + twoHandedZweihanderDamageBonus(input)) * tsmMultiplier(input),
  );
}

/**
 * Whether the attacker's arms or legs are under water: in any depth its legs,
 * and all of it when prone; a standing Mek's arms only from depth 2
 * (TWGameManager.java:8871-8912).
 */
function limbWet(input: IPhysicalAttackInput, limb: 'arm' | 'leg'): boolean {
  const depth =
    input.attackerWaterDepth ?? input.terrainContext?.attackerWaterDepth;
  if (depth === undefined) return input.isUnderwater === true;
  return depth > (limb === 'leg' || input.attackerProne ? 0 : 1);
}

/** A wet fist or foot does half, rounded up (PunchAttackAction.java:426-429). */
function wetBlow(
  input: IPhysicalAttackInput,
  damage: number,
  limb: 'arm' | 'leg',
): number {
  return limbWet(input, limb) ? Math.ceil(damage / 2) : damage;
}

/**
 * Halved in a wet arm, a tenth against conventional infantry (at least 1),
 * then Melee Specialist (ClubAttackAction.java:206-218). The d6 MegaMek rolls
 * for a saw or combine against infantry cannot change that tenth, so it is
 * not rolled.
 */
function finishedWeaponDamage(
  input: IPhysicalAttackInput,
  damage: number,
): number {
  const wet = applyUnderwaterModifier(damage, limbWet(input, 'arm'));
  return againstPlatoon(input, wet) + physicalDamageBonus(input);
}

/**
 * A tenth, at least 1, against conventional infantry
 * (KickAttackAction.java:139-141, PunchAttackAction.java:430-432,
 * DfaAttackAction.java:99-101); any other target takes it all.
 */
function againstPlatoon(input: IPhysicalAttackInput, damage: number): number {
  return normalizedUnitType(input.targetUnitType) === 'infantry'
    ? Math.max(1, Math.floor(damage / 10))
    : damage;
}

function footActuatorWorksForLeg(
  input: IPhysicalAttackInput,
  limb: 'leftLeg' | 'rightLeg',
): boolean {
  if (input.componentDamage.actuators[ActuatorType.FOOT]) return false;
  if (input.footActuatorPresent === false) return false;
  if (limb === 'leftLeg') return input.leftFootActuatorPresent !== false;
  return input.rightFootActuatorPresent !== false;
}

function footActuatorWorksForArmLeg(
  input: IPhysicalAttackInput,
  limb: 'leftArm' | 'rightArm',
): boolean {
  if (input.componentDamage.actuators[ActuatorType.FOOT]) return false;
  if (input.footActuatorPresent === false) return false;
  if (limb === 'leftArm') return input.leftArmFootActuatorPresent !== false;
  return input.rightArmFootActuatorPresent !== false;
}

function talonLocationForKick(
  input: IPhysicalAttackInput,
  limb: 'leftLeg' | 'rightLeg',
): 'leftLeg' | 'rightLeg' | 'leftArm' | 'rightArm' {
  if (!input.attackerIsQuad || input.muleKick) return limb;
  return limb === 'leftLeg' ? 'leftArm' : 'rightArm';
}

function talonLocationHasWorkingTalons(
  input: IPhysicalAttackInput,
  location: 'leftLeg' | 'rightLeg' | 'leftArm' | 'rightArm',
): boolean {
  if (location === 'leftLeg') {
    return (
      input.leftLegHasTalons === true &&
      footActuatorWorksForLeg(input, 'leftLeg')
    );
  }
  if (location === 'rightLeg') {
    return (
      input.rightLegHasTalons === true &&
      footActuatorWorksForLeg(input, 'rightLeg')
    );
  }
  if (location === 'leftArm') {
    return (
      input.leftArmHasTalons === true &&
      footActuatorWorksForArmLeg(input, 'leftArm')
    );
  }
  return (
    input.rightArmHasTalons === true &&
    footActuatorWorksForArmLeg(input, 'rightArm')
  );
}

function legHasWorkingTalons(
  input: IPhysicalAttackInput,
  limb: 'leftLeg' | 'rightLeg',
): boolean {
  return talonLocationHasWorkingTalons(
    input,
    talonLocationForKick(input, limb),
  );
}

function selectedKickLegHasWorkingTalons(input: IPhysicalAttackInput): boolean {
  if (input.limb === 'leftLeg' || input.limb === 'rightLeg') {
    return legHasWorkingTalons(input, input.limb);
  }

  return (
    legHasWorkingTalons(input, 'leftLeg') ||
    legHasWorkingTalons(input, 'rightLeg')
  );
}

function nonBipedDfaArmLocationsHaveTalons(
  input: IPhysicalAttackInput,
): boolean {
  if (input.rightArmHasTalons !== true) return false;

  // MegaMek gates the non-biped arm-location DFA branch on a right-arm talon
  // mount, then accepts either the right-arm foot or the paired left arm.
  return (
    footActuatorWorksForArmLeg(input, 'rightArm') ||
    talonLocationHasWorkingTalons(input, 'leftArm')
  );
}

function dfaHasWorkingTalons(input: IPhysicalAttackInput): boolean {
  const legTalons =
    talonLocationHasWorkingTalons(input, 'leftLeg') ||
    talonLocationHasWorkingTalons(input, 'rightLeg');
  if (!input.attackerIsQuad) return legTalons;

  return legTalons || nonBipedDfaArmLocationsHaveTalons(input);
}

function selectedPunchArmHasClaw(input: IPhysicalAttackInput): boolean {
  if (input.arm === 'left' || input.limb === 'leftArm') {
    return input.leftArmHasClaw === true;
  }
  if (input.arm === 'right' || input.limb === 'rightArm') {
    return input.rightArmHasClaw === true;
  }
  return input.rightArmHasClaw === true || input.leftArmHasClaw === true;
}

export function calculatePunchDamage(input: IPhysicalAttackInput): number {
  const base =
    (selectedPunchArmHasClaw(input)
      ? handWeaponBaseDamage('claw', input.attackerTonnage)
      : Math.ceil(input.attackerTonnage / PUNCH_DAMAGE_DIVISOR)) +
    twoHandedZweihanderDamageBonus(input);
  let multiplier = tsmMultiplier(input);
  if (selectedArmActuatorDown(input, ActuatorType.UPPER_ARM)) multiplier /= 2;
  if (selectedArmActuatorDown(input, ActuatorType.LOWER_ARM)) multiplier /= 2;
  const damage = Math.floor(base * multiplier) + punchDamageBonus(input);

  return againstPlatoon(input, wetBlow(input, damage, 'arm'));
}

export function calculateKickDamage(input: IPhysicalAttackInput): number {
  // The kicking leg's upper and lower actuators each halve the kick
  // (KickAttackAction.java:109-124).
  let multiplier = tsmMultiplier(input);
  if (kickActuatorDestroyed(input, ActuatorType.UPPER_LEG)) multiplier /= 2;
  if (kickActuatorDestroyed(input, ActuatorType.LOWER_LEG)) multiplier /= 2;
  let damage = Math.floor(
    Math.floor(input.attackerTonnage / KICK_DAMAGE_DIVISOR) * multiplier,
  );
  if (selectedKickLegHasWorkingTalons(input)) {
    damage = Math.round(damage * 1.5);
  }
  damage += physicalDamageBonus(input);
  return againstPlatoon(input, wetBlow(input, damage, 'leg'));
}

/** A punch that does its full damage to infantry too (BrushOffAttackAction.java). */
export function calculateBrushOffAttackDamage(
  input: IPhysicalAttackInput,
): number {
  return calculatePunchDamage({ ...input, targetUnitType: undefined });
}

/**
 * MegaMek 48fcb2f64 `TWRulesPhysical.java:257-266`:
 * ceil(weight / 10.0 * (hexesMoved - 1)), hexesMoved 0 counted as 1. The
 * rounding happens once, after the multiply, and the expression keeps
 * MegaMek's operation order so floating-point results match. The weight is
 * the raw tonnage: TSM and Melee Specialist do not apply to charges
 * (only `ClubAttackAction.java:214`, `KickAttackAction.java:134` and
 * `PunchAttackAction.java:425` add the Melee Specialist bonus). The attacker's
 * torso spikes are added afterwards (`TWGameManager.java:16167-16185`).
 */
export function calculateChargeDamageToTarget(
  input: IPhysicalAttackInput,
): number {
  const hexesMoved = Math.max(1, input.hexesMoved ?? 0);
  return (
    Math.ceil(
      (input.attackerTonnage / CHARGE_DAMAGE_DIVISOR) *
        (hexesMoved - 1) *
        chargeWaterFactor(input),
    ) + spikeChargeDamage(input.attackerCriticalSlots)
  );
}

// TWRulesPhysical.java:262-266,291.
function chargeWaterFactor(input: IPhysicalAttackInput): number {
  return limbWet(input, 'arm') ? 0.5 : 1;
}

export function calculateChargeDamageToAttacker(
  input: IPhysicalAttackInput,
): number {
  const targetTonnage = input.targetTonnage ?? 0;
  return Math.ceil(
    (targetTonnage / CHARGE_DAMAGE_DIVISOR) * chargeWaterFactor(input),
  );
}

/**
 * MegaMek 48fcb2f64 `DfaAttackAction.java:92-97`:
 * ceil(weight / 10.0 * 3.0), then talons (int)(damage * 1.5). The weight is
 * the raw tonnage: TSM and Melee Specialist do not apply to DFA.
 */
export function calculateDFADamageToTarget(
  input: IPhysicalAttackInput,
): number {
  let damage = Math.ceil(
    (input.attackerTonnage / DFA_TARGET_DAMAGE_DIVISOR) * DFA_DAMAGE_MULTIPLIER,
  );
  if (dfaHasWorkingTalons(input)) {
    damage = Math.trunc(damage * 1.5);
  }
  damage = againstPlatoon(input, damage);
  // TWGameManager.java:16942-16945 checks the target after DFA rounding.
  const depth =
    input.targetWaterDepth ?? input.terrainContext?.targetWaterDepth;
  const submerged =
    depth === undefined
      ? input.isUnderwater
      : depth > (input.targetProne ? 0 : (input.targetHeight ?? 1));
  return submerged ? Math.ceil(damage / 2) : damage;
}

/**
 * Total damage a successful DFA deals back to the attacker, the one owner of
 * that figure. MegaMek 48fcb2f64 `DfaAttackAction.java:85-87`:
 * ceil(weight / 5.0); `TWGameManager.java:17199-17205` applies it in 5-point
 * clusters, each rolled on the kick table.
 */
export function calculateDFADamageToAttacker(
  input: IPhysicalAttackInput,
): number {
  const damage = Math.ceil(input.attackerTonnage / DFA_ATTACKER_DAMAGE_DIVISOR);
  return hasReinforcedLegs(input.unitQuirks ?? [])
    ? Math.floor(damage / 2)
    : damage;
}

/**
 * A tree, girder or limb club does a fifth of the tonnage, strengthened as a
 * hand weapon is (ClubAttackAction.java:148-218).
 */
export function calculateClubDamage(input: IPhysicalAttackInput): number {
  return strengthenedWeaponDamage(input, Math.floor(input.attackerTonnage / 5));
}

export function calculateHatchetDamage(input: IPhysicalAttackInput): number {
  return strengthenedWeaponDamage(
    input,
    handWeaponBaseDamage('hatchet', input.attackerTonnage),
  );
}

export function calculateSwordDamage(input: IPhysicalAttackInput): number {
  return strengthenedWeaponDamage(
    input,
    handWeaponBaseDamage('sword', input.attackerTonnage),
  );
}

export function calculateMaceDamage(input: IPhysicalAttackInput): number {
  return strengthenedWeaponDamage(
    input,
    handWeaponBaseDamage('mace', input.attackerTonnage),
  );
}

export function calculateRetractableBladeDamage(
  input: IPhysicalAttackInput,
): number {
  return strengthenedWeaponDamage(
    input,
    handWeaponBaseDamage('retractable-blade', input.attackerTonnage),
  );
}

/**
 * Per `implement-physical-attack-phase` task 9.4: lance damage is
 * floor(weight / 5); when the attacker is charging (caller sets
 * `attackType: 'charge'` with lance context, or passes an override via
 * `hexesMoved`), the result is doubled. We keep the charge-multiplier
 * decision at the caller (`resolvePhysicalAttack`) because the same
 * lance-equipped mech can deliver either a stationary swing or a charge.
 */
export function calculateLanceDamage(
  input: IPhysicalAttackInput,
  isCharging: boolean = false,
): number {
  const base = handWeaponBaseDamage('lance', input.attackerTonnage);
  return strengthenedWeaponDamage(
    input,
    isCharging ? base * LANCE_CHARGE_DAMAGE_MULTIPLIER : base,
  );
}

export function calculateFlailDamage(input: IPhysicalAttackInput): number {
  return finishedWeaponDamage(
    input,
    handWeaponBaseDamage('flail', input.attackerTonnage) +
      twoHandedZweihanderDamageBonus(input),
  );
}

export function calculateWreckingBallDamage(
  input: IPhysicalAttackInput,
): number {
  return finishedWeaponDamage(
    input,
    handWeaponBaseDamage('wrecking-ball', input.attackerTonnage) +
      twoHandedZweihanderDamageBonus(input),
  );
}

/**
 * Damage that does not grow with the attacker's weight
 * (ClubAttackAction.java:120-170). TSM strengthens only the backhoe
 * (:185-199).
 */
const TOOL_DAMAGE = {
  backhoe: { damage: 6, strengthened: true },
  chainsaw: { damage: 5, strengthened: false },
  'dual-saw': { damage: 7, strengthened: false },
  combine: { damage: 3, strengthened: false },
  'mining-drill': { damage: 4, strengthened: false },
  'pile-driver': { damage: 10, strengthened: false },
  'rock-cutter': { damage: 5, strengthened: false },
  'spot-welder': { damage: 5, strengthened: false },
  'chain-whip': { damage: 3, strengthened: false },
} as const;

export type ToolAttackType = keyof typeof TOOL_DAMAGE;

export function calculateToolDamage(
  input: IPhysicalAttackInput,
  tool: ToolAttackType,
): number {
  const { damage, strengthened } = TOOL_DAMAGE[tool];
  return strengthened
    ? strengthenedWeaponDamage(input, damage)
    : finishedWeaponDamage(
        input,
        damage + twoHandedZweihanderDamageBonus(input),
      );
}

/** An active vibroblade: by its size, no TSM (ClubAttackAction.java:132-140). */
export function calculateVibrobladeDamage(input: IPhysicalAttackInput): number {
  const blade = vibrobladeIn(
    input.attackerCriticalSlots,
    weaponLocationOfLimb(input.limb),
  );
  return finishedWeaponDamage(
    input,
    (blade?.damage ?? 0) + twoHandedZweihanderDamageBonus(input),
  );
}

export function calculateThrashDamage(input: IPhysicalAttackInput): number {
  return getThrashAttackDamageForWeight(input.attackerTonnage);
}

function selectedJumpJetAttackLeg(
  input: IPhysicalAttackInput,
): JumpJetAttackSelectedLeg {
  if (input.jumpJetAttackSelectedLeg) return input.jumpJetAttackSelectedLeg;
  return input.limb === 'leftLeg' ? 'left' : 'right';
}

export function calculateJumpJetAttackDamage(
  input: IPhysicalAttackInput,
): number {
  return getJumpJetAttackDamage({
    selectedLeg: selectedJumpJetAttackLeg(input),
    leftReadyJumpJetCount: input.leftReadyJumpJetCount,
    rightReadyJumpJetCount: input.rightReadyJumpJetCount,
    leftLegWet: input.leftLegWet,
    rightLegWet: input.rightLegWet,
  });
}

export function calculateBrushOffDamage(input: IPhysicalAttackInput): number {
  return calculateBrushOffAttackDamage(input);
}
