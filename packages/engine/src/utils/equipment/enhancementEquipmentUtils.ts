/**
 * Movement Enhancement Equipment Utilities
 *
 * Functions for creating and managing MASC, Supercharger, and TSM equipment.
 * All created items are configuration-based (isRemovable: false).
 */

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  getEquipmentCalculatorService,
  VARIABLE_EQUIPMENT,
} from '@/services/equipment/EquipmentCalculatorService';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  MovementEnhancementType,
  TSM_EQUIPMENT_ID,
} from '@/types/construction/MovementEnhancement';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  MiscEquipmentCategory,
  type IMiscEquipment,
} from '@/types/equipment/MiscEquipmentTypes';
import { generateUUID } from '@/utils/uuid';

import { createConfigurationMountedEquipment } from './configurationMountedEquipment';
import { ENHANCEMENT_EQUIPMENT_IDS } from './equipmentConstants';

const ENHANCEMENT_FALLBACKS: Record<string, IMiscEquipment> = {
  masc: {
    id: 'masc',
    name: 'MASC',
    category: MiscEquipmentCategory.MOVEMENT,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 0,
    criticalSlots: 0,
    costCBills: 0,
    battleValue: 0,
    introductionYear: 2740,
    variableEquipmentId: 'masc-is',
  },
  'clan-masc': {
    id: 'clan-masc',
    name: 'MASC (Clan)',
    category: MiscEquipmentCategory.MOVEMENT,
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.STANDARD,
    weight: 0,
    criticalSlots: 0,
    costCBills: 0,
    battleValue: 0,
    introductionYear: 2827,
    variableEquipmentId: 'masc-clan',
  },
  supercharger: {
    id: 'supercharger',
    name: 'Supercharger',
    category: MiscEquipmentCategory.MOVEMENT,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weight: 0,
    criticalSlots: 1,
    costCBills: 0,
    battleValue: 0,
    introductionYear: 3068,
    variableEquipmentId: 'supercharger',
  },
  [TSM_EQUIPMENT_ID]: {
    id: TSM_EQUIPMENT_ID,
    name: 'Triple Strength Myomer',
    category: MiscEquipmentCategory.MYOMER,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 0,
    criticalSlots: 6,
    costCBills: 0,
    battleValue: 0,
    introductionYear: 3050,
    variableEquipmentId: 'tsm',
  },
};

/** The catalog id of the mount the editor creates for an enhancement. It
 * creates none for a Partial Wing: the unit's own wing cells or listed mount
 * stay as they are. */
export function getEnhancementEquipmentId(
  enhancementType: MovementEnhancementType,
  techBase: TechBase,
): string | undefined {
  switch (enhancementType) {
    case MovementEnhancementType.MASC:
      return techBase === TechBase.CLAN ? 'clan-masc' : 'masc';
    case MovementEnhancementType.SUPERCHARGER:
      return 'supercharger';
    case MovementEnhancementType.TSM:
      return TSM_EQUIPMENT_ID;
    case MovementEnhancementType.PARTIAL_WING:
      return undefined;
  }
}

export function getEnhancementEquipment(
  enhancementType: MovementEnhancementType,
  techBase: TechBase,
): IMiscEquipment | undefined {
  const id = getEnhancementEquipmentId(enhancementType, techBase);
  if (!id) return undefined;

  const loader = getEquipmentLoader();
  if (loader.getIsLoaded()) {
    const loaded = loader.getMiscEquipmentById(id);
    if (loaded) return loaded;
  }

  return ENHANCEMENT_FALLBACKS[id];
}

