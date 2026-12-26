import type { StateCreator } from 'zustand';

import { loadJson } from '@/utils/loadJson';

import type {
  EncounterStore,
  ListEncountersResponse,
} from './useEncounterStoreTypes';

import { runLoadingStoreAction } from './utils/apiStoreActions';
import { createChangeOverlap } from './utils/changeOverlap';

export type EncounterSet = Parameters<StateCreator<EncounterStore>>[0];
export type EncounterGet = Parameters<StateCreator<EncounterStore>>[1];

/** Every change of an encounter is sent through this. */
export const encounterChanges = createChangeOverlap();

let requested = 0;
let shown = 0;

/** Loads every encounter and puts them in the store; fails when it cannot. */
export async function readEncounters(
  set: EncounterSet,
): Promise<ListEncountersResponse> {
  for (;;) {
    const request = ++requested;
    const isStale = encounterChanges.startList();
    const data = await loadJson<ListEncountersResponse>(
      'The encounters could not be loaded',
      '/api/encounters',
    );
    // An older request that answers last has an older list.
    if (request < shown) return data;
    // This one may have been read before a change that finished meanwhile.
    if (isStale()) continue;
    shown = request;
    set({
      encounters: data.encounters,
      rawForceIds: data.rawForceIds ?? {},
      isLoading: false,
    });
    return data;
  }
}

export function loadEncountersAction(
  set: EncounterSet,
): EncounterStore['loadEncounters'] {
  return async () => {
    await runLoadingStoreAction(set, () => readEncounters(set), undefined);
  };
}

/** A saved mutation cannot be retried safely just because its list reload failed. */
export async function reloadEncountersAfterMutation(
  set: EncounterSet,
  get: EncounterGet,
): Promise<boolean> {
  await get().loadEncounters();
  if (get().error === null) return true;
  set({
    error:
      'Encounter saved, but the list could not be refreshed. Reload to see it.',
    isLoading: false,
  });
  return false;
}
