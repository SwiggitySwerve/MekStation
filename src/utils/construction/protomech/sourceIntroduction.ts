/**
 * Pinned ProtoMek introduction-year validation (`TestProtoMek` / `TestEntity`).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestProtoMek.java:271-273` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestEntity.java:90,286-293,301-314,1471-1554,1594-1622`
 *   - `TestXMLOption.java:82-86,198-205` (`showIncorrectIntroYear = true`, `introYearMargin = 5`)
 *   - `Entity.java:351,1774-1818,1876-1882,1978-1983,2001-2008,13660-13662,17365-17370,17917-17926`
 *   - `ProtoMek.java:345-355` (`TA_STANDARD_PROTOMEK`: 3055 approx -> 3050)
 *   - `BLKProtoMekFile.java:93-95,123-133,143-248`, `BLKFile.java:654-742,1950-1988`
 *   - `ArmorType.java:1376-1419` (`T_ARMOR_STANDARD_PROTOMEK = 42`, `T_ARMOR_EDP = 18`)
 *   - `Engine.java:808-815` (`STANDARD_FUSION_TA`: `DATE_ES = 2100`)
 *   - `MiscType.java:2028-2050,6232-6265` (`ProtoMechJumpJet`, retrofittable `EIInterface`)
 */

import type { IProtoMech } from '@/types/unit/PersonnelInterfaces';

import { javaEngineIntroduction } from '@/types/construction/EngineType';

import {
  checkPersonnelIntroduction,
  type PersonnelIntroductionFacts,
} from '../personnelIntroduction';
import {
  INTRO_YEAR_MARGIN,
  isIntroducedByValidationYear,
} from '../validationYear';
import { PROTO_ARMOR_CODES } from './armorType';

export type ProtoIntroUnit = IProtoMech & PersonnelIntroductionFacts;
export function protoIntroductionErrors(
  unit: ProtoIntroUnit,
  validationYear?: number,
): string[] {
  const armorCode =
    unit.armorType === undefined || unit.armorType === 0
      ? PROTO_ARMOR_CODES.STANDARD_PROTOMEK
      : unit.armorType;
  const result = checkPersonnelIntroduction(unit, armorCode, validationYear);
  if (!result) return [];
  const { errors, years, unitTech } = result;
  // Fusion engine (BLKProtoMekFile.java:93-95; TestEntity.java:1594-1607)
  if (Number.isFinite(unit.engineRating) && unit.engineRating > 0) {
    const engineIntro = javaEngineIntroduction(
      'FUSION',
      unit.engineRating,
      false,
      unitTech.clan,
      unitTech.mixed,
    );
    if (
      engineIntro &&
      !isIntroducedByValidationYear(engineIntro.year, years, INTRO_YEAR_MARGIN)
    ) {
      errors.push(`${engineIntro.name} has intro date of ${engineIntro.year}`);
    }
  }

  return errors;
}