/** The calculator's figures for an enhancement; undefined for any other type. */
function enhancementProperties(
  enhancementType: MovementEnhancementType,
  tonnage: number,
  techBase: TechBase,
  engineWeight?: number,
) {
  const calculator = getEquipmentCalculatorService();

  switch (enhancementType) {
    case MovementEnhancementType.MASC:
      return calculator.calculateProperties(
        techBase === TechBase.CLAN
          ? VARIABLE_EQUIPMENT.MASC_CLAN
          : VARIABLE_EQUIPMENT.MASC_IS,
        { tonnage },
      );
    case MovementEnhancementType.SUPERCHARGER:
      return calculator.calculateProperties(VARIABLE_EQUIPMENT.SUPERCHARGER, {
        engineWeight,
      });
    case MovementEnhancementType.TSM:
      return calculator.calculateProperties(VARIABLE_EQUIPMENT.TSM, {
        tonnage,
      });
    case MovementEnhancementType.PARTIAL_WING:
      return calculator.calculateProperties(VARIABLE_EQUIPMENT.PARTIAL_WING, {
        tonnage,
        techBase,
      });
    default:
      return undefined;
  }
}

/**
 * Calculate enhancement weight based on type and mech parameters.
 * Uses EquipmentCalculatorService with correct formulas:
 * - MASC (IS): tonnage / 20, rounded to nearest whole ton
 * - MASC (Clan): tonnage / 25, rounded to nearest whole ton
 * - Supercharger: engineWeight × 10%, rounded up to 0.5t
 * - TSM: 0
 */
export function calculateEnhancementWeight(
  enhancementType: MovementEnhancementType,
  tonnage: number,
  techBase: TechBase,
  engineWeight: number,
): number {
  return (
    enhancementProperties(enhancementType, tonnage, techBase, engineWeight)
      ?.weight ?? 0
  );
}

/**
 * Calculate enhancement critical slots based on type and mech parameters.
 * Uses EquipmentCalculatorService with correct formulas:
 * - MASC (IS): tonnage / 20, rounded to nearest (same as weight)
 * - MASC (Clan): tonnage / 25, rounded to nearest (same as weight)
 * - Supercharger: 1 (fixed)
 * - TSM: 6 (distributed)
 */
export function calculateEnhancementSlots(
  enhancementType: MovementEnhancementType,
  tonnage: number,
  techBase: TechBase,
  _engineWeight: number,
): number {
  if (enhancementType === MovementEnhancementType.SUPERCHARGER) return 1;
  const slots =
    enhancementProperties(enhancementType, tonnage, techBase)?.criticalSlots ??
    0;
  return enhancementType === MovementEnhancementType.MASC
    ? Math.ceil(slots)
    : slots;
}

export function createEnhancementEquipmentList(
  enhancementType: MovementEnhancementType | null,
  tonnage: number,
  techBase: TechBase,
  engineWeight: number,
): IMountedEquipmentInstance[] {
  if (!enhancementType) return [];

  const equip = getEnhancementEquipment(enhancementType, techBase);
  if (!equip) return [];

  const weight = calculateEnhancementWeight(
    enhancementType,
    tonnage,
    techBase,
    engineWeight,
  );
  const slots = calculateEnhancementSlots(
    enhancementType,
    tonnage,
    techBase,
    engineWeight,
  );

  const category =
    equip.category === MiscEquipmentCategory.MYOMER
      ? EquipmentCategory.MISC_EQUIPMENT
      : EquipmentCategory.MOVEMENT;

  // TSM creates individual slots distributed across locations
  if (enhancementType === MovementEnhancementType.TSM) {
    const result: IMountedEquipmentInstance[] = [];
    for (let i = 0; i < slots; i++) {
      result.push(
        createConfigurationMountedEquipment({
          instanceId: generateUUID(),
          equipmentId: equip.id,
          name: equip.name,
          category,
          weight: 0,
          criticalSlots: 1,
          heat: 0,
          techBase: equip.techBase,
        }),
      );
    }
    return result;
  }

  // MASC and Supercharger are single items
  return [
    createConfigurationMountedEquipment({
      instanceId: generateUUID(),
      equipmentId: equip.id,
      name: equip.name,
      category,
      weight,
      criticalSlots: slots,
      heat: 0,
      techBase: equip.techBase,
    }),
  ];
}

export function filterOutEnhancementEquipment(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (e) => !ENHANCEMENT_EQUIPMENT_IDS.includes(e.equipmentId),
  );
}
