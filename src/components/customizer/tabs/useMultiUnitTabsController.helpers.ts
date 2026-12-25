import type { LoadUnitSource } from '@/components/customizer/dialogs/UnitLoadDialog';
import type { ToastConfig } from '@/components/shared/Toast';
import type { ILoadUnitResult } from '@/services/units/unitLoaderService/types';
import type {
  IExportableUnit,
  IImportHandlers,
  IImportSource,
} from '@/types/vault';
import type { UnitState } from '@/unit-editor/unitState';

import { rememberRecentUnit } from '@/components/desktop/recentUnits';
import { IUnitIndexEntry } from '@/services/core/types';
import {
  unitLoaderService,
  type FamilyEditorState,
} from '@/services/units/unitLoaderService';
import { registerCapitalShipView } from '@/services/units/unitLoaderService/capitalShipViewRegistry';
import { getStoreForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceFromFullState } from '@/stores/aerospaceStoreRegistry';
import { createBattleArmorFromFullState } from '@/stores/battleArmorStoreRegistry';
import { createInfantryFromFullState } from '@/stores/infantryStoreRegistry';
import { createProtoMechFromFullState } from '@/stores/protoMechStoreRegistry';
import { createUnitFromFullState } from '@/stores/unitStoreRegistry';
import {
  useTabManagerStore,
  type TabManagerState,
} from '@/stores/useTabManagerStore';
import { createVehicleFromFullState } from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { type IMechTemplate as UnitTemplate } from '@/unit-editor/unitTemplates';
import { logger } from '@/utils/logger';
import { generateUUID } from '@/utils/uuid';

import { getLibrarySaveStore } from './MultiUnitTabsUnitState';

// A load error may be shown inline instead of creating a dismissible toast.
type ShowToast = (config: Omit<ToastConfig, 'id'>) => void;

interface ManagedTab {
  readonly id: string;
  readonly name: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
}

interface LoadUnitParams {
  readonly unit: IUnitIndexEntry;
  readonly source: LoadUnitSource;
  readonly createTab: (template: UnitTemplate) => string;
  readonly navigateToTab: (tabId: string) => void;
  readonly setIsLoadDialogOpen: (isOpen: boolean) => void;
  readonly setIsLoadingUnit: (isLoading: boolean) => void;
  readonly showToast: ShowToast;
  readonly isCurrent?: () => boolean;
}

type LoadedTab = Parameters<TabManagerState['addTab']>[0];

function openBattleMechState(state: UnitState): LoadedTab {
  createUnitFromFullState(state);
  return {
    id: state.id,
    name: state.name,
    tonnage: state.tonnage,
    techBase: state.techBase,
  };
}

/** Register the admitted family session or capital view; the tab type picks the shell. */
function registerFamilyState(familyState: FamilyEditorState): LoadedTab {
  if (familyState.store === 'capital') {
    const {
      id,
      name,
      tonnage,
      techBase,
      unitType,
      sourceId,
      sourceDefinition,
    } = registerCapitalShipView(familyState.state);
    const librarySource = sourceDefinition
      ? { source: 'custom' as const, id: sourceDefinition.id }
      : { source: 'canonical' as const, id: sourceId };
    return { id, name, tonnage, techBase, unitType, librarySource };
  }
  const state = (
    familyState.store === 'infantry'
      ? createInfantryFromFullState(familyState.state)
      : familyState.store === 'protomech'
        ? createProtoMechFromFullState(familyState.state)
        : familyState.store === 'battlearmor'
          ? createBattleArmorFromFullState(familyState.state)
          : familyState.store === 'vehicle'
            ? createVehicleFromFullState(familyState.state)
            : createAerospaceFromFullState(familyState.state)
  ).getState();
  const { id, name, techBase, unitType } = state;
  const tonnage =
    'tonnage' in state
      ? state.tonnage
      : 'numberOfSquads' in state
        ? 0
        : state.squadSize;
  return { id, name, tonnage, techBase, unitType };
}

