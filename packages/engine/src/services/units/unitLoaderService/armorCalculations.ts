/**
 * Unit Loader Service - Armor Calculations
 *
 * Functions for calculating armor-related values from unit data.
 *
 * @spec openspec/specs/unit-services/spec.md
 */

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { decodeNativeArmorType } from '@/services/conversion/BlkArmorCodes';
import {
  IArmorAllocation,
  armorLocationsForConfiguration,
  getTotalAllocatedArmor,
} from '@/types/construction/ArmorAllocation';
import {
  ArmorTypeEnum,
  getLoaderArmorPointsPerTon,
  getUniformArmorMassType,
} from '@/types/construction/ArmorType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { calculateArmorWeight } from '@/utils/construction/armorCalculations/weight';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { IRawSerializedUnit } from './types';

import {
  mapMechLocation,
  REAR_ARMOR_FIELD_BY_LOCATION,
} from './componentMappers';
import {
  getCriticalSlotMarker,
  getCriticalSlotsForLocation,
  isExactCriticalSlotMarker,
} from './criticalSlotGrid';
import { resolveExplicitUniformPaidArmorTonnage } from './paidArmorTonnage';

// MtfFile.java:483-525 (48fcb2f64) reads each location's own armor tech.
// Older conversions keep only the integer code. Use a matching material
// marker in that section for mass only, leaving the wire map untouched.
function sectionMaterial(
  code: number,
  side: 'CLAN' | 'INNER_SPHERE' | undefined,
  location: MechLocation,
  grid: IRawSerializedUnit['criticalSlots'],
): ArmorTypeEnum | undefined {
  const type = decodeNativeArmorType(code, side === 'CLAN');
  if (side || !type) return type;
  const clan = decodeNativeArmorType(code, true);
  if (type === clan) return type;
  let resolved: ArmorTypeEnum | undefined;
  for (const cell of getCriticalSlotsForLocation(grid, location) ?? []) {
    if (!cell || !isExactCriticalSlotMarker(cell)) continue;
    const marker = getCriticalSlotMarker(cell);
    if (!marker || marker.kind !== 'armor-marker') continue;
    const material = [type, clan].find(
      (candidate) => candidate === marker.material,
    );
    if (!material) continue;
    if (resolved && resolved !== material) return undefined;
    resolved = material;
  }
  return resolved;
}

// MegaMek 48fcb2f64 TestEntity.java:588-615. A rear face shares its torso's
// material. Round once after adding all sections, even on mixed-tech designs.
function patchworkTonnage(
  allocation: IArmorAllocation,
  configuration: MechConfiguration | undefined,
  armor: NonNullable<IRawSerializedUnit['armor']>,
  grid: IRawSerializedUnit['criticalSlots'],
): number | undefined {
  const rates = new Map<keyof IArmorAllocation, number>();
  for (const [key, code] of Object.entries(armor.typeByLocation ?? {})) {
    const location = mapMechLocation(key);
    if (!location) continue;
    const side = armor.techBaseByLocation?.[key];
    const type = sectionMaterial(code, side, location, grid);
    if (!type || type === ArmorTypeEnum.PATCHWORK) continue;
    const rate = getLoaderArmorPointsPerTon(type);
    rates.set(location, rate);
    const rear = REAR_ARMOR_FIELD_BY_LOCATION[location];
    if (rear) rates.set(rear, rate);
  }
  let tons = 0;
  for (const location of armorLocationsForConfiguration(configuration)) {
    const points = allocation[location];
    if (!points) continue;
    const rate = rates.get(location);
    if (!rate) return undefined;
    tons += points / rate;
  }
  return ceilToHalfTon(tons);
}

export type ArmorCalculationSource = NonNullable<IRawSerializedUnit['armor']>;

/**
 * Calculate armor tonnage strictly from allocated armor points on active
 * configuration locations, ignoring any explicit paid tonnage override.
 * Omitted configuration retains the legacy biped field set and half-ton rounding.
 */
export function calculateAllocatedArmorTonnage(
  allocation: IArmorAllocation,
  armorType: ArmorTypeEnum,
  configuration?: MechConfiguration,
  source?: ArmorCalculationSource,
  grid?: IRawSerializedUnit['criticalSlots'],
): number {
  if (source?.type === 'PATCHWORK') {
    const tons = patchworkTonnage(allocation, configuration, source, grid);
    if (tons !== undefined) return tons;
    // An incomplete map retains the existing display estimate only.
  }
  return calculateArmorWeight(
    getTotalAllocatedArmor(allocation, configuration),
    getUniformArmorMassType(armorType, source?.type),
  );
}

/**
 * Resolve effective BattleMech armor tonnage: explicit uniform `paidTonnage`
 * when present (`TestEntity.java:584-586,1017-1021`), otherwise allocated
 * armor weight from active configuration locations. Patchwork always uses
 * allocated per-location mass.
 */
export function calculateArmorTonnage(
  allocation: IArmorAllocation,
  armorType: ArmorTypeEnum,
  configuration?: MechConfiguration,
  source?: ArmorCalculationSource,
  grid?: IRawSerializedUnit['criticalSlots'],
): number {
  const explicitPaid = resolveExplicitUniformPaidArmorTonnage(
    armorType,
    source,
  );
  if (explicitPaid !== undefined) {
    return explicitPaid;
  }
  return calculateAllocatedArmorTonnage(
    allocation,
    armorType,
    configuration,
    source,
    grid,
  );
}
