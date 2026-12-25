import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { equipmentNameResolver } from '@/services/conversion/EquipmentNameResolver';
import { frameSlotToken, isFrameSlotId } from '@/utils/equipment/frameSlots';

import type { IRawSerializedUnit } from '../types';

import { mapMechLocation } from '../componentMappers';
import { getCriticalSlotsForLocation } from '../criticalSlotGrid';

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

/** A persisted draft from before Endo Steel, Ferro-Fibrous and the like became
 * items: it holds their cells as read-only source cells. */
export function draftBeforeFrameSlots(state: UnitState): UnitState {
  const context = state.bvContext;
  if (!context) return state;
  const isFrame = ({ equipmentId }: { readonly equipmentId: string }) =>
    isFrameSlotId(equipmentId);
  const frame = context.equipment.filter(isFrame).flatMap((item) =>
    (item.slots ?? []).map((slot) => ({
      text: frameSlotToken(item.equipmentId) ?? item.name,
      location: item.location as IUnrecoveredCriticalSlot['location'],
      slot,
      kind: item.equipmentId.startsWith('armor')
        ? ('armor-marker' as const)
        : ('structure-marker' as const),
    })),
  );
  if (frame.length === 0) return state;
  const order = Object.keys(context.source.criticalSlots ?? {}).map(
    mapMechLocation,
  );
  const position = (cell: IUnrecoveredCriticalSlot) =>
    order.indexOf(cell.location) * 100 + cell.slot;
  return {
    ...state,
    equipment: state.equipment.filter((item) => !isFrame(item)),
    bvContext: {
      ...context,
      equipment: context.equipment.filter((item) => !isFrame(item)),
      sourceOnlySlots: [...(context.sourceOnlySlots ?? []), ...frame].sort(
        (a, b) => position(a) - position(b),
      ),
    },
  };
}

/** A persisted draft from before read-only source cells were supported.
 * Its only record of unplaced cells is the original loss list. */
export function legacyCriticalSlots(current: UnitState): UnitState {
  const state = draftBeforeFrameSlots(current);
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
