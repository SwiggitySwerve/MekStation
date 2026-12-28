/**
 * BattleArmor Record Sheet Data Extractor
 *
 * Produces `IBattleArmorRecordSheetData` from a BattleArmor unit configuration.
 */

import type {
  IRecordSheetEquipment,
  IBattleArmorRecordSheetData,
  IBattleArmorTrooper,
  IRecordSheetSPAEntry,
} from '@/types/printing';

import type { IBaseRecordSheetUnitConfig } from './types';

import { extractHeader } from './dataExtractors';
import {
  type ISimpleEquipmentInput,
  mapSimpleRecordSheetEquipment,
} from './simpleEquipmentMapper';

/**
 * A range prints only if it is longer than the one before
 * (StandardInventoryEntry.java:216-221, MegaMekLab 62bf19360382).
 */
function dashRepeatedRanges(
  item: IRecordSheetEquipment,
): IRecordSheetEquipment {
  const past = (range: number | string, before: number | string) =>
    typeof range === 'number' && typeof before === 'number' && range <= before
      ? '-'
      : range;
  return {
    ...item,
    medium: past(item.medium, item.short),
    long: past(item.long, item.medium),
  };
}

/** BattleArmor-specific unit config fields. */
export interface IBattleArmorUnitConfig extends IBaseRecordSheetUnitConfig {
  armorType?: string;
  capabilities?: IBattleArmorRecordSheetData['capabilities'];
  equipment?: readonly ISimpleEquipmentInput[];
  /** Number of troopers in the squad (2–6 IS, 2–5 Clan). */
  squadSize?: number;
  /** Per-trooper armor pip data. Length should equal squadSize. */
  troopers?: Array<{
    index: number;
    armorPips: number;
    maximumArmorPips: number;
    modularWeapon?: string;
    apWeapon?: string;
    gunnery?: number;
    antiMech?: number;
    specialAbilities?: readonly IRecordSheetSPAEntry[];
  }>;
  manipulators?: { left: string; right: string };
  walkMP?: number;
  jumpMP?: number;
  umuMP?: number;
  vtolMP?: number;
  movementMode?: IBattleArmorRecordSheetData['movementMode'];
}

/**
 * Extract BattleArmor record sheet data.
 *
 * Generates synthetic trooper entries when `troopers` is absent so the
 * renderer always has something to display.
 */
export function extractBattleArmorData(
  unit: IBattleArmorUnitConfig,
  specialAbilities?: readonly IRecordSheetSPAEntry[],
): IBattleArmorRecordSheetData {
  const squadSize = unit.squadSize ?? 4;

  // Build trooper list — fill missing entries with defaults
  const rawTroopers = unit.troopers ?? [];
  const troopers: IBattleArmorTrooper[] = Array.from(
    { length: squadSize },
    (_, i) => {
      const raw = rawTroopers[i];
      return {
        index: i + 1,
        armorPips: raw?.armorPips ?? 4,
        maximumArmorPips: raw?.maximumArmorPips ?? 4,
        modularWeapon: raw?.modularWeapon,
        apWeapon: raw?.apWeapon,
        gunnery: raw?.gunnery ?? 4,
        antiMech: raw?.antiMech ?? 5,
        specialAbilities: raw?.specialAbilities,
      };
    },
  );

  return {
    unitType: 'battlearmor',
    header: extractHeader(unit),
    squadSize,
    troopers,
    armorType: unit.armorType,
    capabilities: unit.capabilities,
    equipment: mapSimpleRecordSheetEquipment(unit.equipment, 'small-unit').map(
      dashRepeatedRanges,
    ),
    manipulators: unit.manipulators ?? { left: 'None', right: 'None' },
    walkMP: unit.walkMP ?? 0,
    jumpMP: unit.jumpMP ?? 0,
    umuMP: unit.umuMP ?? 0,
    vtolMP: unit.vtolMP ?? 0,
    movementMode: unit.movementMode,
    specialAbilities,
  };
}
