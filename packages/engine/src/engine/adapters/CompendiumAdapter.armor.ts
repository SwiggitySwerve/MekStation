import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';

import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';
import { antiArmorRaisesDamage } from '@/utils/gameplay/antiArmorMissiles';
import {
  armorHalves,
  hitKindArmorFor,
  isAblationArmor,
  specialArmorFor,
} from '@/utils/gameplay/damage/specialArmor';
import { heatArmorFor } from '@/utils/gameplay/damage/targetHeat';

function toLowerLocation(upperKey: string): string {
  return (
    CATALOG_TO_RUNNER_LOC[upperKey] ?? upperKey.toLowerCase().replace(/ /g, '_')
  );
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

/**
 * The armor types a new battle records: only a unit with armor somewhere that
 * changes the damage it takes, the heat of a hit or a critical roll.
 */
export function recordedArmorTypes(
  types: Readonly<Record<string, string>> | undefined,
): Pick<IUnitGameState, 'armorTypeByLocation'> {
  return types &&
    Object.values(types).some(
      (type) =>
        specialArmorFor(type) ||
        hitKindArmorFor(type) ||
        armorHalves(type, 'missile') ||
        isAblationArmor(type) ||
        heatArmorFor(type) ||
        antiArmorRaisesDamage(type),
    )
    ? { armorTypeByLocation: types }
    : {};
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
