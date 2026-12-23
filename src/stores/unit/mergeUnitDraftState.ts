import type { UnitState } from '@/unit-editor/unitState';

import { resolveXXLEngineSide } from '@/types/construction/EngineType';

/** Optional metadata in version-zero drafts: absence means unknown, not a new unit's empty list. */
export function mergeUnitDraftState<T extends UnitState>(
  current: T,
  persisted: Partial<UnitState>,
): T {
  const merged = { ...current, ...persisted };
  return {
    ...merged,
    // Older drafts hold one XXL name for both sides of the engine.
    engineType: resolveXXLEngineSide(
      merged.engineType,
      merged.componentTechBases.engine,
    ),
    unrecoveredCriticalSlots: persisted.unrecoveredCriticalSlots,
  };
}
