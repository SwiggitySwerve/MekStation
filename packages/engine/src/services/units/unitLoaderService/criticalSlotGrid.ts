/** Location and material evidence shared by equipment recovery and armor mass. */
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { frameSlotTokenByName } from '@/utils/equipment/frameSlots';

import type { UnitCriticalSlots } from './criticalSlotRecognitionTypes';

import { mapMechLocation } from './componentMappers';

export function getCriticalSlotsForLocation(
  criticalSlots: UnitCriticalSlots | undefined,
  location: MechLocation | undefined,
): ReadonlyArray<string | null> | undefined {
  if (!criticalSlots || !location) return undefined;
  return Object.entries(criticalSlots).find(
    ([locationKey]) => mapMechLocation(locationKey) === location,
  )?.[1];
}

const markers = vocabulary.criticalSlotMarkers;
type Marker = (typeof markers)[keyof typeof markers];
const byName = new Map(
  Object.entries(markers).map(([name, marker]) => [name.toLowerCase(), marker]),
);

/** Recognition is case-insensitive. Only verbatim marker names survive a save. */
export function getCriticalSlotMarker(token: string): Marker | undefined {
  // Editor saves once wrote the item's name, such as "Endo Steel (IS)", or id.
  return byName.get((frameSlotTokenByName(token) ?? token).toLowerCase());
}

export function isExactCriticalSlotMarker(token: string): boolean {
  return Object.prototype.hasOwnProperty.call(markers, token);
}
