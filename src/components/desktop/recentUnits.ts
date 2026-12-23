import type { LoadUnitSource } from '@/components/customizer/dialogs/UnitLoadDialog';
import type { RecentFileUnitType } from '@/components/settings/useElectron';
import type { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

import {
  getStoreForUnitType,
  type UnitEditorStore,
} from '@/services/units/unitLoaderService/definitionTypes';
import { parseUnitReference, unitFamilyKey } from '@/types/unit/UnitIndex';

const RECENT_TYPES: Partial<Record<UnitEditorStore, RecentFileUnitType>> = {
  aerospace: 'Aerospace',
  battlemech: 'BattleMech',
  infantry: 'Infantry',
  protomech: 'ProtoMech',
  vehicle: 'Vehicle',
};

export interface IRecentUnit {
  readonly source: LoadUnitSource;
  readonly id: string;
  readonly family: UnitFamily;
}

/** Read a recent entry's id; null when this version did not write it. */
export function parseRecentUnit(id: string): IRecentUnit | null {
  const match = /^(canonical|custom):(.+)$/.exec(id);
  if (!match) return null;
  const unit = parseUnitReference(match[2]);
  return {
    source: match[1] as LoadUnitSource,
    id: unit.id,
    family: unit.family ?? 'battlemechs',
  };
}

/**
 * Add a library unit to the desktop app's Open Recent list. The entry's path
 * is the tab it opened in, so opening it again can return to that tab.
 */
export function rememberRecentUnit(
  unit: IUnitIndexEntry,
  source: LoadUnitSource,
  tabId: string,
): void {
  const store = getStoreForUnitType(unit.unitType);
  void window.electronAPI?.addRecentFile({
    id: `${source}:${unitFamilyKey(unit.id, unit.family)}`,
    name: unit.chassis,
    variant: unit.variant,
    path: tabId,
    tonnage: unit.tonnage,
    unitType: (store && RECENT_TYPES[store]) ?? 'Unknown',
  });
}
