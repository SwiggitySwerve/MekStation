/**
 * The parts a refit takes off a unit go into stores when it is done, so a later
 * refit or a repair can use them: weapons and other items, actuators, heat
 * sinks, the engine, gyro, cockpit and frames. The last four have names that
 * say what they fit (`ratedEngine.ts`, `spareSystem.ts`); actuators and items
 * record the unit's weight. MekHQ e7adc2c6f Refit.java:2207-2289 (`complete`):
 * no center torso, no limb with a bad hip or shoulder, nothing destroyed.
 * Stores record no damage to a part, so a damaged one is not kept here either.
 * Rounds in a removed bin are not kept yet.
 */
import type { IRefitSpare } from '@/types/campaign/Refit';
import type { UnitState } from '@/unit-editor/unitState';

import { ratedEngineName } from '@/lib/unit-cost/ratedEngine';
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
import { EquipmentCategory } from '@/types/equipment';
import { getHeatSinkEquipment } from '@/utils/equipment/heatSinkEquipmentUtils';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { IRefitDiff } from './refitDiff';

import { partIdFor } from '../partIdentity';
import { myomerKinds } from './refitDiff';
import { placeKey } from './refitSpares';

export { sparesForStores } from './refitSpares';

/** The design as a unit file, which prices and engine names are read from. */
export const designFile = (design: UnitState) =>
  serializeCustomUnitState(design, {
    id: design.id,
    chassis: design.chassis,
    variant: design.model,
    era: '',
  });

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

/** Everything that comes off, one entry for each piece. */
export function takenOff(
  before: UnitState,
  after: UnitState,
  {
    removed,
    oldActuators,
    sinksOut,
    engine,
    gyro,
    cockpit,
    frames,
  }: IRefitDiff,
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
  const item = (
    partId: string,
    partName: string,
    location: string | undefined,
    slots?: readonly number[],
  ): IRefitSpare => ({
    partId: partIdFor(partId),
    partName,
    quantity: 1,
    system: 'item',
    ...(location && { location }),
    ...(slots?.length && { slots }),
    unitTonnage: before.tonnage,
  });
  const sink = getHeatSinkEquipment(before.heatSinkType);
  return [
    ...removed
      .filter(({ category }) => category !== EquipmentCategory.AMMUNITION)
      .map(({ equipmentId, name, location, slots }) =>
        item(equipmentId, name, location, slots),
      ),
    ...oldActuators.map(({ name, location }) => item(name, name, location)),
    // The sinks inside an engine are never hit themselves.
    ...(sink && sinksOut > 0
      ? [
          {
            partId: partIdFor(sink.id),
            partName: sink.name,
            quantity: sinksOut,
            system: 'item' as const,
          },
        ]
      : []),
    ...(engine
      ? spare(
          ratedEngineName(designFile(before)),
          'engine',
          MechLocation.CENTER_TORSO,
        )
      : []),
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
