import type { UnitState } from '@/unit-editor/unitState';

import { resolveXXLEngineSide } from '@/types/construction/EngineType';
import { withDesignQuirks } from '@/utils/serialization/designQuirks';

import { withCurrentEquipmentIds } from '../utils/currentEquipmentIds';

/** Optional metadata in version-zero drafts: absence means unknown, not a new unit's empty list. */
export function mergeUnitDraftState<T extends UnitState>(
  current: T,
  persisted: Partial<UnitState>,
): T {
  const merged = withCurrentEquipmentIds({ ...current, ...persisted });
  return {
    // A draft stored before quirks sat on mounts still holds them in its file.
    ...withDesignQuirks(
      {
        ...merged,
        // Absent means unedited or unread, never the new store's own.
        quirks: persisted.quirks,
        namedWeaponQuirks: persisted.namedWeaponQuirks,
      },
      persisted.bvContext?.source,
    ),
    // Older drafts hold one XXL name for both sides of the engine.
    engineType: resolveXXLEngineSide(
      merged.engineType,
      merged.componentTechBases.engine,
    ),
    unrecoveredCriticalSlots: persisted.unrecoveredCriticalSlots,
  };
}
