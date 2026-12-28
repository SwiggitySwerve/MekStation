/**
 * Data Extractors
 *
 * Functions to extract record sheet data from unit configurations.
 */

import { LOCATION_SLOT_COUNTS } from '@/types/construction/CriticalSlotAllocation';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';
import {
  type IRecordSheetHeader,
  type IRecordSheetMovement,
  type IRecordSheetHeatSinks,
  type ILocationCriticals,
  type IRecordSheetCriticalSlot,
} from '@/types/printing';
import { isUnhittableSlotName } from '@/utils/equipment/unhittableSlots';
import { getLocationsForMechType } from '@/utils/mech/mechLocationRegistry';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { IUnitConfig } from './types';

import {
  getFixedSlotContent,
  getEngineSlots,
  getGyroSlots,
  formatEngineName,
} from './criticalSlotUtils';
import { getMechType } from './mechTypeUtils';

export { extractArmor } from './dataExtractors.armor';
export { extractStructure } from './dataExtractors.structure';
export { extractEquipment } from './dataExtractors.equipment';

/**
 * Extract header data
 */
export interface IRecordSheetHeaderSource {
  readonly name: string;
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly rulesLevel: string;
  readonly era: string;
  readonly role?: string;
  readonly engineDescription?: string;
  readonly battleValue?: number;
  readonly cost?: number;
}

export function extractHeader(
  unit: IRecordSheetHeaderSource,
): IRecordSheetHeader {
  return {
    unitName: unit.name || composeUnitName(unit.chassis, unit.model),
    chassis: unit.chassis,
    model: unit.model,
    tonnage: unit.tonnage,
    techBase: unit.techBase,
    rulesLevel: unit.rulesLevel,
    era: unit.era,
    role: unit.role,
    ...(unit.engineDescription !== undefined
      ? { engineDescription: unit.engineDescription }
      : {}),
    // A failed or missing BV stays absent like cost; 0 would read as computed.
    ...(typeof unit.battleValue === 'number' &&
    Number.isFinite(unit.battleValue)
      ? { battleValue: unit.battleValue }
      : {}),
    // Not available stays absent; 0 would read as a computed zero-C-bill unit.
    ...(unit.cost !== undefined ? { cost: unit.cost } : {}),
  };
}

/**
 * Extract movement data
 */
export function extractMovement(unit: IUnitConfig): IRecordSheetMovement {
  const enhancements = unit.enhancements || [];
  return {
    walkMP: unit.movement.walkMP,
    runMP: unit.movement.runMP,
    jumpMP: unit.movement.jumpMP,
    jumpJets: unit.movement.jumpJets,
    hasMASC: enhancements.includes('MASC'),
    hasTSM: enhancements.includes('TSM'),
    hasSupercharger: enhancements.includes('Supercharger'),
  };
}

/**
 * Extract heat sink data
 */
export function extractHeatSinks(unit: IUnitConfig): IRecordSheetHeatSinks {
  const isDouble = unit.heatSinks.type.toLowerCase().includes('double');
  const capacity = unit.heatSinks.count * (isDouble ? 2 : 1);
  const integrated = Math.floor(unit.engine.rating / 25);

  return {
    type: unit.heatSinks.type,
    count: unit.heatSinks.count,
    capacity,
    integrated: Math.min(integrated, unit.heatSinks.count),
    external: Math.max(0, unit.heatSinks.count - integrated),
  };
}

/**
 * Extract critical slots data with fixed equipment (engine, gyro, actuators, etc.)
 * Configuration-aware: returns appropriate locations for biped, quad, tripod, etc.
 */
export function extractCriticals(
  unit: IUnitConfig,
): readonly ILocationCriticals[] {
  const mechType = getMechType(unit.configuration);

  // Get locations based on mech configuration
  const locations = getLocationsForMechType(mechType);

  // Calculate engine slot requirements
  const engineSlots = getEngineSlots(
    unit.engine.type,
    unit.engine.rating,
    unit.techBase,
    unit.tonnage,
  );
  const gyroSlots = getGyroSlots(unit.gyro.type);
  const engineName = formatEngineName(unit.engine.type);

  return locations.map((loc) => {
    const slotCount = LOCATION_SLOT_COUNTS[loc];
    const userSlots = unit.criticalSlots?.[loc] || [];
    // A complete resolved table already includes the design's actual systems.
    // Keep inferred fixed slots only for legacy callers without that table.
    const hasResolvedTable = userSlots.length === slotCount;

    // Start with empty slots array
    const slots: IRecordSheetCriticalSlot[] = [];

    // Fill slots with fixed equipment first, then user equipment
    for (let i = 0; i < slotCount; i++) {
      let fixedContent = hasResolvedTable
        ? null
        : getFixedSlotContent(loc, i, engineSlots, gyroSlots);
      if (fixedContent === 'ENGINE_PLACEHOLDER') {
        fixedContent = engineName;
      }
      const userSlot = userSlots[i];

      if (fixedContent) {
        slots.push({
          slotNumber: i + 1,
          content: fixedContent,
          isSystem: true,
          isHittable: true,
          isRollAgain: false,
        });
      } else if (userSlot?.content) {
        // Determine if this equipment is unhittable (Endo Steel, Ferro-Fibrous, CASE, TSM, etc.)
        const isUnhittable = isUnhittableSlotName(userSlot.content);
        slots.push({
          slotNumber: i + 1,
          content: userSlot.content,
          isSystem: userSlot.isSystem || false,
          isHittable: !isUnhittable,
          isRollAgain: false,
          equipmentId: userSlot.equipmentId,
        });
      } else {
        // Empty slot - Roll Again
        slots.push({
          slotNumber: i + 1,
          content: '',
          isSystem: false,
          isHittable: true,
          isRollAgain: true,
        });
      }
    }

    return {
      location: loc,
      abbreviation: LOCATION_ABBREVIATION_MAP[loc],
      slots,
    };
  });
}
