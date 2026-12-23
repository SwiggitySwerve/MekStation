import type { TabInfo } from '@/stores/useTabManagerStore';
import type { AerospaceStore } from '@/unit-editor/aerospaceState';
import type { BattleArmorStore } from '@/unit-editor/battleArmorState';
import type { InfantryStore } from '@/unit-editor/infantryState';
import type { ProtoMechStore } from '@/unit-editor/protoMechState';
import type { UnitSaveEditor } from '@/unit-editor/unitSaveStateAdapters';
import type { UnitStore } from '@/unit-editor/unitState';
import type { VehicleStore } from '@/unit-editor/vehicleState';

import { getCapitalShipView } from '@/services/units/unitLoaderService/capitalShipViewRegistry';
import { isReadOnlyUnitDefinition } from '@/services/units/unitLoaderService/definitionTypes';
import { getAerospaceStore } from '@/stores/aerospaceStoreRegistry';
import { getBattleArmorStore } from '@/stores/battleArmorStoreRegistry';
import { getInfantryStore } from '@/stores/infantryStoreRegistry';
import { getProtoMechStore } from '@/stores/protoMechStoreRegistry';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { isEditableAerospace } from '@/types/unit/AerospaceSerialization';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isEditableSmallUnit } from '@/types/unit/SmallUnitSerialization';
import { isVehicleUnitShape } from '@/types/unit/VehicleInterfaces';

import type { TabDisplayInfo } from './tabTypes';

import { isStoredCustomizerDraftModified } from '../shared/customizerDraftStorage';

interface UnitStoreStateLike {
  name?: string;
  isModified?: boolean;
  techBaseMode?: TechBaseMode;
  techBase?: TechBase;
  librarySave?: { id: string; version: number };
}

export function isLibrarySaveSupported(unitType?: UnitType): boolean {
  return (
    unitType === undefined ||
    unitType === UnitType.BATTLEMECH ||
    unitType === UnitType.OMNIMECH ||
    unitType === UnitType.INDUSTRIALMECH ||
    isVehicleUnitShape({ unitType }) ||
    isEditableAerospace({ unitType }) ||
    isEditableSmallUnit({ unitType })
  );
}

export const NO_LIBRARY_SAVE_TARGET_REASON =
  'Select a unit before saving it to the library.';

export function getLibrarySaveDisabledReason(
  tab: Pick<TabInfo, 'unitType'> | null | undefined,
): string | null {
  if (!tab) return NO_LIBRARY_SAVE_TARGET_REASON;
  if (isLibrarySaveSupported(tab.unitType)) return null;
  if (isReadOnlyUnitDefinition(tab))
    return `Library save is not available for ${tab.unitType} units. This view is read-only.`;

  return `Library save is not available for ${tab.unitType} units yet. Your browser draft remains open.`;
}

interface LibrarySaveStore {
  getState():
    | UnitStore
    | VehicleStore
    | AerospaceStore
    | ProtoMechStore
    | BattleArmorStore
    | InfantryStore;
  setState(
    partial: Partial<
      Pick<
        UnitStore,
        | 'chassis'
        | 'model'
        | 'name'
        | 'lastModifiedAt'
        | 'isModified'
        | 'librarySave'
      >
    >,
  ): void;
}

/** Translate existing editor shapes once for all save consumers and serializers. */
export function getLibrarySaveEditor(
  state: ReturnType<LibrarySaveStore['getState']>,
): UnitSaveEditor {
  if ('configuration' in state) return { store: 'battlemech', state };
  if ('aerospaceSubType' in state) return { store: 'aerospace', state };
  if (state.unitType === UnitType.PROTOMECH)
    return { store: 'protomech', state };
  if (state.unitType === UnitType.BATTLE_ARMOR)
    return { store: 'battlearmor', state };
  if (state.unitType === UnitType.INFANTRY) return { store: 'infantry', state };
  return { store: 'vehicle', state };
}

function resolveLibrarySaveStore(tabId: string, unitType?: UnitType) {
  if (!isLibrarySaveSupported(unitType)) return undefined;
  if (unitType === UnitType.PROTOMECH) return getProtoMechStore(tabId);
  if (unitType === UnitType.BATTLE_ARMOR) return getBattleArmorStore(tabId);
  if (unitType === UnitType.INFANTRY) return getInfantryStore(tabId);
  if (unitType && isEditableAerospace({ unitType }))
    return getAerospaceStore(tabId);
  return unitType && isVehicleUnitShape({ unitType })
    ? getVehicleStore(tabId)
    : getUnitStore(tabId);
}

export function getLibrarySaveStore(
  tabId: string,
  unitType?: UnitType,
): LibrarySaveStore | undefined {
  return resolveLibrarySaveStore(tabId, unitType);
}

/** Observe save content without expanding the existing write-store facade. */
export function subscribeToLibrarySaveState(
  tabId: string,
  unitType: UnitType | undefined,
  onChange: () => void,
): () => void {
  return (
    resolveLibrarySaveStore(tabId, unitType)?.subscribe(onChange) ??
    (() => undefined)
  );
}

function getUnitStoreState(
  tabId: string,
  unitType?: UnitType,
): UnitStoreStateLike | undefined {
  if (isReadOnlyUnitDefinition({ unitType })) {
    const view = getCapitalShipView(tabId);
    return { name: view?.name, techBase: view?.techBase, isModified: false };
  }
  return resolveLibrarySaveStore(tabId, unitType)?.getState();
}

export function subscribeToTabDisplayState(
  tab: TabInfo,
  onChange: () => void,
): () => void {
  const store = resolveLibrarySaveStore(tab.id, tab.unitType);
  if (!store) return () => undefined;
  let previous = getTabDisplayState(tab);
  let previousLibrarySave = getUnitStoreState(
    tab.id,
    tab.unitType,
  )?.librarySave;
  return store.subscribe(() => {
    const next = getTabDisplayState(tab);
    const nextLibrarySave = getUnitStoreState(
      tab.id,
      tab.unitType,
    )?.librarySave;
    if (
      previous.name !== next.name ||
      previous.isModified !== next.isModified ||
      previous.techBaseMode !== next.techBaseMode ||
      previousLibrarySave?.id !== nextLibrarySave?.id ||
      previousLibrarySave?.version !== nextLibrarySave?.version
    ) {
      previous = next;
      previousLibrarySave = nextLibrarySave;
      onChange();
    }
  });
}

export function isTabModified(tabId: string, unitType?: UnitType): boolean {
  return (
    getUnitStoreState(tabId, unitType)?.isModified ??
    isStoredCustomizerDraftModified({
      unitId: tabId,
      unitType: unitType ?? UnitType.BATTLEMECH,
    })
  );
}

export function getTabDisplayState(
  tab: TabInfo,
): TabDisplayInfo & { isModified: boolean } {
  const runtimeState = getUnitStoreState(tab.id, tab.unitType);
  return {
    id: tab.id,
    name: runtimeState?.name ?? tab.name,
    isModified: runtimeState?.isModified ?? false,
    techBaseMode:
      runtimeState?.techBaseMode ??
      ((runtimeState?.techBase ?? tab.techBase) === TechBase.CLAN
        ? TechBaseMode.CLAN
        : TechBaseMode.INNER_SPHERE),
  };
}
