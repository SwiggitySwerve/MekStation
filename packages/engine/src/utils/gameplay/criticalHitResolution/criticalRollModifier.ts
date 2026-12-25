import type { ArmorTypeByLocation } from '../damage/specialArmor';

import { isAblationArmor } from '../damage/specialArmor';
import { getCriticalRollQuirkModifier } from '../quirkModifiers/defensiveQuirks';

/** What a critical roll reads off the unit it strikes. */
export interface ICriticalRollTarget {
  readonly unitQuirks?: readonly string[];
  /** The armor each location has left; a torso's rear has a key of its own. */
  readonly armor: Readonly<Partial<Record<string, number>>>;
  readonly armorTypeByLocation?: ArmorTypeByLocation;
  /** An IndustrialMech; no other unit states it. */
  readonly hasIndustrialStructure?: boolean;
}

/**
 * What the struck unit itself adds to a critical roll, whatever caused the
 * roll: its quirks, -2 while the location still has Anti-Penetrative Ablation
 * armor, and +2 for an IndustrialMech. MegaMek 48fcb2f64 `criticalEntity`,
 * TWGameManager.java:23254-23264 and 23292-23295.
 */
export function criticalRollModifier(
  target: ICriticalRollTarget,
  location: string,
): number {
  const ablates =
    (target.armor[location] ?? 0) > 0 &&
    isAblationArmor(target.armorTypeByLocation?.[location]);
  return (
    getCriticalRollQuirkModifier(target.unitQuirks) +
    (ablates ? -2 : 0) +
    (target.hasIndustrialStructure ? 2 : 0)
  );
}
