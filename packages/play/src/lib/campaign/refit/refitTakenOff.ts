/**
 * The gyro, cockpit and frames a refit takes off a unit go into stores when it
 * is done, under a name that says what they fit (`spareSystem.ts`), so a later
 * refit can use them. MekHQ e7adc2c6f Refit.java:2207-2274 (`complete`): no
 * center torso, no limb with a bad hip or shoulder, nothing destroyed. Stores
 * record no damage to a part, so a damaged one is not kept here either.
 */
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { PartQuality } from '@/types/campaign/quality/PartQuality';
import type { IRefitOrder, IRefitSpare } from '@/types/campaign/Refit';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { UnitState } from '@/unit-editor/unitState';

import {
  spareCockpitName,
  spareFrameName,
  spareGyroName,
} from '@/lib/unit-cost/spareSystem';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  getStructurePoints,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/mechConfigHelpers';

import type { IRefitDiff } from './refitDiff';

import { partIdFor } from '../partIdentity';
import { myomerKinds } from './refitDiff';

/** `Left Arm` as damage and donor frames name it. */
const placeKey = (place: string): string =>
  place.toLowerCase().replace(/[ -]/g, '_');

/** The gyro of this design as a part in stores; undefined without a gyro. */
export const gyroOf = ({ gyroType, engineRating }: UnitState) =>
  spareGyroName(gyroType, engineRating);

export const cockpitOf = ({ cockpitType }: UnitState) =>
  spareCockpitName(cockpitType);

/**
 * The frame of one location. Undefined with a myomer other than triple-strength,
 * which the name does not tell.
 */
export function frameOf(
  design: UnitState,
  location: MechLocation,
): string | undefined {
  const myomer = myomerKinds(design);
  if (myomer.some((kind) => !/^(?:tsm|triple-strength-myomer)$/.test(kind)))
    return undefined;
  const key = placeKey(location).toUpperCase();
  const donor = design.frankenStructure?.typeByLocation?.[key];
  return spareFrameName({
    location,
    tonnage: design.frankenStructure?.locationTonnage?.[key] ?? design.tonnage,
    structure: donor
      ? mapDonorStructureType(donor)
      : design.internalStructureType,
    tripleStrength: myomer.length > 0,
  });
}

/** What comes off that stores can keep. */
export function takenOff(
  before: UnitState,
  after: UnitState,
  { gyro, cockpit, frames }: Pick<IRefitDiff, 'gyro' | 'cockpit' | 'frames'>,
): readonly IRefitSpare[] {
  const spare = (
    partName: string | undefined,
    system: IRefitSpare['system'],
    location: MechLocation,
    more: Partial<IRefitSpare> = {},
  ): readonly IRefitSpare[] =>
    partName
      ? [
          {
            partId: partIdFor(partName),
            partName,
            quantity: 1,
            system,
            location,
            ...more,
          },
        ]
      : [];
  const kept = new Set(
    getLocationsForConfig(after.configuration).filter(
      (place) => !frames.includes(place),
    ),
  );
  return [
    ...(gyro ? spare(gyroOf(before), 'gyro', MechLocation.CENTER_TORSO) : []),
    ...(cockpit ? spare(cockpitOf(before), 'cockpit', MechLocation.HEAD) : []),
    ...getLocationsForConfig(before.configuration)
      .filter((place) => !kept.has(place))
      .filter((place) => place !== MechLocation.CENTER_TORSO)
      .flatMap((place) =>
        spare(frameOf(before, place), 'frame', place, {
          structure: getStructurePoints(before.tonnage, place),
        }),
      ),
  ];
}

interface IWornUnit {
  readonly state: IUnitCombatState | undefined;
  readonly limits: IUnitMaxState | undefined;
}

/** Whether what the unit records says this part is whole. */
function isWhole(
  { system, location, structure }: IRefitSpare,
  { state, limits }: IWornUnit,
): boolean {
  if (!state || !system || !location) return true;
  const place = placeKey(location);
  const broken = (state.destroyedComponents ?? []).filter(
    (one) => system !== 'frame' || placeKey(one.location) === place,
  );
  const named = (pattern: RegExp) =>
    broken.some(
      ({ name, componentType }) =>
        pattern.test(name) || pattern.test(componentType),
    );
  if (system === 'gyro') return !named(/gyro/i);
  if (system === 'cockpit') return !named(/cockpit/i);
  const held = state.currentStructurePerLocation?.[place];
  const full = limits?.maxStructurePerLocation[place] ?? structure ?? 0;
  return (
    !(state.destroyedLocations ?? []).some((one) => placeKey(one) === place) &&
    (held === undefined || held >= full) &&
    !named(/hip|shoulder/i)
  );
}

/** The lots a finished refit adds to stores. None for an older order. */
export function sparesForStores(
  { id, toStores = [] }: Pick<IRefitOrder, 'id' | 'toStores'>,
  unit: IWornUnit & { readonly quality: PartQuality; readonly date: Date },
): readonly IPartsInventoryItem[] {
  return toStores
    .filter((spare) => isWhole(spare, unit))
    .map(({ partId, partName, quantity, system }) => ({
      inventoryId: `${id}-${partId}`,
      partId,
      partName,
      quantity,
      source: 'refit',
      acquiredAt: unit.date.toISOString(),
      // Only what was on the unit is worn as it is.
      ...(system && { quality: unit.quality }),
    }));
}
