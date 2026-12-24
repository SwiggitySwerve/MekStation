/**
 * Heat Sink Equipment Utilities
 *
 * Functions for creating and managing heat sink equipment.
 * All created items are configuration-based (isRemovable: false).
 */

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  MiscEquipmentCategory,
  type IMiscEquipment,
} from '@/types/equipment/MiscEquipmentTypes';
import { generateUUID } from '@/utils/uuid';

import { createConfigurationMountedEquipment } from './configurationMountedEquipment';
import { HEAT_SINK_EQUIPMENT_IDS } from './equipmentConstants';

const HEAT_SINK_FALLBACKS: Record<string, IMiscEquipment> = {
  'single-heat-sink': {
    id: 'single-heat-sink',
    name: 'Single Heat Sink',
    category: MiscEquipmentCategory.HEAT_SINK,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    weight: 1.0,
    criticalSlots: 1,
    costCBills: 2000,
    battleValue: 0,
    introductionYear: 2022,
  },
  'double-heat-sink': {
    id: 'double-heat-sink',
    name: 'Double Heat Sink',
    category: MiscEquipmentCategory.HEAT_SINK,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 1.0,
    criticalSlots: 3,
    costCBills: 6000,
    battleValue: 0,
    introductionYear: 2567,
  },
  'clan-double-heat-sink': {
    id: 'clan-double-heat-sink',
    name: 'Double Heat Sink (Clan)',
    category: MiscEquipmentCategory.HEAT_SINK,
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.STANDARD,
    weight: 1.0,
    criticalSlots: 2,
    costCBills: 6000,
    battleValue: 0,
    introductionYear: 2567,
  },
  'compact-heat-sink': {
    id: 'compact-heat-sink',
    name: 'Compact Heat Sink',
    category: MiscEquipmentCategory.HEAT_SINK,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weight: 1.5,
    criticalSlots: 1,
    costCBills: 3000,
    battleValue: 0,
    introductionYear: 3058,
  },
  'laser-heat-sink': {
    id: 'laser-heat-sink',
    name: 'Laser Heat Sink',
    category: MiscEquipmentCategory.HEAT_SINK,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weight: 1.0,
    criticalSlots: 2,
    costCBills: 6000,
    battleValue: 0,
    introductionYear: 3067,
  },
};

export function getHeatSinkEquipmentId(heatSinkType: HeatSinkType): string {
  switch (heatSinkType) {
    case HeatSinkType.SINGLE:
      return 'single-heat-sink';
    case HeatSinkType.DOUBLE_IS:
      return 'double-heat-sink';
    case HeatSinkType.DOUBLE_CLAN:
      return 'clan-double-heat-sink';
    case HeatSinkType.COMPACT:
      return 'compact-heat-sink';
    case HeatSinkType.LASER:
      return 'laser-heat-sink';
    default:
      return 'single-heat-sink';
  }
}

export function getHeatSinkEquipment(
  heatSinkType: HeatSinkType,
): IMiscEquipment | undefined {
  const id = getHeatSinkEquipmentId(heatSinkType);

  const loader = getEquipmentLoader();
  if (loader.getIsLoaded()) {
    const loaded = loader.getMiscEquipmentById(id);
    if (loaded) return loaded;
  }

  return HEAT_SINK_FALLBACKS[id];
}

export function createHeatSinkEquipmentList(
  heatSinkType: HeatSinkType,
  externalCount: number,
): IMountedEquipmentInstance[] {
  if (externalCount <= 0) return [];

  const hsEquip = getHeatSinkEquipment(heatSinkType);
  if (!hsEquip) return [];

  const result: IMountedEquipmentInstance[] = [];
  for (let i = 0; i < externalCount; i++) {
    result.push(
      createConfigurationMountedEquipment({
        instanceId: generateUUID(),
        equipmentId: hsEquip.id,
        name: hsEquip.name,
        category: EquipmentCategory.MISC_EQUIPMENT,
        weight: hsEquip.weight,
        criticalSlots: hsEquip.criticalSlots,
        heat: 0,
        techBase: hsEquip.techBase,
      }),
    );
  }
  return result;
}

export function filterOutHeatSinks(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (e) => !HEAT_SINK_EQUIPMENT_IDS.includes(e.equipmentId),
  );
}

/**
 * The equipment with `externalCount` heat sinks of one type outside the engine.
 * Sinks of that type stay where they are mounted. Too many: those without a
 * place go first, then pod-mounted ones, then the last in the list. Too few:
 * new ones are added without a place. Sinks of another type are replaced.
 */
export function resizeHeatSinkEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  heatSinkType: HeatSinkType,
  externalCount: number,
): IMountedEquipmentInstance[] {
  const id = getHeatSinkEquipmentId(heatSinkType);
  const goesLater = (sink: IMountedEquipmentInstance) =>
    !sink.location ? 0 : sink.isOmniPodMounted ? 1 : 2;
  const same = equipment.filter(({ equipmentId }) => equipmentId === id);
  const removed = new Set(
    same
      .toReversed()
      .toSorted((a, b) => goesLater(a) - goesLater(b))
      .slice(0, Math.max(0, same.length - externalCount)),
  );
  const kept = equipment.filter((item) =>
    item.equipmentId === id
      ? !removed.has(item)
      : !HEAT_SINK_EQUIPMENT_IDS.includes(item.equipmentId),
  );
  return [
    ...kept,
    ...createHeatSinkEquipmentList(heatSinkType, externalCount - same.length),
  ];
}
