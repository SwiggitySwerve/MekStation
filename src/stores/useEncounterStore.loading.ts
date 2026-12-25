import type { StateCreator } from 'zustand';

import type {
  EncounterStore,
  ListEncountersResponse,
} from './useEncounterStoreTypes';

import {
  readJson,
  runLoadingStoreAction,
  type LoadingStorePatch,
} from './utils/apiStoreActions';
import { createChangeOverlap } from './utils/changeOverlap';

export type EncounterSet = Parameters<StateCreator<EncounterStore>>[0];
export type EncounterGet = Parameters<StateCreator<EncounterStore>>[1];

/** Every change of an encounter is sent through this. */
export const encounterChanges = createChangeOverlap();

export function loadingSetter(
  set: EncounterSet,
): (patch: LoadingStorePatch) => void {
  return (patch) => set(patch);
}

export function loadEncountersAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['loadEncounters'] {
  let requested = 0;
  let shown = 0;
  return async () => {
    const request = ++requested;
    await runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const isStale = encounterChanges.startList();
        const response = await fetch('/api/encounters');
        if (!response.ok) {
          throw new Error('Failed to load encounters');
        }
        const data = await readJson<ListEncountersResponse>(response);
        // An older request that answers last has an older list.
        if (request < shown) return;
        // This one may have been read before a change that finished meanwhile.
        if (isStale()) return get().loadEncounters();
        shown = request;
        set({
          encounters: data.encounters,
          rawForceIds: data.rawForceIds ?? {},
          isLoading: false,
        });
      },
      undefined,
    );
  };
}

/** A saved mutation cannot be retried safely just because its list reload failed. */
export async function reloadEncountersAfterMutation(
  set: EncounterSet,
  get: EncounterGet,
): Promise<boolean> {
  await get().loadEncounters();
  const { error } = get();
  if (error === null) return true;
  set({
    error: `Encounter saved, but the list could not be refreshed. Reload to see it. ${error}`,
    isLoading: false,
  });
  return false;
}
