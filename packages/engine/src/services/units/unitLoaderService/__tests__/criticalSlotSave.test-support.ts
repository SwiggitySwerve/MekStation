import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { equipmentNameResolver } from '@/services/conversion/EquipmentNameResolver';

import type { IRawSerializedUnit } from '../types';

import { mapMechLocation } from '../componentMappers';
import { getCriticalSlotsForLocation } from '../criticalSlotEquipment';

export const cells = (
  entries: readonly IUnrecoveredCriticalSlot[] | undefined,
): IUnrecoveredCriticalSlot[] =>
  (entries ?? []).map(({ text, location, slot }) => ({ text, location, slot }));
export const byPosition = (entries: readonly IUnrecoveredCriticalSlot[]) =>
  [...entries].sort((a, b) =>
    `${a.location}|${String(a.slot).padStart(2, '0')}|${a.text}`.localeCompare(
      `${b.location}|${String(b.slot).padStart(2, '0')}|${b.text}`,
    ),
  );
/** Phase 1.2.3a: stored placements the editor keeps but cannot edit. */
export const sourceOnly = (state: UnitState) =>
  cells(state.bvContext?.sourceOnlySlots);

/** A persisted draft from before read-only source cells were supported.
 * Its only record of unplaced cells is the original loss list. */
export function legacyCriticalSlots(state: UnitState): UnitState {
  if (!state.bvContext?.sourceOnlySlots) return state;
  const { sourceOnlySlots, ...bvContext } = state.bvContext;
  return {
    ...state,
    bvContext,
    unrecoveredCriticalSlots: [
      ...(state.unrecoveredCriticalSlots ?? []),
      ...sourceOnlySlots.map(({ text, location, slot }) => ({
        text,
        location,
        slot,
      })),
    ],
  };
}

/** Independent observation of the persisted grid, excluding fixed systems. */
export function lostCells(
  source: IRawSerializedUnit,
  reopened: IRawSerializedUnit,
) {
  return Object.entries(source.criticalSlots ?? {}).flatMap(([key, slots]) => {
    const location = mapMechLocation(key);
    if (!location) throw new Error(`Unknown test location ${key}`);
    const after = getCriticalSlotsForLocation(reopened.criticalSlots, location);
    return slots.flatMap((text, slot) =>
      text && !equipmentNameResolver.isSystemComponent(text) && !after?.[slot]
        ? [{ text, location, slot }]
        : [],
    );
  });
}
