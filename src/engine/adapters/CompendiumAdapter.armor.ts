import { CATALOG_TO_RUNNER_LOC } from '@/simulation/runner/UnitHydrationLocations';
import {
  buildMechStructureForTonnage,
  type IMechStructureOptions,
} from '@/utils/gameplay/damage';

function toLowerLocation(upperKey: string): string {
  return (
    CATALOG_TO_RUNNER_LOC[upperKey] ?? upperKey.toLowerCase().replace(/ /g, '_')
  );
}

export function getStructureForTonnage(
  tonnage: number,
  options?: Pick<IMechStructureOptions, 'isTripod'>,
): Record<string, number> {
  return buildMechStructureForTonnage(tonnage, {
    isTripod: options?.isTripod,
  });
}

export function extractArmor(
  armorData: Record<string, unknown>,
): Record<string, number> {
  const result: Record<string, number> = {};

  for (const [upperKey, value] of Object.entries(armorData)) {
    const lowerKey = toLowerLocation(upperKey);
    if (typeof value === 'number') {
      result[lowerKey] = value;
    } else if (typeof value === 'object' && value !== null) {
      const obj = value as { front?: number; rear?: number };
      if (typeof obj.front === 'number') {
        result[lowerKey] = obj.front;
      }
      if (typeof obj.rear === 'number') {
        result[`${lowerKey}_rear`] = obj.rear;
      }
    }
  }

  return result;
}

export function applyInitialDamageToArmor(
  armor: Record<string, number>,
  initialDamage: Record<string, number>,
): void {
  for (const [loc, dmg] of Object.entries(initialDamage)) {
    if (loc in armor) {
      armor[loc] = Math.max(0, (armor[loc] ?? 0) - dmg);
    }
  }
}
