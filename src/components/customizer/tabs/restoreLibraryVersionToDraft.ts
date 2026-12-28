import type { StoreApi } from 'zustand';

import type { UnitState, UnitStore } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { EquipmentRegistryNotReadyError } from '@/services/equipment/EquipmentRegistryNotReadyError';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  parseUnit,
  unitLoaderService,
} from '@/services/units/unitLoaderService';
import { runUnitEditTransaction } from '@/stores/unit/unitEditHistory';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import {
  keptJumpJetCells,
  releaseSourceJumpJets,
} from '@/unit-editor/sourceJumpJets';
import {
  getEditableUnitSnapshot,
  getUnitEditFingerprint,
} from '@/unit-editor/unitEditSnapshot';
import {
  mechRulesLevelPatch,
  shownRulesLevel,
} from '@/utils/serialization/unofficialRulesLevel';

export class StaleLibraryRestoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StaleLibraryRestoreError';
  }
}

export interface ILibraryRestoreRequest {
  readonly store: StoreApi<UnitStore>;
  readonly draftId: string;
  readonly libraryId: string;
  readonly version: number;
  readonly isCurrent?: () => boolean;
}

function assertRestoreStillCurrent(
  request: ILibraryRestoreRequest,
  fingerprintAtStart: string,
): void {
  if (
    request.isCurrent?.() === false ||
    request.store.getState().librarySave?.id !== request.libraryId
  ) {
    throw new StaleLibraryRestoreError(
      'This restore request is no longer current.',
    );
  }
  if (getUnitStore(request.draftId) !== request.store) {
    throw new StaleLibraryRestoreError('This unit is no longer open.');
  }
  if (getUnitEditFingerprint(request.store.getState()) !== fingerprintAtStart) {
    throw new StaleLibraryRestoreError(
      'The draft changed while this version was loading. Restore was not applied.',
    );
  }
}

/** Where a design's jets are still locked source cells. */
const jetPlaces = (state: UnitState): string =>
  keptJumpJetCells(state)
    .map(({ location, slot }) => `${location} ${slot}`)
    .toSorted()
    .join();

/** Fetch a library version and apply it as one undoable draft edit. */
export async function restoreLibraryVersionToDraft(
  request: ILibraryRestoreRequest,
): Promise<void> {
  const fingerprintAtStart = getUnitEditFingerprint(request.store.getState());
  const sourceDefinition = request.store.getState().sourceDefinition;
  assertRestoreStillCurrent(request, fingerprintAtStart);

  const versionData = await customUnitApiService.getVersion(
    request.libraryId,
    request.version,
  );
  if (!versionData?.data || versionData.version !== request.version) {
    throw new Error(`Failed to load library version ${request.version}.`);
  }

  assertRestoreStillCurrent(request, fingerprintAtStart);

  const registry = getEquipmentRegistry();
  const outcome = await registry.initialize();
  if (outcome !== 'ready') {
    throw new EquipmentRegistryNotReadyError(
      'restoreLibraryVersionToDraft',
      registry.getError(),
    );
  }
  await getEquipmentLookupService().initialize();
  const serialized = parseUnit(
    versionData.data,
    `library ${request.libraryId} v${request.version}`,
  );
  const normalized = unitLoaderService.mapToUnitState(
    serialized,
    false,
    sourceDefinition,
  );

  assertRestoreStillCurrent(request, fingerprintAtStart);

  runUnitEditTransaction(
    request.store,
    `Restore library v${request.version}`,
    () => {
      const draft = request.store.getState();
      // A version holds its jets as items or as cells of its own source, and
      // the draft keeps its source. Where those cells differ, both sides' jets
      // become items, so none is lost or counted twice.
      const free = jetPlaces(draft) !== jetPlaces(normalized);
      request.store.setState({
        ...getEditableUnitSnapshot(
          free
            ? { ...normalized, ...releaseSourceJumpJets(normalized) }
            : normalized,
        ),
        ...(free ? { bvContext: releaseSourceJumpJets(draft).bvContext } : {}),
        // The draft keeps its own loaded source, so the version's level is
        // stated against that.
        ...mechRulesLevelPatch(draft, shownRulesLevel(normalized)),
        lastModifiedAt: Date.now(),
      });
    },
  );
}
