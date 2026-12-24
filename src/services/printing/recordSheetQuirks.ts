/**
 * The words a record sheet prints for a unit's quirks. Names come from the
 * quirk pages' own wording (`quirkPresentation`).
 */
import type { IRecordSheetQuirkSource } from '@/services/printing/recordsheet/types';

import {
  describeQuirk,
  describeWeaponKey,
} from '@/components/units/quirkPresentation';

/**
 * One line per unit quirk, then one per set of weapon quirks naming every
 * weapon that has it; identical mounts are named once with their count.
 */
export function recordSheetQuirkLines(
  source: IRecordSheetQuirkSource,
): readonly string[] {
  const names = (ids: readonly string[]): string =>
    ids.map((id) => describeQuirk(id).name).join(', ');
  /** Quirk words to the weapons that have them, each with its count. */
  const sets = new Map<string, Map<string, number>>();
  for (const [key, ids] of Object.entries(source.weaponQuirks ?? {})) {
    if (ids.length === 0) continue;
    const quirks = names(ids);
    const weapons = sets.get(quirks) ?? new Map<string, number>();
    const label = describeWeaponKey(key);
    weapons.set(label, (weapons.get(label) ?? 0) + 1);
    sets.set(quirks, weapons);
  }
  return [
    ...(source.quirks ?? []).map((id) => describeQuirk(id).name),
    ...Array.from(sets, ([quirks, weapons]) => {
      const list = Array.from(weapons, ([label, count]) =>
        count > 1 ? `${label} (x${count})` : label,
      );
      return `${quirks}: ${list.join('; ')}`;
    }),
  ];
}
