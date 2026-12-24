/**
 * The one owner of library saves (the `unit-library-writes` domain-ownership
 * rule): target resolution, serialization, the API write, response validation,
 * the receipt, the store patch, the stale-target and newer-edit checks and the
 * tab rename. The dialog hook only maps the outcome to a toast and dialog state.
 */
import type { TabInfo } from '@/stores/useTabManagerStore';
import type { IUnitContract } from '@/types/contracts';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { classifyCriticalSlotNoticeEntry } from '@/services/units/unitLoaderService/criticalSlotNoticeGroups';
import { CriticalSlotEntrySubkind } from '@/services/units/unitLoaderService/criticalSlotNoticeTypes';
import { getLibrarySaveLineage } from '@/unit-editor/unitSaveLineage';
import {
  createUnitLibrarySaveReceipt,
  isUnitDraftModified,
} from '@/unit-editor/unitSaveState';
import {
  getEditorDraftFingerprint,
  getEditorLibraryFingerprint,
  getEditorLibrarySavePatch,
} from '@/unit-editor/unitSaveStateAdapters';
import { logger } from '@/utils/logger';
import {
  type CustomUnitSaveIdentity,
  getEditorSaveEra,
  serializeCustomUnitState,
  serializeCustomVehicleState,
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';
import { SourceEquipmentRowConflict } from '@/utils/serialization/CustomUnitSerializer.smallUnitMounts';
import { SourceSlotConflict } from '@/utils/serialization/CustomUnitSerializer.sourceCells';

import {
  getLibrarySaveDisabledReason,
  getLibrarySaveEditor,
  getLibrarySaveStore,
} from './MultiUnitTabsUnitState';

export type GetTabById = (tabId: string) => TabInfo | undefined;

type LibrarySaveStore = NonNullable<ReturnType<typeof getLibrarySaveStore>>;

/** Shown when the save throws before the library answers. */
export const LIBRARY_SAVE_FAILED_MESSAGE =
  'Failed to save unit. Please try again.';

/** Why a save could not start; the dialog shows `reason`. */
export type LibrarySaveRefusal = {
  readonly kind: 'refused';
  readonly reason: string;
};

export type LibrarySaveOutcome =
  /** No target, a family without library save, or the store is gone. */
  | LibrarySaveRefusal
  /** API error, a response without id/version, or an unserializable draft. */
  | {
      readonly kind: 'failed';
      readonly message: string;
      /** Another design already has this name; nothing was written. */
      readonly nameTaken?: true;
    }
  /** The library unit moved past this tab's receipt; nothing was written. */
  | {
      readonly kind: 'conflict';
      readonly message: string;
      readonly currentVersion: number;
    }
  | {
      readonly kind: 'saved';
      readonly unitName: string;
      readonly version: number;
      /** Re-checks that the tab still holds this store and the saved content; close-after-save calls it last. */
      readonly stillSaved: () => boolean;
    }
  /** Saved, but the source tab closed, newer draft edits remain, or the browser draft or tab write failed. */
  | {
      readonly kind: 'saved-with-warning';
      readonly unitName: string;
      readonly message: string;
    };

/** Route dialog readiness and writes through the same family serializers. */
export function serializeCustomLibraryState(
  state: ReturnType<LibrarySaveStore['getState']>,
  identity: Omit<CustomUnitSaveIdentity, 'era'> = {
    id: state.id,
    chassis: state.chassis,
    variant: state.model,
  },
): ISerializedUnit | IUnitContract {
  const saveIdentity = {
    ...identity,
    era: getEditorSaveEra(state),
  };
  const editor = getLibrarySaveEditor(state);
  switch (editor.store) {
    case 'battlemech':
      return serializeCustomUnitState(editor.state, saveIdentity);
    case 'vehicle':
      return serializeCustomVehicleState(editor.state, saveIdentity);
    case 'aerospace':
      return serializeCustomAerospaceState(editor.state, saveIdentity);
    case 'infantry':
    case 'battlearmor':
    case 'protomech':
      return serializeCustomSmallUnitState(editor.state, saveIdentity);
    default: {
      const unhandled: never = editor;
      throw new Error(`Unhandled library save editor: ${String(unhandled)}`);
    }
  }
}

/** The store a save for this tab would write, with the names to seed the dialog. */
export function getLibrarySaveTarget(
  tabId: string,
  getTab: GetTabById,
):
  | {
      readonly kind: 'ready';
      readonly store: LibrarySaveStore;
      readonly chassis: string;
      readonly variant: string;
    }
  | LibrarySaveRefusal {
  const disabledReason = getLibrarySaveDisabledReason(getTab(tabId));
  if (disabledReason) return { kind: 'refused', reason: disabledReason };

  const store = getLibrarySaveStore(tabId, getTab(tabId)?.unitType);
  if (!store) {
    return {
      kind: 'refused',
      reason: 'This unit is no longer available to save.',
    };
  }

  const state = store.getState();
  if (
    'unrecoveredCriticalSlots' in state &&
    state.unrecoveredCriticalSlots?.some(
      (entry) =>
        classifyCriticalSlotNoticeEntry(entry, state.bvContext?.source)
          .subkind === CriticalSlotEntrySubkind.TSM,
    )
  ) {
    return {
      kind: 'refused',
      // Also reached by drafts written before myomer recovery: a fresh catalog
      // open installs it, so reopening is the recovery route.
      reason:
        'Saving would drop Triple Strength Myomer. Your draft remains open. Reopen the original design from your library or the catalog in a new tab. If the new tab shows no myomer loss, reapply your edits there.',
    };
  }
  return {
    kind: 'ready',
    store,
    chassis: state.chassis || state.name || 'New Mech',
    variant: state.model || '',
  };
}

/** Whether the current draft serializes; native-family dialogs gate on it. */
export function getLibrarySaveReadiness(
  tabId: string,
  unitType: UnitType | undefined,
): {
  readonly isValid: boolean;
  readonly errorCount: number;
  readonly blockedReason?: string;
} {
  const state = getLibrarySaveStore(tabId, unitType)?.getState();
  if (!state) return { isValid: false, errorCount: 1 };
  try {
    serializeCustomLibraryState(state);
    return { isValid: true, errorCount: 0 };
  } catch (error) {
    if (error instanceof SourceEquipmentRowConflict)
      return { isValid: false, errorCount: 1, blockedReason: error.message };
    logger.warn('Native library payload is not ready to save', error);
    return { isValid: false, errorCount: 1 };
  }
}

function readLibrarySaveReference(result: {
  success: boolean;
  id?: string;
  version?: number;
}): { id: string; version: number } | null {
  if (result.success !== true) return null;
  const { id, version } = result;
  if (typeof id !== 'string' || id.trim().length === 0) return null;
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    return null;
  }
  return { id, version };
}

