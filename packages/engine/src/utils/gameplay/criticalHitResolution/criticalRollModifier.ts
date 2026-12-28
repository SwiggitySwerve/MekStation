import { getFrontCombatLocation, type CombatLocation } from '@/types/gameplay';

import type { ArmorTypeByLocation } from '../damage/specialArmor';
import type { StructureTypeByLocation } from '../damage/structureTypes';

import { isAblationArmor } from '../damage/specialArmor';
import { getCriticalRollQuirkModifier } from '../quirkModifiers/defensiveQuirks';

/** What a critical roll reads off the unit it strikes. */
export interface ICriticalRollTarget {
  readonly unitQuirks?: readonly string[];
  /** The armor each location has left; a torso's rear has a key of its own. */
  readonly armor: Readonly<Partial<Record<string, number>>>;
  /** The internal structure each location has left. */
  readonly structure?: Readonly<Partial<Record<string, number>>>;
  readonly armorTypeByLocation?: ArmorTypeByLocation;
  /** An IndustrialMech; no other unit states it. */
  readonly hasIndustrialStructure?: boolean;
  readonly structureTypeByLocation?: StructureTypeByLocation;
}

/**
 * What the struck unit itself adds to a critical roll, whatever caused the
 * roll: its quirks, -2 while the location still has Anti-Penetrative Ablation
 * armor, +2 for an IndustrialMech and -1 for a location of reinforced
 * structure. MegaMek 48fcb2f64 `criticalEntity`, TWGameManager.java:23254-23264
 * and 23292-23301.
 */
export function criticalRollModifier(
  target: ICriticalRollTarget,
  location: string,
): number {
  const ablates =
    (target.armor[location] ?? 0) > 0 &&
    isAblationArmor(target.armorTypeByLocation?.[location]);
  const structureLocation = getFrontCombatLocation(location as CombatLocation);
  return (
    getCriticalRollQuirkModifier(target.unitQuirks) +
    (ablates ? -2 : 0) +
    (target.hasIndustrialStructure ? 2 : 0) -
    (target.structureTypeByLocation?.[structureLocation] === 'reinforced'
      ? 1
      : 0)
  );
}
