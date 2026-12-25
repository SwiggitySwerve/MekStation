/**
 * Projects the unit loader's mounts onto the miniature's snapshot. The loader
 * owns placement, including facing it recovers from "(R)" critical cells; this
 * only drops what it cannot know. Its `isRearMounted: false` is a default for
 * a mount that no cell or explicit field placed, so that facing stays unknown.
 * Endo Steel, Ferro-Fibrous and other type slots are no fittings; leave them out.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { isFrameSlotId } from '@/utils/equipment/frameSlots';

import type { IMiniatureMount } from '../types';

export function loadedMounts(
  equipment: readonly IMountedEquipmentInstance[],
): readonly IMiniatureMount[] {
  const fittings = equipment.filter(
    ({ equipmentId }) => !isFrameSlotId(equipmentId),
  );
  return fittings.map((mount) => {
    const faced =
      mount.isRearMounted ||
      (mount.location !== undefined && mount.slots !== undefined);
    return {
      instanceId: mount.instanceId,
      equipmentId: mount.equipmentId,
      name: mount.name,
      category: mount.category,
      weight: mount.weight,
      criticalSlots: mount.criticalSlots,
      ...(mount.location !== undefined ? { location: mount.location } : {}),
      ...(faced ? { isRearMounted: mount.isRearMounted } : {}),
      ...(mount.slots ? { slots: mount.slots } : {}),
      ...(mount.splitSlots ? { splitSlots: mount.splitSlots } : {}),
      ...(mount.spreadSlots ? { spreadSlots: mount.spreadSlots } : {}),
    };
  });
}
