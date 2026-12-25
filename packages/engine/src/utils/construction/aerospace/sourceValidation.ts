import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { formatTonnage } from '@/utils/physical/tonnage';
import { constructionWeightErrors } from '@/utils/validation/nativeConstructionMass';
import {
  isOverWeightCap,
  isUnitOverweight,
} from '@/utils/validation/unitWeight';

import type { Source } from './sourceWeight';

import {
  constructionCharge,
  hasNativeBlkHeader,
  measureBlkSourceMass,
} from '../blkSourceMass';
import { advancedAerospaceTechnologyErrors } from './advancedTechnology';
import { validateFixedWingSupportSourceFuel } from './fixedWingSupportFuel';
import { validateFixedWingSupportSourceArmor } from './fixedWingSupportValidation';
import { resolveAerospaceSourceArmor } from './sourceArmor';
import { aerospaceBays } from './sourceBays';
import { aerospaceCrewErrors } from './sourceCrew';
import { aerospaceSourceCriticalErrors } from './sourceCritical';
import { isFixedWingSupportSource } from './sourceFamily';
import {
  aerospaceSourceMixedTechnologyErrors,
  validateAerospaceSourceEquipmentIntroYears,
  validateAerospaceSourceIntroYears,
} from './sourceIntroduction';
import {
  resolveAerospaceSourceWeight,
  sourceArmor,
  advanced,
  large,
  sourceClan,
  sourcePoints,
} from './sourceWeight';

/**
 * MegaMek 48fcb2f64 TestEntity.hasIncorrectIntroYear:1487-1512 (equipment loop),
 * called by TestAero:828 and TestSupportVehicle:1221 only (not TestSmallCraft
 * or TestAdvancedAerospace). Full Omni/Equipment/Armor/Cockpit/Engine checks
 * live in `./sourceIntroduction`.
 */
export function validateEquipmentIntroYears(
  s: Source,
  validationYear?: number,
): string[] {
  return validateAerospaceSourceEquipmentIntroYears(s, validationYear);
}

function isNativeDocument(source: Source): source is IBlkDocument {
  return source.mappedUnitType !== undefined && hasNativeBlkHeader(source);
}

/** MegaMek 48fcb2f64 TestAero.java:604-626, TestSmallCraft.java:514-528,
 * TestAdvancedAerospace.java:617-631. The fighter cap is in points. Larger
 * craft compare the armor tonnage with the chassis limit. */
function sourceArmorErrors(source: IBlkDocument): string[] {
  if (isFixedWingSupportSource(source.unitType)) {
    return validateFixedWingSupportSourceArmor(source);
  }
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
  } else if (isOverWeightCap(armor.weight, maximumTonnage)) {
    const space = armor.verifier === 'TestAdvancedAerospace' ? ' ' : '';
    errors.push(
      `Total armor,${space}${formatTonnage(armor.weight, 1)} tons, is greater than the maximum: ${formatTonnage(maximumTonnage, 1)}`,
    );
  }
  if (availablePoints !== null && armor.allocatedPoints > availablePoints) {
    errors.push(
      'More armor allocated than is available according to armor tonnage.',
    );
  }
  return errors;
}

/** MegaMek 48fcb2f64 TestAero.java:828; TestSupportVehicle.java:1221;
 * TestAdvancedAerospace.java:870-959; TestSmallCraft.java:776-814. */
export function assessAerospaceSource(
  s: Source,
  validationYear?: number,
): {
  errors: string[];
  measuredWeight?: number;
} {
  const errors = [
    ...validateAerospaceSourceIntroYears(s, validationYear),
    ...aerospaceSourceMixedTechnologyErrors(s),
  ];
  const capital = advanced(s);
  const small = large(s);
  const bays = aerospaceBays(s.transporters ?? [], sourceClan(s));
  let measuredWeight: number | undefined;
  if (isNativeDocument(s)) {
    // TestSmallCraft.java:579 and TestAdvancedAerospace.java:680 use
    // TestEntity.java:1251's technology gate, with no intro-year grace period.
    // A date alone never rejects a craft. Only proven violations do.
    if (isFixedWingSupportSource(s.unitType)) {
      errors.push(...validateFixedWingSupportSourceFuel(s));
    } else {
      errors.push(...advancedAerospaceTechnologyErrors(s, { validationYear }));
    }
    const mass = measureBlkSourceMass(s);
    if (mass) {
      measuredWeight = constructionCharge(mass);
      errors.push(...constructionWeightErrors(mass, s.unitType));
    } else {
      errors.push(`Unsupported aerospace construction family: ${s.unitType}`);
    }
    errors.push(...sourceArmorErrors(s));
    errors.push(...aerospaceSourceCriticalErrors(s));
  } else {
    // The read-only capital catalog view predates full BLK retention and has
    // only selected source tags. Keep its narrower diagnostics isolated here.
    // Compare raw allocation at the local 0.01 t boundary
    // rather than the native final half-ton ceiling so +0.25 t allowance works.
    const resolved = resolveAerospaceSourceWeight(s);
    if (resolved.kind === 'invalid') {
      errors.push(`Construction weight unavailable: ${resolved.reason}`);
    } else if (
      resolved.kind === 'available' &&
      isUnitOverweight(resolved.weight.exact, s.tonnage, {
        unitType: s.unitType,
      })
    ) {
      errors.push(
        `Weight: ${formatTonnage(resolved.weight.charged, 1)} is greater than ${formatTonnage(s.tonnage, 1)}`,
      );
    }
  }
  errors.push(...aerospaceCrewErrors(s, bays.personnel));
  if (capital || (small && s.tonnage > 25)) {
    const crew = (s.crew ?? 0) - bays.personnel;
    const occupants =
      crew + (s.passengers ?? 0) + (s.marines ?? 0) + (s.battlearmor ?? 0);
    if (bays.berths < occupants)
      errors.push(
        `Requires quarters for ${occupants} crew but only has ${bays.berths}`,
      );
  }
  if (small && !isNativeDocument(s)) {
    const armor = sourceArmor(s);
    if (armor && isOverWeightCap(armor.mass, armor.maximum))
      errors.push(
        `Total armor,${formatTonnage(armor.mass, 1)} tons, is greater than the maximum: ${formatTonnage(armor.maximum, 1)}`,
      );
    if (armor && sourcePoints(s) > armor.available)
      errors.push(
        'More armor allocated than is available according to armor tonnage.',
      );
  }
  if (capital) errors.push(...bays.errors);
  return { errors, measuredWeight };
}

export function validateAerospaceSource(
  s: Source,
  validationYear?: number,
): string[] {
  return assessAerospaceSource(s, validationYear).errors;
}
