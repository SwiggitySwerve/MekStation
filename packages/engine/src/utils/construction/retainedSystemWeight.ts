import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { matchSourceMounts } from '@/services/construction/editableMechProjection';
import { getMTFCriticalSlotSystemIdentity } from '@/services/conversion/MTFVocabulary';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  HEAT_SINK_EQUIPMENT_IDS,
  ARMOR_SLOTS_EQUIPMENT_ID,
} from '@/utils/equipment/equipmentConstants';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { RetainedEquipmentWeightInput } from './retainedEquipmentWeight';

import { getEquipmentEntry } from './equipmentBVResolver';
import { getRetainedCombatWeightBreakdown } from './retainedCombatWeight';
import { getRetainedIndustrialWeightBreakdown } from './retainedIndustrialWeight';
import { getSlotParts } from './slotOperations/parts';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
} from './vehicle/powerAmplifier';

// MegaMek 48fcb2f64 TestMek.java:204–222. The editor's energy category
// includes ammo-fed equipment. Sum eligible installations before rounding.
function amplifierWeight({
  engineType,
  equipment,
}: RetainedEquipmentWeightInput): number {
  if (engineType !== EngineType.ICE && engineType !== EngineType.FUEL_CELL)
    return 0;
  let total = 0;
  for (const item of equipment) {
    if (item.category !== EquipmentCategory.ENERGY_WEAPON) continue;
    const native = getEquipmentEntry(item.equipmentId);
    if (
      isPowerAmplifierEnergyWeapon({
        id: item.equipmentId,
        category: item.category,
        name: item.name,
        special: native?.special,
      }) &&
      item.equipmentId !== 'fluid-gun'
    ) {
      total += item.weight;
    }
  }
  return computePowerAmplifierWeight(total);
}

// TestMek.java:816–833 and MiscType.java:544–562. Armor is per cell
// except for the cockpit. A turret charges each carried mount once, at
// its current weight. Markers belonging to removed mounts disappear.
function markerWeightBreakdown({
  criticalSlots,
  equipment,
  originalEquipment = [],
}: RetainedEquipmentWeightInput): {
  readonly armoredComponents: number;
  readonly turretMiscEquipment: number;
} {
  if (
    !criticalSlots ||
    !Object.values(criticalSlots).some((row) =>
      row.some((text) => text && /\((?:ARMORED|T)\)/i.test(text)),
    )
  )
    return { armoredComponents: 0, turretMiscEquipment: 0 };
  const matched = matchSourceMounts(originalEquipment, equipment, getSlotParts);
  const owners = new Map<string, IMountedEquipmentInstance | undefined>();
  originalEquipment.forEach((original, index) => {
    for (const part of getSlotParts(original)) {
      for (const slot of part.slots)
        owners.set(part.location + ':' + slot, matched[index]);
    }
  });
  const turrets = new Set<MechLocation>();
  for (const [key, cells] of Object.entries(criticalSlots)) {
    const location = mapMechLocation(key);
    if (!location) continue;
    for (const text of cells) {
      if (!text) continue;
      const token = parseCriticalSlotToken(text).lookupToken.toLowerCase();
      if (token === 'isheadturret') turrets.add(MechLocation.HEAD);
      if (token === 'isquadturret' || token === 'isshoulderturret')
        turrets.add(location);
    }
  }
  let cockpit = 0,
    armored = 0,
    turretMiscEquipment = 0;
  for (const [key, cells] of Object.entries(criticalSlots)) {
    const location = mapMechLocation(key);
    if (!location) continue;
    const carried = new Set<IMountedEquipmentInstance>();
    for (const [slot, text] of cells.entries()) {
      if (!text) continue;
      const position = location + ':' + slot;
      const mount = owners.get(position);
      if (owners.has(position) && !mount) continue;
      const marker = parseCriticalSlotToken(text);
      if (marker.isArmored) {
        if (getMTFCriticalSlotSystemIdentity(marker.lookupToken) === 'cockpit')
          cockpit = 1;
        else armored += 0.5;
      }
      if (
        turrets.has(location) &&
        marker.isTurretMounted &&
        mount &&
        mount.location === location &&
        mount.category !== EquipmentCategory.AMMUNITION &&
        !HEAT_SINK_EQUIPMENT_IDS.includes(mount.equipmentId) &&
        !mount.equipmentId.startsWith(ARMOR_SLOTS_EQUIPMENT_ID)
      ) {
        carried.add(mount);
      }
    }
    turretMiscEquipment += ceilToHalfTon(
      [...carried].reduce((sum, item) => sum + item.weight, 0) / 10,
    );
  }
  return {
    armoredComponents: armored + cockpit,
    turretMiscEquipment,
  };
}

export interface RetainedSystemWeightBreakdown {
  readonly miscEquipment: number;
  readonly ammo: number;
  readonly powerAmplifiers: number;
  readonly armoredComponents: number;
}

export function getRetainedSystemWeightBreakdown(
  input: RetainedEquipmentWeightInput,
): RetainedSystemWeightBreakdown {
  const markers = markerWeightBreakdown(input);
  const powerAmplifiers = amplifierWeight(input);
  const industrial = getRetainedIndustrialWeightBreakdown(input);
  const combat = getRetainedCombatWeightBreakdown(input);
  return {
    miscEquipment:
      markers.turretMiscEquipment +
      industrial.miscEquipment +
      combat.miscEquipment,
    ammo: industrial.ammo + combat.ammo,
    powerAmplifiers,
    armoredComponents: markers.armoredComponents,
  };
}

export function getRetainedSystemWeight(
  input: RetainedEquipmentWeightInput,
): number {
  const { miscEquipment, ammo, powerAmplifiers, armoredComponents } =
    getRetainedSystemWeightBreakdown(input);
  return miscEquipment + ammo + powerAmplifiers + armoredComponents;
}