export async function saveUnitToLibrary(request: {
  readonly tabId: string;
  readonly chassis: string;
  readonly variant: string;
  readonly overwriteId?: string;
  readonly getTab: GetTabById;
  readonly renameTab: (tabId: string, name: string) => void;
}): Promise<LibrarySaveOutcome> {
  const { tabId, chassis, variant, overwriteId, getTab, renameTab } = request;
  const target = getLibrarySaveTarget(tabId, getTab);
  if (target.kind === 'refused') return target;
  const unitStore = target.store;
  const state = unitStore.getState();

  try {
    const identity = {
      id: overwriteId ?? tabId,
      chassis,
      variant,
    };
    const unitName = [chassis, variant].filter(Boolean).join(' ');
    const savedState = {
      ...state,
      chassis,
      model: variant,
      name: unitName,
    };
    // Capture immutable comparison values before awaiting the HTTP boundary.
    const sourceFingerprint = getEditorDraftFingerprint(
      getLibrarySaveEditor(state),
    );
    const savedEditor = getLibrarySaveEditor(savedState);
    const submitted = {
      draft: getEditorDraftFingerprint(savedEditor),
      library: getEditorLibraryFingerprint(savedEditor),
    };
    // The tab keeps the original it wrote, so later saves from it record the
    // same one. Lineage never enters either fingerprint.
    const lineage = getLibrarySaveLineage(state, overwriteId);
    const lineagePatch =
      lineage !== state.sourceDefinition ? { sourceDefinition: lineage } : {};
    const unitData = serializeCustomLibraryState(
      { ...state, ...lineagePatch },
      identity,
    );

    // The legacy API type names persisted data as IFullUnit even though
    // this path writes the canonical ISerializedUnit contract.
    let result;
    // Overwriting the library unit this tab last loaded or saved is a
    // compare-and-swap on that receipt's version. Any other overwrite target
    // was chosen explicitly in the dialog, so it keeps last-writer-wins.
    const baseVersion =
      overwriteId !== undefined && state.librarySave?.id === overwriteId
        ? state.librarySave.version
        : undefined;
    if (overwriteId) {
      result =
        baseVersion === undefined
          ? await customUnitApiService.save(overwriteId, unitData as never)
          : await customUnitApiService.save(
              overwriteId,
              unitData as never,
              undefined,
              baseVersion,
            );
    } else {
      result = await customUnitApiService.create(
        unitData as never,
        chassis,
        variant,
      );
    }

    if (!result.success && result.conflict !== undefined) {
      const { currentVersion } = result.conflict;
      const versionNote =
        baseVersion === undefined
          ? 'while saving'
          : `after this tab's v${baseVersion}`;
      logger.warn(
        `Library overwrite refused: ${overwriteId} is at v${currentVersion} (${versionNote})`,
      );
      return {
        kind: 'conflict',
        currentVersion,
        message: `Unit "${unitName}" was saved as v${currentVersion} from another tab or device ${versionNote}. Nothing was overwritten and your draft is unchanged. Save under a new name to keep both, or open v${currentVersion} from the library to review it first.`,
      };
    }

    if (!result.success) {
      logger.error('Failed to save unit:', result.error);
      return {
        kind: 'failed',
        message: `Failed to save unit: ${result.error}`,
        ...(result.requiresRename ? { nameTaken: true as const } : {}),
      };
    }

    const reference = readLibrarySaveReference(result);
    if (!reference) {
      logger.error('Failed to save unit: library response omitted id/version');
      return {
        kind: 'failed',
        message:
          'The library did not return a saved identity. The draft was not marked as a library save.',
      };
    }

    const targetStillOpen = () => {
      const tab = getTab(tabId);
      return (
        Boolean(tab) && getLibrarySaveStore(tabId, tab?.unitType) === unitStore
      );
    };
    const warning = (message: string): LibrarySaveOutcome => ({
      kind: 'saved-with-warning',
      unitName,
      message,
    });
    const unavailableMessage = `Unit "${unitName}" saved, but its source tab is no longer open.`;
    if (!targetStillOpen()) return warning(unavailableMessage);

    const stillCurrent = !isUnitDraftModified(
      () =>
        getEditorDraftFingerprint(getLibrarySaveEditor(unitStore.getState())),
      sourceFingerprint,
    );
    const librarySave = createUnitLibrarySaveReceipt(reference, submitted);
    const identityPatch = stillCurrent
      ? {
          chassis,
          model: variant,
          name: unitName,
          lastModifiedAt: Date.now(),
        }
      : {};
    let browserSaveFailed = false;
    try {
      // One write keeps identity and receipt together. Zustand retains this
      // confirmed receipt in memory even when browser persistence throws.
      unitStore.setState({
        ...identityPatch,
        ...lineagePatch,
        ...getEditorLibrarySavePatch(
          getLibrarySaveEditor({
            ...unitStore.getState(),
            ...identityPatch,
          }),
          librarySave,
        ),
      });
    } catch (error) {
      browserSaveFailed = true;
      logger.error('Library saved but browser draft write failed:', error);
    }
    const contentStillSaved = () =>
      !getEditorLibrarySavePatch(
        getLibrarySaveEditor(unitStore.getState()),
        librarySave,
      ).isModified;
    if (targetStillOpen() && contentStillSaved()) {
      try {
        renameTab(tabId, unitName);
      } catch (error) {
        browserSaveFailed = true;
        logger.error('Library saved but browser tab write failed:', error);
      }
    }
    if (browserSaveFailed) {
      return warning(
        `Unit "${unitName}" saved to the library as v${reference.version}, but the browser draft save failed. Keep this tab open and retry the browser draft.`,
      );
    }

    if (!targetStillOpen()) return warning(unavailableMessage);

    if (!contentStillSaved()) {
      return warning(
        `Unit "${unitName}" saved, but newer browser draft changes remain.`,
      );
    }

    return {
      kind: 'saved',
      unitName,
      version: reference.version,
      stillSaved: () => targetStillOpen() && contentStillSaved(),
    };
  } catch (error) {
    if (
      error instanceof SourceSlotConflict ||
      error instanceof SourceEquipmentRowConflict
    )
      return { kind: 'refused', reason: error.message };
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown save error';
    logger.error('Failed to save unit:', errorMessage);
    return { kind: 'failed', message: LIBRARY_SAVE_FAILED_MESSAGE };
  }
}

/**
 * Makes a stored version of a library unit its newest version; the server keeps
 * the one it replaces. An open editor tab still holds the older receipt, so its
 * next save is refused as stale instead of overwriting the restored version.
 * `baseVersion` is the current version the caller was showing: the server
 * refuses the restore if the unit has been saved since.
 */
export function restoreLibraryVersion(
  unitId: string,
  version: number,
  baseVersion: number,
): ReturnType<typeof customUnitApiService.revert> {
  return customUnitApiService.revert(unitId, version, undefined, baseVersion);
}
