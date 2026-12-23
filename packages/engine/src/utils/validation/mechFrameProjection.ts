/** Leg gear counted from the editor's mounts and unmodelled source cells. */
import type { IMechFrameFacts } from '@/types/validation/UnitValidationInterfaces';
import type { UnitState } from '@/unit-editor/unitState';

import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { isLegLocation } from '@/types/construction/mechConfigHelpers';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';

const TRACK_IDS: ReadonlySet<string> = new Set(['tracks', 'quadvee-wheels']);
const TRACK_NAMES: ReadonlySet<string> = new Set(['tracks', 'quadveewheels']);

/**
 * Count track and talon cells per leg. Talons are mounts; the editor does not
 * model tracks a design was loaded with, so those are read from the source
 * cells it keeps. A track mount counts its leg once even with no slots.
 */
export function projectMechFrame(
  state: Pick<
    UnitState,
    'configuration' | 'equipment' | 'bvContext' | 'unrecoveredCriticalSlots'
  >,
): IMechFrameFacts {
  const cells = [
    ...(state.bvContext?.sourceOnlySlots ?? []),
    ...(state.unrecoveredCriticalSlots ?? []),
  ].map((cell) => ({
    location: cell.location,
    name: parseCriticalSlotToken(cell.text)
      .lookupToken.toLowerCase()
      .replace(/[^a-z]/g, ''),
  }));
  const parts = state.equipment.flatMap((mount) =>
    getSlotParts(mount).map((part) => ({ ...part, id: mount.equipmentId })),
  );
  return {
    configuration: state.configuration,
    legs: configurationRegistry
      .getValidLocations(state.configuration)
      .filter(isLegLocation)
      .map((location) => {
        const here = cells.filter((cell) => cell.location === location);
        const mounted = parts.filter((part) => part.location === location);
        return {
          location,
          tracks:
            here.filter((cell) => TRACK_NAMES.has(cell.name)).length +
            mounted.filter((part) => TRACK_IDS.has(part.id)).length,
          talons:
            here.filter((cell) => cell.name === 'talons').length +
            mounted
              .filter((part) => part.id === 'talons')
              .reduce((sum, part) => sum + part.slots.length, 0),
        };
      }),
  };
}
