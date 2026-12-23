/** The editor's leg gear and arms, as the frame rules read them. */
import type { IMechFrameFacts } from '@/types/validation/UnitValidationInterfaces';
import type { UnitState } from '@/unit-editor/unitState';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import {
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';

const TRACK_IDS: ReadonlySet<string> = new Set(['tracks', 'quadvee-wheels']);
const TRACK_NAMES: ReadonlySet<string> = new Set(['tracks', 'quadveewheels']);

/**
 * List each arm's actuators and gear. An arm the design says nothing about
 * has both actuators, as the critical grid shows it (getFixedLimbSlotNames).
 */
function projectArms(
  state: Pick<UnitState, 'configuration' | 'equipment' | 'armActuators'>,
): IMechFrameFacts['arms'] {
  return configurationRegistry
    .getValidLocations(state.configuration)
    .filter(isArmLocation)
    .map((location) => {
      const actuators =
        state.armActuators?.[location as keyof ArmActuatorConfig];
      return {
        location,
        lowerArm: actuators?.lowerArm ?? true,
        hand: actuators?.hand ?? true,
        mounts: state.equipment
          .filter((mount) => mount.location === location)
          .map(({ equipmentId, name }) => ({ equipmentId, name })),
      };
    });
}

/**
 * Count track and talon cells per leg. Talons are mounts; the editor does not
 * model tracks a design was loaded with, so those are read from the source
 * cells it keeps. A track mount counts its leg once even with no slots.
 */
export function projectMechFrame(
  state: Pick<
    UnitState,
    | 'configuration'
    | 'equipment'
    | 'armActuators'
    | 'bvContext'
    | 'unrecoveredCriticalSlots'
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
    arms: projectArms(state),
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
