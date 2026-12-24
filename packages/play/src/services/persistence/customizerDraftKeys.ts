import { UnitType } from '@/types/unit/BattleMechInterfaces';

export interface CustomizerDraftTarget {
  readonly unitId: string;
  readonly unitType: UnitType;
}

/**
 * The `megamek-*` prefixes name drafts already saved in users' browsers.
 * Renaming one orphans those drafts.
 */
function getDraftStoragePrefix(unitType: UnitType): string {
  switch (unitType) {
    case UnitType.BATTLEMECH:
    case UnitType.OMNIMECH:
    case UnitType.INDUSTRIALMECH:
      return 'megamek-unit';
    case UnitType.VEHICLE:
    case UnitType.VTOL:
    case UnitType.SUPPORT_VEHICLE:
    case UnitType.GUN_EMPLACEMENT:
    case UnitType.BUILDING:
    case UnitType.HANDHELD_WEAPON:
      return 'megamek-vehicle';
    case UnitType.AEROSPACE:
    case UnitType.CONVENTIONAL_FIGHTER:
    case UnitType.SMALL_CRAFT:
    case UnitType.DROPSHIP:
    case UnitType.JUMPSHIP:
    case UnitType.WARSHIP:
    case UnitType.SPACE_STATION:
      return 'megamek-aerospace';
    case UnitType.BATTLE_ARMOR:
      return 'megamek-battlearmor';
    case UnitType.INFANTRY:
      return 'megamek-infantry';
    case UnitType.PROTOMECH:
      return 'megamek-protomech';
  }
}

export function getCustomizerDraftStorageKey({
  unitId,
  unitType,
}: CustomizerDraftTarget): string {
  return `${getDraftStoragePrefix(unitType)}-${unitId}`;
}