/** One message per failure the user can act on differently. */
function loadFailureMessage(
  result: ILoadUnitResult,
  unit: IUnitIndexEntry,
  source: LoadUnitSource,
): string {
  const name = `${unit.chassis} ${unit.variant}`.trim();
  switch (result.errorCode) {
    case 'unsupported-configuration':
      return (
        result.error ?? 'This configuration is not supported by the editor.'
      );
    case 'invalid-definition':
      return 'This library entry contains invalid unit data. Choose another entry or correct the saved definition.';
    case 'unsupported-store-family':
      return 'This unit is for look-up only and cannot be opened in the editor.';
    case 'unknown-family':
      return 'This library entry uses an unknown unit family. Choose another entry or correct the saved definition.';
    case 'family-not-found':
      // A missing family index is retried after a short delay, so this is not
      // permanent and does not tell the user to give up on the family.
      return 'The catalog for this unit family is unavailable right now.';
    case 'not-found':
      // Retrying cannot help: the entry is gone. A bundled unit left the
      // catalog; a saved design left the user's library.
      return `${name} is no longer in the ${source === 'custom' ? 'library' : 'catalog'}.`;
    case 'read-failed':
      // The entry exists but its source could not be read; a retry may work.
      return `Couldn't read ${name}; try again.`;
    default:
      return `Failed to load ${unit.chassis} ${unit.variant}. Please try again.`;
  }
}

/**
 * Restore the saved tabs before another page adds or looks for one: a tab
 * added to the unrestored store would replace the saved list.
 */
export async function hydrateTabs(): Promise<void> {
  if (useTabManagerStore.getState().isLoading) {
    await useTabManagerStore.persist.rehydrate();
  }
}

export async function loadUnitIntoTab({
  unit,
  source,
  navigateToTab,
  setIsLoadDialogOpen,
  setIsLoadingUnit,
  showToast,
  isCurrent = () => true,
}: LoadUnitParams): Promise<void> {
  if (!isCurrent()) return;
  setIsLoadingUnit(true);

  try {
    const result = await unitLoaderService.loadUnit(
      unit.id,
      source,
      unit.family,
    );
    if (!isCurrent()) return;

    const tab =
      result.success && result.state
        ? openBattleMechState(result.state)
        : result.success && result.familyState
          ? registerFamilyState(result.familyState)
          : null;
    if (!tab) {
      showToast({
        message: loadFailureMessage(result, unit, source),
        variant: 'error',
      });
      logger.error('Failed to load unit:', result.error);
      return;
    }

    await hydrateTabs();
    useTabManagerStore.getState().addTab(tab);
    rememberRecentUnit(unit, source, tab.id);

    showToast({
      message: `Unit "${tab.name}" loaded`,
      variant: 'success',
    });

    navigateToTab(tab.id);
    setIsLoadDialogOpen(false);
  } catch (error) {
    if (!isCurrent()) return;
    logger.error('Error loading unit:', error);
    showToast({
      message: 'Failed to load unit. Please try again.',
      variant: 'error',
    });
  } finally {
    if (isCurrent()) setIsLoadingUnit(false);
  }
}

export function buildActiveUnitExportData(
  activeTabId: string | null,
): IExportableUnit | null {
  if (!activeTabId) {
    return null;
  }

  const tab = useTabManagerStore
    .getState()
    .tabs.find((entry) => entry.id === activeTabId);
  if (!tab) return null;
  const unitStore = getLibrarySaveStore(activeTabId, tab.unitType);
  if (!unitStore) {
    return null;
  }

  const state = unitStore.getState();
  return {
    id: activeTabId,
    name: state.name,
    chassis: state.chassis || state.name,
    model: state.model || '',
    data: state,
  };
}

const EDITOR_UNIT_TYPES: ReadonlySet<string> = new Set(Object.values(UnitType));

/** Open vault editor state under a new id, in the store its unit type owns. */
function openImportedState(data: unknown): LoadedTab {
  const imported = data as { readonly unitType?: string };
  const unitType = imported.unitType ?? UnitType.BATTLEMECH;
  const state = {
    ...imported,
    unitType,
    id: generateUUID(),
    isModified: false,
  };
  // Editor state and the editor picker use UnitType names only; a catalog
  // spelling such as 'BattleArmor' would open the BattleMech editor.
  const store = EDITOR_UNIT_TYPES.has(unitType)
    ? getStoreForUnitType(unitType)
    : null;
  if (store === 'battlemech') return openBattleMechState(state as UnitState);
  if (store === null || store === 'capital') {
    throw new Error(`Vault import cannot open ${unitType} units in the editor`);
  }
  return registerFamilyState({ store, state } as FamilyEditorState);
}

export function createUnitImportHandlers(
  tabs: readonly ManagedTab[],
  addTab: (tab: LoadedTab) => void,
): IImportHandlers<IExportableUnit> {
  return {
    checkExists: async (id: string) => tabs.some((tab) => tab.id === id),
    checkNameConflict: async (name: string) => {
      const existing = tabs.find((tab) => tab.name === name);
      return existing ? { id: existing.id, name: existing.name } : null;
    },
    save: async (item: IExportableUnit, _source: IImportSource) => {
      const tab = openImportedState(item.data);
      addTab({ ...tab, name: item.name });
      return tab.id;
    },
  };
}
