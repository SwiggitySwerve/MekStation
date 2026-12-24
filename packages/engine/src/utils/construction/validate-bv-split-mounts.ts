import { itemAt } from '@/utils/indexed';

import type { ExplosiveEquipmentEntry } from './battleValueExplosivePenalties';
import type { UnitData } from './validate-bv-types';

import { criticalWeaponIdentity } from './validate-bv-crit-weapon-mounts';
import { toMechLoc } from './validate-bv-normalizers';

/** Project unambiguous split mounts; CASE policy stays in the penalty owner. */
export function linkSplitExplosiveMounts(
  unit: UnitData,
  criticals: ReadonlyMap<string, ExplosiveEquipmentEntry[]>,
): void {
  for (const [identity, parts] of criticals) {
    const locations = [...new Set(parts.map((part) => part.location))];
    if (locations.length < 2) continue;
    const mounts = unit.equipment.filter(
      (eq) => criticalWeaponIdentity(eq.id).key === identity,
    );
    // Multiple mounts or a quantity token cannot identify critical membership.
    const [mount] = mounts;
    if (!mount || mounts.length !== 1 || Number.parseInt(mount.id, 10) > 1)
      continue;
    const primary = toMechLoc(itemAt(mount.location.split(','), 0));
    if (!primary || !locations.includes(primary)) continue;
    for (const part of parts) {
      part.location = primary;
      part.additionalLocations = locations.filter(
        (location) => location !== primary,
      );
    }
  }
}
