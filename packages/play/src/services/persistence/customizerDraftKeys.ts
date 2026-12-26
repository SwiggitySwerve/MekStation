import { UnitType } from '@/types/unit/BattleMechInterfaces';

export interface CustomizerDraftTarget {
  readonly unitId: string;
  readonly unitType: UnitType;
}

/**
 * The `megamek-*` prefixes name drafts already saved in users' browsers.
 * Renaming one orphans those drafts.
 */
export const DRAFT_PREFIX = {
  unit: 'megamek-unit',
  vehicle: 'megamek-vehicle',
  aerospace: 'megamek-aerospace',
  battleArmor: 'megamek-battlearmor',
  infantry: 'megamek-infantry',
  protoMech: 'megamek-protomech',
} as const;

function getDraftStoragePrefix(unitType: UnitType): string {
  switch (unitType) {
    case UnitType.BATTLEMECH:
    case UnitType.OMNIMECH:
    case UnitType.INDUSTRIALMECH:
      return DRAFT_PREFIX.unit;
    case UnitType.VEHICLE:
    case UnitType.VTOL:
    case UnitType.SUPPORT_VEHICLE:
    case UnitType.GUN_EMPLACEMENT:
    case UnitType.BUILDING:
    case UnitType.HANDHELD_WEAPON:
      return DRAFT_PREFIX.vehicle;
    case UnitType.AEROSPACE:
    case UnitType.CONVENTIONAL_FIGHTER:
    case UnitType.SMALL_CRAFT:
    case UnitType.DROPSHIP:
    case UnitType.JUMPSHIP:
    case UnitType.WARSHIP:
    case UnitType.SPACE_STATION:
      return DRAFT_PREFIX.aerospace;
    case UnitType.BATTLE_ARMOR:
      return DRAFT_PREFIX.battleArmor;
    case UnitType.INFANTRY:
      return DRAFT_PREFIX.infantry;
    case UnitType.PROTOMECH:
      return DRAFT_PREFIX.protoMech;
  }
}

export function getCustomizerDraftStorageKey({
  unitId,
  unitType,
}: CustomizerDraftTarget): string {
  return `${getDraftStoragePrefix(unitType)}-${unitId}`;
}
