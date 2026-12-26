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
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { PartQuality } from '@/types/campaign/quality/PartQuality';
import type { IRefitOrder, IRefitSpare } from '@/types/campaign/Refit';
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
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
import { damagedPartsAfterRefit } from './refitDamagedParts';
import { myomerKinds } from './refitDiff';

/** `Left Arm` as damage and donor frames name it. */
const placeKey = (place: string): string =>
  place.toLowerCase().replace(/[ -]/g, '_');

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

interface IWornUnit {
  readonly state: IUnitCombatState | undefined;
  readonly limits: IUnitMaxState | undefined;
}

/** The damaged parts the new design no longer has. */
function damageTakenOff(
  { targetDesign }: Pick<IRefitOrder, 'targetDesign'>,
  { state }: IWornUnit,
): IDestroyedComponent[] {
  const damaged = state?.destroyedComponents ?? [];
  if (!targetDesign?.parts) return [...damaged];
  const key = ({ location, slot, name }: IDestroyedComponent) =>
    [location, slot, name].join('|');
  const kept = damagedPartsAfterRefit(damaged, targetDesign.parts).map(key);
  return damaged.filter((one) => {
    const index = kept.indexOf(key(one));
    if (index < 0) return true;
    kept.splice(index, 1);
    return false;
  });
}

/**
 * Whether this damage is the item's own. A slot text does not always lead to the
 * item's id (`ISTargeting Computer`), so its slot counts as well as its name. An
 * older battle names the part without its place.
 */
function isDamageOf(
  { partId, partName, location, slots = [] }: IRefitSpare,
  damage: IDestroyedComponent,
): boolean {
  const placed = damage.location !== 'unknown';
  if (placed && placeKey(damage.location) !== placeKey(location ?? ''))
    return false;
  const at = damage.hits?.map(({ slotIndex }) => slotIndex) ?? [damage.slot];
  return (
    (placed && at.some((slot) => slots.includes(slot))) ||
    [partId, partIdFor(partName)].includes(partIdFor(damage.name))
  );
}

/**
 * Whether what the unit records says this part is whole. `gone` is the damage
 * that came off with the items; one entry explains one item.
 */
function isWhole(
  spare: IRefitSpare,
  { state, limits }: IWornUnit,
  gone: IDestroyedComponent[],
): boolean {
  const { system, location, structure } = spare;
  if (!state || !system || !location) return true;
  const place = placeKey(location);
  const held = state.currentStructurePerLocation?.[place];
  const blownOff =
    held === 0 ||
    (state.destroyedLocations ?? []).some((one) => placeKey(one) === place);
  if (system === 'item') {
    const hit = gone.findIndex((one) => isDamageOf(spare, one));
    if (hit >= 0) gone.splice(hit, 1);
    return hit < 0 && !blownOff;
  }
  const broken = (state.destroyedComponents ?? []).filter(
    (one) => system !== 'frame' || placeKey(one.location) === place,
  );
  const named = (pattern: RegExp) =>
    broken.some(
      ({ name, componentType }) =>
        pattern.test(name) || pattern.test(componentType),
    );
  if (system === 'engine') return !named(/engine/i);
  if (system === 'gyro') return !named(/gyro/i);
  if (system === 'cockpit') return !named(/cockpit/i);
  const full = limits?.maxStructurePerLocation[place] ?? structure ?? 0;
  return (
    !blownOff && (held === undefined || held >= full) && !named(/hip|shoulder/i)
  );
}

/**
 * The lots a finished refit adds to stores, one for each kind of part. The lot
 * is named by the order, so a day saved again adds nothing. An older order
 * lists fewer parts or none.
 */
export function sparesForStores(
  order: Pick<IRefitOrder, 'id' | 'toStores' | 'targetDesign'>,
  unit: IWornUnit & { readonly quality: PartQuality; readonly date: Date },
): readonly IPartsInventoryItem[] {
  const gone = damageTakenOff(order, unit);
  const lots = new Map<string, IPartsInventoryItem>();
  for (const spare of order.toStores ?? []) {
    if (!isWhole(spare, unit, gone)) continue;
    const { partId, partName, quantity, system, unitTonnage } = spare;
    lots.set(partId, {
      inventoryId: `${order.id}-${partId}`,
      partId,
      partName,
      quantity: quantity + (lots.get(partId)?.quantity ?? 0),
      source: 'refit',
      acquiredAt: unit.date.toISOString(),
      // Only what was on the unit is worn as it is.
      ...(system && { quality: unit.quality }),
      ...(unitTonnage !== undefined && { unitTonnage }),
    });
  }
  return Array.from(lots.values());
}
