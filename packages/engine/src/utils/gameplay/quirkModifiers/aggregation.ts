/**
 * Aggregation functions for quirk modifiers.
 */

import type { RangeBracket } from '@/types/gameplay';
import type {
  IToHitModifierDetail,
  IAttackerState,
  ITargetState,
} from '@/types/gameplay';

import {
  calculateSensorGhostsModifier,
  calculateMultiTracModifier,
} from './defensiveQuirks';
import {
  calculateAntiAirQuirkModifier,
  calculateTargetingQuirkModifier,
  calculateVariableRangeModifier,
} from './targetingQuirks';
import {
  calculateAccurateWeaponModifier,
  calculateBadRepairModifiers,
  calculateInaccurateWeaponModifier,
  calculateStableWeaponModifier,
  getWeaponQuirks,
} from './weaponQuirks';

/**
 * Calculate all quirk-based to-hit modifiers for an attacker/target pair.
 * This is the main entry point wired into calculateToHit().
 */
export function calculateAttackerQuirkModifiers(
  attacker: IAttackerState,
  target: ITargetState,
  rangeBracket: RangeBracket,
  weaponId?: string,
): readonly IToHitModifierDetail[] {
  const attackerQuirks = attacker.unitQuirks ?? [];
  const targetQuirks = target.unitQuirks ?? [];

  if (attackerQuirks.length === 0 && targetQuirks.length === 0 && !weaponId) {
    return [];
  }

  const modifiers: IToHitModifierDetail[] = [];

  const antiAirMod = calculateAntiAirQuirkModifier(
    attackerQuirks,
    target.isAirborne,
  );
  if (antiAirMod) modifiers.push(antiAirMod);

  // Targeting quirks (attacker)
  const targetingMod = calculateTargetingQuirkModifier(
    attackerQuirks,
    rangeBracket,
  );
  if (targetingMod) modifiers.push(targetingMod);

  const variableRangeMod = calculateVariableRangeModifier(
    attackerQuirks,
    rangeBracket,
    attacker.variableRangeMode,
  );
  if (variableRangeMod) modifiers.push(variableRangeMod);

  // Sensor Ghosts (attacker penalty)
  const sensorMod = calculateSensorGhostsModifier(attackerQuirks);
  if (sensorMod) modifiers.push(sensorMod);

  // Multi-Trac (attacker)
  if (attacker.secondaryTarget?.isSecondary) {
    const multiTracMod = calculateMultiTracModifier(
      attackerQuirks,
      true,
      attacker.secondaryTarget.inFrontArc,
      attacker.secondaryTarget.inRearArc,
    );
    if (multiTracMod) modifiers.push(multiTracMod);
  }

  // Weapon quirks (if weapon ID provided)
  if (weaponId) {
    const wpnQuirks = getWeaponQuirks(attacker.weaponQuirks, weaponId);
    if (wpnQuirks.length > 0) {
      const accurateMod = calculateAccurateWeaponModifier(wpnQuirks);
      if (accurateMod) modifiers.push(accurateMod);

      const inaccurateMod = calculateInaccurateWeaponModifier(wpnQuirks);
      if (inaccurateMod) modifiers.push(inaccurateMod);

      modifiers.push(...calculateBadRepairModifiers(wpnQuirks));

      const stableMod = calculateStableWeaponModifier(
        wpnQuirks,
        attacker.movementType,
      );
      if (stableMod) modifiers.push(stableMod);
    }
  }

  return modifiers;
}

export { hasQuirk } from './catalog';
