/**
 * Pinned Battle Armor introduction-year validation (`TestBattleArmor` / `TestEntity`).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestBattleArmor.java:1090-1092` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestEntity.java:90,286-293,301-314,1471-1554,1612-1622`
 *   - `TestXMLOption.java:82-86,198-205` (`showIncorrectIntroYear = true`, `introYearMargin = 5`)
 *   - `Entity.java:351,1774-1818,1876-1882,1978-1983,2001-2008,17365-17370,17917-17926`
 *   - `BattleArmor.java:369` (default `T_ARMOR_BA_STANDARD = 28`)
 *   - `BLKBattleArmorFile.java:64-260`, `BLKFile.java:654-742,1950-1988`
 *   - `ArmorType.java:1421-1835`
 */

import type { IBattleArmor } from '@/types/unit/PersonnelInterfaces';

import { readBlkInteger } from '@/services/conversion/blkConstructionFields';

import { hasNativeBlkHeader } from '../blkSourceMass';
import {
  checkPersonnelIntroduction,
  type PersonnelIntroductionFacts,
} from '../personnelIntroduction';

export type BattleArmorIntroUnit = IBattleArmor & PersonnelIntroductionFacts;
/** `EquipmentType.T_ARMOR_BA_STANDARD` (`BattleArmor.java:369`). */
const T_ARMOR_BA_STANDARD = 28;

function resolveBattleArmorCode(unit: IBattleArmor): number {
  if (unit.armorType !== 0) return unit.armorType;
  const native = unit.nativePersonnelConstruction;
  if (
    native &&
    hasNativeBlkHeader(native) &&
    !readBlkInteger(native.rawTags, 'armor_type', native.armorType).present
  ) {
    return T_ARMOR_BA_STANDARD;
  }
  return unit.armorType;
}

export function battleArmorIntroductionErrors(
  unit: BattleArmorIntroUnit,
  validationYear?: number,
): string[] {
  return (
    checkPersonnelIntroduction(
      unit,
      resolveBattleArmorCode(unit),
      validationYear,
    )?.errors ?? []
  );
}
