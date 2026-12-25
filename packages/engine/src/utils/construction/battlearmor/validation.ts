/**
 * Battle Armor Source Validation
 *
 * Armor cap, introduction date and critical-slot checks for a Battle Armor unit.
 *
 * Requirement: Construction Validation Rule Set
 */

import { c3NetworkErrors } from '@/utils/equipment/c3Equipment';

import { validateBattleArmorUnitCriticals } from './sourceCritical';
import {
  battleArmorIntroductionErrors,
  type BattleArmorIntroUnit,
} from './sourceIntroduction';
import { getBattleArmorMaxArmorPoints } from './weightClass';

/** Source verifier rules at MegaMek 48fcb2f64: BattleArmor:1592-1600 and
 * TestBattleArmor:576-588 (via shared `BA_WEIGHT_CLASS_LIMITS` /
 * `getBattleArmorMaxArmorPoints`); TestBattleArmor:1090-1092 and
 * TestEntity:1471-1554,1612-1622 via `sourceIntroduction.ts`;
 * TestBattleArmor:662-1030,1412-1441 via `sourceCritical.ts`.
 * Callers with a parsed `IBlkDocument`
 * should also wire `validateBattleArmorSourceCriticals` for full `<Turret>`
 * slot capacity and Quad turret body-slot deduction checks.
 */
export function validateBattleArmorSource(
  unit: BattleArmorIntroUnit,
  validationYear?: number,
): string[] {
  const errors: string[] = [];
  const max = getBattleArmorMaxArmorPoints(unit.baWeightClass);
  if (max !== undefined && unit.armorPerTrooper > max)
    errors.push(
      `Armor per trooper (${unit.armorPerTrooper}) exceeds maximum (${max}) for ${unit.baWeightClass}`,
    );
  errors.push(...battleArmorIntroductionErrors(unit, validationYear));
  errors.push(...validateBattleArmorUnitCriticals(unit).errors);
  errors.push(
    ...c3NetworkErrors(unit.equipment.map((mount) => mount.equipmentId)),
  );
  return errors;
}
