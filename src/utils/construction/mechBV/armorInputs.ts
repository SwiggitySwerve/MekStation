import type { UnitData } from '../../../../scripts/validate-bv-types';
import type { DefensiveBVConfig } from '../battleValueDefensive';

import { scanCrits } from '../../../../scripts/validate-bv-crit-scan';
import { mechBVLocationCode } from '../../../../scripts/validate-bv-normalizers';
import {
  calcTotalArmor,
  getArmorBAR,
} from '../../../../scripts/validate-bv-unit-derived';
import {
  getModularArmorBVPoints,
  getNativeArmorBVMultiplier,
  getNativeArmorName,
} from '../battleValueDefensive';

export function patchworkArmorTypes(
  armor: UnitData['armor'],
): ((location: string) => number) | undefined {
  if (armor.type.toUpperCase() !== 'PATCHWORK' || !armor.typeByLocation)
    return undefined;
  const types = new Map(
    Object.entries(armor.typeByLocation).map(
      ([location, type]) => [mechBVLocationCode(location), type] as const,
    ),
  );
  return (location: string) => types.get(mechBVLocationCode(location)) ?? 0;
}

/** Project MTF patchwork source facts; BVCalculator.java:359-420 at 48fcb2f64.
 * The defensive owner applies the one armor formula. Existing setup/scanning
 * retain cockpit and modular points; rear armor uses the torso's native type.
 */
export function deriveMechArmorSections(
  unit: UnitData,
  setupArmorPoints: number,
  typeAt: (location: string) => number,
): NonNullable<DefensiveBVConfig['armorSections']> {
  const torsoCockpitArmor =
    setupArmorPoints - calcTotalArmor(unit.armor.allocation);
  const locations = new Set([
    ...Object.keys(unit.armor.allocation),
    ...Object.keys(unit.criticalSlots ?? {}),
  ]);
  return [...locations].map((location) => {
    const points = calcTotalArmor({
      [location]: unit.armor.allocation[location] ?? 0,
    });
    const type = typeAt(location);
    const localScan = scanCrits({
      ...unit,
      criticalSlots: { [location]: unit.criticalSlots?.[location] ?? [] },
    });
    return {
      points:
        points +
        getModularArmorBVPoints(localScan.modularArmorSlots) +
        // A differently spelled critical-grid key can refer to the same
        // section. Apply the cockpit credit only to the allocation row.
        (Object.hasOwn(unit.armor.allocation, location) &&
        mechBVLocationCode(location) === 'CT'
          ? torsoCockpitArmor
          : 0),
      multiplier: getNativeArmorBVMultiplier(type),
      bar: getArmorBAR(getNativeArmorName(type)),
    };
  });
}
