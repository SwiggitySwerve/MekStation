/** Match historical field-gun rows once, preserving explicit removals and duplicate counts. */
import type { InfantryFieldGunAssignment } from '@/unit-editor/infantryState';

import type { IInfantryArmorSource } from './libraryMappingHelpers';

import {
  findFieldGunById,
  resolveFieldGunAssignmentIdentity,
  resolveFieldGunIdentity,
} from './fieldGuns';
import { isInfantrySourceAmmo } from './infantrySourceMounts';

export function reattachFieldGunIdentities(
  editorGuns: readonly InfantryFieldGunAssignment[],
  baselineGuns: readonly InfantryFieldGunAssignment[],
  restoreNonCatalog: boolean,
  contractEquipment: IInfantryArmorSource['equipment'],
): InfantryFieldGunAssignment[] {
  const pool = new Map<string, InfantryFieldGunAssignment[]>();
  const remaining = new Set(baselineGuns);
  for (const gun of baselineGuns) {
    const key = resolveFieldGunAssignmentIdentity(gun);
    pool.set(key, [...(pool.get(key) ?? []), gun]);
  }
  const reattached = editorGuns.map((gun) => {
    const key = resolveFieldGunAssignmentIdentity(gun);
    if (gun.assignmentId !== undefined || gun.sourceRow !== undefined) {
      const exact = baselineGuns.find(
        (c) =>
          remaining.has(c) &&
          (c.assignmentId === gun.assignmentId ||
            (gun.sourceRow != null && c.sourceRow === gun.sourceRow)),
      );
      if (exact) {
        remaining.delete(exact);
        const bucket = pool.get(resolveFieldGunAssignmentIdentity(exact));
        const idx = bucket?.indexOf(exact) ?? -1;
        if (bucket && idx >= 0) bucket.splice(idx, 1);
      }
      return gun;
    }
    const matched = pool.get(key)?.shift();
    if (!matched) return gun;
    remaining.delete(matched);
    return {
      ...gun,
      assignmentId: matched.assignmentId,
      sourceRow: matched.sourceRow,
    };
  });
  if (!restoreNonCatalog || remaining.size === 0) return reattached;

  const contractCounts = contractEquipment && new Map<string, number>();
  if (contractCounts) {
    for (const row of contractEquipment) {
      if (row.location !== 'FIELD_GUNS' || isInfantrySourceAmmo(row)) continue;
      const key = resolveFieldGunIdentity(row);
      if (key) contractCounts.set(key, (contractCounts.get(key) ?? 0) + 1);
    }
    for (const gun of reattached) {
      const key = resolveFieldGunAssignmentIdentity(gun);
      const count = contractCounts.get(key) ?? 0;
      if (count > 0) contractCounts.set(key, count - 1);
    }
  }
  const restored = [...reattached];
  for (const gun of baselineGuns) {
    if (!remaining.has(gun) || findFieldGunById(gun.weaponId)) continue;
    const key = resolveFieldGunAssignmentIdentity(gun);
    const left = contractCounts ? (contractCounts.get(key) ?? 0) : 1;
    if (left <= 0) continue;
    contractCounts?.set(key, left - 1);
    restored.push(gun);
  }
  return restored;
}
