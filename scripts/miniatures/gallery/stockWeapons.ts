/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { layoutKey } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

import type { IGalleryPrint } from './selection';

type Group = readonly [MechLocation, readonly ModuleStyle[], rear?: boolean];
export function matchesStockWeapons(
  weapons: IGalleryPrint['stock'][number]['status']['weapons'],
  groups: readonly Group[],
): boolean {
  if (
    !Array.isArray(weapons) ||
    !weapons.length ||
    weapons.some(
      (w) =>
        typeof w?.instanceId !== 'string' ||
        !w.instanceId.trim() ||
        typeof w.style !== 'string',
    )
  )
    return false;
  const remaining = new Set(weapons.map((w) => w.instanceId));
  if (remaining.size !== weapons.length) return false;
  for (const [location, styles, rear = false] of groups) {
    const local = weapons.filter(
      (w) => w.location === location && w.isRearMounted === rear,
    );
    if (
      !styles.length ||
      local.length !== styles.length ||
      layoutKey(local.map((w) => w.style)) !== layoutKey(styles) ||
      local.some((w) => !remaining.delete(w.instanceId))
    )
      return false;
  }
  return remaining.size === 0;
}
