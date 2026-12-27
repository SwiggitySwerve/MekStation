/** A one-section right arm probe table and its guns. */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';

import { ChassisSource } from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';

export const probeTable = (
  hardpoints: readonly ISeatHardpoint[],
): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.PREPARED_BODY,
  configuration: MechConfiguration.BIPED,
  sections: [SectionId.RIGHT_FOREARM],
  joints: [],
  hardpoints,
});

export const mount = (
  instanceId: string,
  equipmentId: string,
  name: string,
  weight: number,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  weight,
  location: MechLocation.RIGHT_ARM,
});
export const laser = (id: string) =>
  mount(id, 'medium-laser', 'Medium Laser', 1);
export const cannon = (id: string) => mount(id, 'ac-20', 'AC/20', 14);

/** Every order of the list, duplicates included. */
export const orders = <T>(list: readonly T[]): T[][] =>
  list.length < 2
    ? [[...list]]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
          first,
          ...rest,
        ]),
      );
