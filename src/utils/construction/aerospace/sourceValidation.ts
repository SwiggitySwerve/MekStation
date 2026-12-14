import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { formatTonnage } from '@/utils/physical/tonnage';
import { constructionWeightErrors } from '@/utils/validation/nativeConstructionMass';
import { isUnitOverweight } from '@/utils/validation/unitWeight';

import type { Source } from './sourceWeight';

import { hasNativeBlkHeader, measureBlkSourceMass } from '../blkSourceMass';
import { equipmentIntroductionErrors } from '../equipmentIntroduction';
import { resolveAerospaceSourceArmor } from './sourceArmor';
import { aerospaceBays } from './sourceBays';
import { isFixedWingSupportSource } from './sourceFamily';
import {
  aerospaceSourceWeight,
  sourceArmor,
  advanced,
  large,
  sourceClan,
  sourcePoints,
} from './sourceWeight';

/** MegaMek 48fcb2f6 TestEntity.hasIncorrectIntroYear:1471-1512, called by TestAero:828 and
 * TestSupportVehicle:1221 only (not TestSmallCraft or TestAdvancedAerospace). Margin 5:
 * TestXMLOption.introYearMargin:85-86. Equipment loop only: ammunition is skipped (:1490), a
 * unit year or its original build year (:1612-1618) may satisfy a component, and a component
 * with no date for the unit's tech side is never flagged. Armor, engine and cockpit dates
 * (:1513-1607) are not ported; no pinned aerospace source depends on them.
 */
const INTRO_YEAR_FAMILIES =
  /^(?:aerospacefighter|convfighter|fixedwingsupport)$/;
export function validateEquipmentIntroYears(s: Source): string[] {
  if (
    !INTRO_YEAR_FAMILIES.test(s.unitType.toLowerCase().replace(/[^a-z]/g, ''))
  )
    return [];
  const years = [s.year, s.originalBuildYear].filter(
    (y): y is number => typeof y === 'number',
  );
  return equipmentIntroductionErrors({
    equipment: Object.entries(s.rawTags)
      .filter(([key]) => /equipment$/i.test(key))
      .flatMap(([, value]) =>
        Array.isArray(value) ? value : value.split(/\r?\n/).filter(Boolean),
      ),
    years,
    clan: sourceClan(s),
    mixed: /mixed/i.test(s.type),
  });
}

function isNativeDocument(source: Source): source is IBlkDocument {
  return source.mappedUnitType !== undefined && hasNativeBlkHeader(source);
}

/** MegaMek 48fcb2f64 TestAero.java:604-626, TestSmallCraft.java:514-528,
 * TestAdvancedAerospace.java:617-631. The fighter cap is in points. Larger
 * craft compare the armor tonnage with the chassis limit. */
function sourceArmorErrors(source: IBlkDocument): string[] {
  if (isFixedWingSupportSource(source.unitType)) return [];
  const armor = resolveAerospaceSourceArmor(source);
  // Unsupported inputs are already identified by the mass calculation.
  if (!armor.supported) return [];
  const { maximumTonnage, maximumPoints, availablePoints } = armor.limits;
  const errors: string[] = [];
  if (maximumTonnage === null) {
    if (armor.allocatedPoints > maximumPoints)
      errors.push(
        `Total armor,${armor.allocatedPoints}, is greater than the maximum: ${maximumPoints}`,
      );
  } else if (armor.weight > maximumTonnage) {
    const space = armor.verifier === 'TestAdvancedAerospace' ? ' ' : '';
    errors.push(
      `Total armor,${space}${armor.weight.toFixed(1)} tons, is greater than the maximum: ${maximumTonnage.toFixed(1)}`,
    );
  }
  if (availablePoints !== null && armor.allocatedPoints > availablePoints) {
    errors.push(
      'More armor allocated than is available according to armor tonnage.',
    );
  }
  return errors;
}

/** MegaMek 48fcb2f64 TestAdvancedAerospace.java:870-959; TestSmallCraft.java:776-814. */
export function assessAerospaceSource(s: Source): {
  errors: string[];
  measuredWeight?: number;
} {
  const errors = validateEquipmentIntroYears(s);
  const capital = advanced(s);
  const small = large(s);
  const bays = aerospaceBays(s.transporters ?? [], sourceClan(s));
  let measuredWeight: number | undefined;
  if (isNativeDocument(s)) {
    const mass = measureBlkSourceMass(s);
    if (mass) {
      measuredWeight = mass.weightRounded;
      errors.push(...constructionWeightErrors(mass, s.unitType));
    } else {
      errors.push(`Unsupported aerospace construction family: ${s.unitType}`);
    }
    errors.push(...sourceArmorErrors(s));
  } else {
    // The read-only capital catalog view predates full BLK retention and has
    // only selected source tags. Keep its narrower diagnostics isolated here.
    const estimate = aerospaceSourceWeight(s);
    if (
      estimate !== undefined &&
      isUnitOverweight(estimate, s.tonnage, { unitType: s.unitType })
    )
      errors.push(
        `Weight: ${formatTonnage(estimate, 1)} is greater than ${formatTonnage(s.tonnage, 1)}`,
      );
  }
  if (capital || (small && s.tonnage > 25)) {
    const crew = (s.crew ?? 0) - bays.personnel;
    const officers = Math.ceil(crew / 6);
    if (capital && (s.officers ?? 0) < officers)
      errors.push(`Requires at least ${officers} officers`);
    const occupants =
      crew + (s.passengers ?? 0) + (s.marines ?? 0) + (s.battlearmor ?? 0);
    if (bays.berths < occupants)
      errors.push(
        `Requires quarters for ${occupants} crew but only has ${bays.berths}`,
      );
  }
  if (small && !isNativeDocument(s)) {
    const armor = sourceArmor(s);
    if (armor && armor.mass > armor.maximum)
      errors.push(
        `Total armor,${armor.mass.toFixed(1)} tons, is greater than the maximum: ${armor.maximum.toFixed(1)}`,
      );
    if (armor && sourcePoints(s) > armor.available)
      errors.push(
        'More armor allocated than is available according to armor tonnage.',
      );
  }
  if (capital) errors.push(...bays.errors);
  return { errors, measuredWeight };
}

export function validateAerospaceSource(s: Source): string[] {
  return assessAerospaceSource(s).errors;
}
