import { UnitType } from '@/types/unit/BattleMechInterfaces';

/**
 * The short name on a map counter: the first character of each word, four at
 * most. An infantry or battle armor name carries its weapon and squad size in
 * brackets, so those bracketed parts are left out for these two types only.
 */
export function unitDesignation(
  name: string,
  unitType: string | undefined,
): string {
  const words =
    unitType === UnitType.INFANTRY || unitType === UnitType.BATTLE_ARMOR
      ? name.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ')
      : name;
  return words
    .split(/[\s-]+/)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 4);
}
