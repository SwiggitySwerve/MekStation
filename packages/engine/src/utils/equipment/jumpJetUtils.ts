/**
 * Jump Jet Equipment Utilities
 *
 * Functions for creating and managing jump jet equipment.
 * All created items are configuration-based (isRemovable: false).
 */

import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  MiscEquipmentCategory,
  type IMiscEquipment,
} from '@/types/equipment/MiscEquipmentTypes';
import {
  calculateJumpJetWeight,
  JumpJetType,
} from '@/utils/construction/movementCalculations';
import { generateUUID } from '@/utils/uuid';

import {
  createConfigurationMountedEquipment,
  resizeConfigurationEquipment,
} from './configurationMountedEquipment';
import { JUMP_JET_EQUIPMENT_IDS } from './equipmentConstants';

const JUMP_JET_FALLBACKS: Record<string, IMiscEquipment> = {
  'jump-jet-light': {
    id: 'jump-jet-light',
    name: 'Jump Jet (Light)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 0.5,
    criticalSlots: 1,
    costCBills: 200,
    battleValue: 0,
    introductionYear: 2471,
  },
  'jump-jet-medium': {
    id: 'jump-jet-medium',
    name: 'Jump Jet (Medium)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 1.0,
    criticalSlots: 1,
    costCBills: 200,
    battleValue: 0,
    introductionYear: 2471,
  },
  'jump-jet-heavy': {
    id: 'jump-jet-heavy',
    name: 'Jump Jet (Heavy)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 2.0,
    criticalSlots: 1,
    costCBills: 200,
    battleValue: 0,
    introductionYear: 2471,
  },
  'improved-jump-jet-light': {
    id: 'improved-jump-jet-light',
    name: 'Improved Jump Jet (Light)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weight: 1.0,
    criticalSlots: 2,
    costCBills: 500,
    battleValue: 0,
    introductionYear: 3069,
  },
  'improved-jump-jet-medium': {
    id: 'improved-jump-jet-medium',
    name: 'Improved Jump Jet (Medium)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weight: 2.0,
    criticalSlots: 2,
    costCBills: 500,
    battleValue: 0,
    introductionYear: 3069,
  },
  'improved-jump-jet-heavy': {
    id: 'improved-jump-jet-heavy',
    name: 'Improved Jump Jet (Heavy)',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weight: 4.0,
    criticalSlots: 2,
    costCBills: 500,
    battleValue: 0,
    introductionYear: 3069,
  },
  'prototype-improved-jump-jet': {
    id: 'prototype-improved-jump-jet',
    name: 'Prototype Improved Jump Jet',
    category: MiscEquipmentCategory.JUMP_JET,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weight: 0,
    criticalSlots: 1,
    costCBills: 0,
    battleValue: 0,
    introductionYear: 3020,
  },
};

/** The one jump jet whose weight the catalog leaves to the unit's tonnage. */
export const PROTOTYPE_JUMP_JET_ID = 'prototype-improved-jump-jet';

/** The weight of one mounted jet of this item on a 'Mech of `tonnage`. */
export function mountedJumpJetWeight(
  { id, weight }: { readonly id: string; readonly weight: number },
  tonnage: number,
): number {
  return id === PROTOTYPE_JUMP_JET_ID
    ? calculateJumpJetWeight(tonnage, 1, JumpJetType.PROTOTYPE_IMPROVED)
    : weight;
}

export function getJumpJetEquipmentId(
  tonnage: number,
  jumpJetType: JumpJetType,
): string {
  // One catalog item for every tonnage class.
  if (jumpJetType === JumpJetType.PROTOTYPE_IMPROVED)
    return PROTOTYPE_JUMP_JET_ID;
  const isImproved = jumpJetType === JumpJetType.IMPROVED;
  const prefix = isImproved ? 'improved-jump-jet' : 'jump-jet';

  if (tonnage <= 55) return `${prefix}-light`;
  if (tonnage <= 85) return `${prefix}-medium`;
  return `${prefix}-heavy`;
}

export function getJumpJetEquipment(
  tonnage: number,
  jumpJetType: JumpJetType,
): IMiscEquipment | undefined {
  const id = getJumpJetEquipmentId(tonnage, jumpJetType);

  const loader = getEquipmentLoader();
  if (loader.getIsLoaded()) {
    const loaded = loader.getMiscEquipmentById(id);
    if (loaded) return loaded;
  }

  return JUMP_JET_FALLBACKS[id];
}

export function createJumpJetEquipmentList(
  tonnage: number,
  jumpMP: number,
  jumpJetType: JumpJetType,
): IMountedEquipmentInstance[] {
  if (jumpMP <= 0) return [];

  const jetEquip = getJumpJetEquipment(tonnage, jumpJetType);
  if (!jetEquip) return [];

  const result: IMountedEquipmentInstance[] = [];
  for (let i = 0; i < jumpMP; i++) {
    result.push(
      createConfigurationMountedEquipment({
        instanceId: generateUUID(),
        equipmentId: jetEquip.id,
        name: jetEquip.name,
        category: EquipmentCategory.MOVEMENT,
        weight: mountedJumpJetWeight(jetEquip, tonnage),
        criticalSlots: jetEquip.criticalSlots,
        heat: 0,
        techBase: jetEquip.techBase,
      }),
    );
  }
  return result;
}

export function filterOutJumpJets(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (e) => !JUMP_JET_EQUIPMENT_IDS.includes(e.equipmentId),
  );
}

/** The equipment with one jump jet of this type for each jump MP. */
export function resizeJumpJetEquipment(
  equipment: readonly IMountedEquipmentInstance[],
  tonnage: number,
  jumpMP: number,
  jumpJetType: JumpJetType,
): IMountedEquipmentInstance[] {
  return resizeConfigurationEquipment(
    equipment,
    getJumpJetEquipmentId(tonnage, jumpJetType),
    JUMP_JET_EQUIPMENT_IDS,
    jumpMP,
    (missing) => createJumpJetEquipmentList(tonnage, missing, jumpJetType),
  ).map((item) =>
    item.equipmentId === PROTOTYPE_JUMP_JET_ID
      ? {
          ...item,
          weight: mountedJumpJetWeight(
            { id: item.equipmentId, weight: item.weight },
            tonnage,
          ),
        }
      : item,
  );
}
