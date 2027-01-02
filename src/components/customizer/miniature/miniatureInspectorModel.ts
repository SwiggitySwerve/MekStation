/**
 * Pure view model for the editor's live miniature. It reads the current,
 * unsaved design and never invents a placement: an item without a location is
 * passed through without one and counted as unassigned instead.
 */
import type {
  IMiniatureLoadout,
  VoxelDetail,
} from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { mountLabel } from '@/components/gameplay/miniatureWorkshop/loadout/view';

export {
  MINIATURE_DETAILS,
  DEFAULT_MINIATURE_DETAIL,
  DEFAULT_MINIATURE_ANGLE,
  normalizeMiniatureAngle,
} from '@/components/gameplay/miniatureWorkshop/loadout/view';
export const MINIATURE_ROTATE_STEP = 30;

export function buildEditorMiniatureLoadout(
  equipment: readonly IMountedEquipmentInstance[],
  detail: VoxelDetail,
  showInternals: boolean,
  selectedInstanceId: string | null,
): IMiniatureLoadout {
  return {
    equipment,
    detail,
    showInternals,
    selectedInstanceId: selectedInstanceId ?? undefined,
  };
}

/** Items the user still has to place, from the editor's own placement rule. */
export function countUnassigned(
  needingPlacement: readonly IMountedEquipmentInstance[],
): number {
  return needingPlacement.filter((item) => item.location === undefined).length;
}

export function describeSelection(
  item: IMountedEquipmentInstance | undefined,
): string | null {
  return item ? mountLabel(item) : null;
}

export function unassignedMessage(count: number): string {
  if (count === 0) return '';
  return count === 1
    ? '1 unassigned item is not shown on the model.'
    : `${count} unassigned items are not shown on the model.`;
}
