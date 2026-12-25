import type { StateCreator } from 'zustand';

import type {
  ICreateEncounterInput,
  IUpdateEncounterInput,
  ScenarioTemplateType,
} from '@/types/encounter';

import {
  EDIT_ORDER_HEADER,
  encounterPath,
} from '@/services/encounter/encounterApiPath';
import {
  linkEncounterSession,
  completeEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { generateUUID } from '@/utils/uuid';

import type {
  EncounterResponse,
  EncounterStore,
  LaunchEncounterOptions,
  LaunchResponse,
  ListEncountersResponse,
  SeedSamplesResponse,
  ValidationResponse,
} from './useEncounterStoreTypes';

import {
  readJson,
  runLoadingStoreAction,
  type LoadingStorePatch,
} from './utils/apiStoreActions';

type EncounterSet = Parameters<StateCreator<EncounterStore>>[0];
type EncounterGet = Parameters<StateCreator<EncounterStore>>[1];

function loadingSetter(set: EncounterSet): (patch: LoadingStorePatch) => void {
  return (patch) => set(patch);
}

/** Encounter changes sent so far, to notice answers that overlap. */
const changes = { started: 0, finished: 0 };

/** Sends one change and tells whether another one was under way with it. */
async function sendChange<T>(
  request: () => Promise<T>,
): Promise<{ data: T; overlapped: boolean }> {
  const alone = changes.started === changes.finished;
  const turn = ++changes.started;
  try {
    const data = await request();
    return { data, overlapped: !alone || changes.started !== turn };
  } finally {
    changes.finished++;
  }
}

function loadEncountersAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['loadEncounters'] {
  return async () => {
    await runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const finishedBefore = changes.finished;
        const response = await fetch('/api/encounters');
        if (!response.ok) {
          throw new Error('Failed to load encounters');
        }
        const data = await readJson<ListEncountersResponse>(response);
        // The list may have been read before a change that finished meanwhile.
        if (changes.finished !== finishedBefore) return get().loadEncounters();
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
async function reloadEncountersAfterMutation(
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

function createEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['createEncounter'] {
  return async (input: ICreateEncounterInput) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const { data } = await sendChange(async () =>
          readJson<EncounterResponse>(
            await fetch('/api/encounters', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(input),
            }),
          ),
        );
        if (!data.success || !data.id) {
          set({
            error: data.error ?? 'Failed to create encounter',
            isLoading: false,
          });
          return null;
        }
        return (await reloadEncountersAfterMutation(set, get)) ? data.id : null;
      },
      null,
    );
}

/**
 * Sends one change of an existing encounter. The answer carries the changed
 * encounter, so only that one is replaced. The whole list is loaded when the
 * answer lacks it, another change overlapped, or a force it names is missing:
 * only the list tells which force that was.
 */
function changeEncounter(
  set: EncounterSet,
  get: EncounterGet,
  request: () => Promise<Response>,
  errorMessage: string,
): Promise<boolean> {
  return runLoadingStoreAction(
    loadingSetter(set),
    async () => {
      const { data, overlapped } = await sendChange(async () =>
        readJson<EncounterResponse>(await request()),
      );
      if (!data.success) {
        set({ error: data.error ?? errorMessage, isLoading: false });
        return false;
      }
      const saved = data.encounter;
      const { encounters, rawForceIds } = get();
      const others = encounters.filter((e) => e.id !== saved?.id);
      if (
        !saved ||
        overlapped ||
        others.length === encounters.length ||
        saved.playerForce === null ||
        saved.opponentForce === null
      ) {
        return reloadEncountersAfterMutation(set, get);
      }
      set({
        // The list is ordered by the last change.
        encounters: [saved, ...others],
        rawForceIds: {
          ...rawForceIds,
          [saved.id]: {
            playerForceId: saved.playerForce?.forceId ?? null,
            opponentForceId: saved.opponentForce?.forceId ?? null,
          },
        },
        isLoading: false,
        error: null,
      });
      return true;
    },
    false,
  );
}

const RETRY_AFTER_MS = 2000;

/** This page and its number of edits sent, so the server can order them. */
const pageId = generateUUID();
let editsSent = 0;

function encounterPatch(input: IUpdateEncounterInput): RequestInit {
  return {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      [EDIT_ORDER_HEADER]: `${pageId} ${++editsSent}`,
    },
    body: JSON.stringify(input),
  };
}

/**
 * Sends the unsaved settings while the page is being left. Only a keepalive
 * request outlives the page, and browsers refuse one of more than 64 KiB: each
 * setting goes alone, so only a large imported board can still be lost.
 */
export function sendEncounterEditsOnLeave(
  id: string,
  edits: IUpdateEncounterInput,
): void {
  for (const [setting, value] of Object.entries(edits)) {
    void fetch(encounterPath(id), {
      ...encounterPatch({ [setting]: value }),
      keepalive: true,
    }).catch(() => undefined);
  }
}

/** Sends an edit again until the server answers, so a lost connection keeps it. */
function updateEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['updateEncounter'] {
  return (id: string, input: IUpdateEncounterInput) =>
    changeEncounter(
      set,
      get,
      async () => {
        for (;;) {
          try {
            return await fetch(encounterPath(id), encounterPatch(input));
          } catch {
            set({ error: 'The server did not answer. Saving again…' });
            await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
          }
        }
      },
      'Failed to update encounter',
    );
}

function deleteEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['deleteEncounter'] {
  return async (id: string) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const { data } = await sendChange(async () =>
          readJson<EncounterResponse>(
            await fetch(encounterPath(id), {
              method: 'DELETE',
            }),
          ),
        );
        if (!data.success) {
          set({
            error: data.error ?? 'Failed to delete encounter',
            isLoading: false,
          });
          return false;
        }
        if (get().selectedEncounterId === id) {
          set({ selectedEncounterId: null });
        }
        return reloadEncountersAfterMutation(set, get);
      },
      false,
    );
}

function setPlayerForceAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['setPlayerForce'] {
  return (encounterId: string, forceId: string) =>
    changeEncounter(
      set,
      get,
      () =>
        fetch(`${encounterPath(encounterId)}/player-force`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forceId }),
        }),
      'Failed to set player force',
    );
}

function clearPlayerForceAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['clearPlayerForce'] {
  return (encounterId: string) =>
    changeEncounter(
      set,
      get,
      () =>
        fetch(`${encounterPath(encounterId)}/player-force`, {
          method: 'DELETE',
        }),
      'Failed to clear player force',
    );
}

function setOpponentForceAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['setOpponentForce'] {
  return (encounterId: string, forceId: string) =>
    changeEncounter(
      set,
      get,
      () =>
        fetch(`${encounterPath(encounterId)}/opponent-force`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forceId }),
        }),
      'Failed to set opponent force',
    );
}

function clearOpponentForceAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['clearOpponentForce'] {
  return (encounterId: string) =>
    changeEncounter(
      set,
      get,
      () =>
        fetch(`${encounterPath(encounterId)}/opponent-force`, {
          method: 'DELETE',
        }),
      'Failed to clear opponent force',
    );
}

function seedSampleEncountersAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['seedSampleEncounters'] {
  return async () =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const { data } = await sendChange(async () =>
          readJson<SeedSamplesResponse>(
            await fetch('/api/encounters/seed-samples', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
            }),
          ),
        );
        if (!data.success || !data.ids) {
          set({
            error: data.error ?? 'Failed to seed sample encounters',
            isLoading: false,
          });
          return null;
        }
        return (await reloadEncountersAfterMutation(set, get))
          ? data.ids
          : null;
      },
      null,
    );
}

function applyTemplateAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['applyTemplate'] {
  return (encounterId: string, template: ScenarioTemplateType) =>
    changeEncounter(
      set,
      get,
      () =>
        fetch(`${encounterPath(encounterId)}/template`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ template }),
        }),
      'Failed to apply template',
    );
}

function validateEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['validateEncounter'] {
  return async (id: string) => {
    try {
      const response = await fetch(`${encounterPath(id)}/validate`);
      if (!response.ok) {
        return null;
      }
      const data = await readJson<ValidationResponse>(response);
      const validations = new Map(get().validations);
      validations.set(id, data.validation);
      set({ validations });
      return data.validation;
    } catch {
      return null;
    }
  };
}

function launchEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['launchEncounter'] {
  return async (id: string, options?: LaunchEncounterOptions) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const { data } = await sendChange(async () =>
          readJson<LaunchResponse>(
            await fetch(`${encounterPath(id)}/launch`, {
              method: 'POST',
              headers: options
                ? { 'Content-Type': 'application/json' }
                : undefined,
              body: options ? JSON.stringify(options) : undefined,
            }),
          ),
        );
        if (!data.success) {
          set({
            error: data.error ?? 'Failed to launch encounter',
            isLoading: false,
          });
          return null;
        }
        return (await reloadEncountersAfterMutation(set, get))
          ? (data.gameSessionId ?? null)
          : null;
      },
      null,
    );
}

function cloneEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['cloneEncounter'] {
  return async (id: string, newName: string) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const { data } = await sendChange(async () =>
          readJson<EncounterResponse>(
            await fetch(`${encounterPath(id)}/clone`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ newName }),
            }),
          ),
        );
        if (!data.success || !data.id) {
          set({
            error: data.error ?? 'Failed to clone encounter',
            isLoading: false,
          });
          return null;
        }
        return (await reloadEncountersAfterMutation(set, get)) ? data.id : null;
      },
      null,
    );
}

export function createEncounterApiActions(
  set: EncounterSet,
  get: EncounterGet,
): Pick<
  EncounterStore,
  | 'loadEncounters'
  | 'createEncounter'
  | 'updateEncounter'
  | 'deleteEncounter'
  | 'setPlayerForce'
  | 'clearPlayerForce'
  | 'setOpponentForce'
  | 'clearOpponentForce'
  | 'seedSampleEncounters'
  | 'applyTemplate'
  | 'validateEncounter'
  | 'launchEncounter'
  | 'cloneEncounter'
  | 'linkSession'
  | 'completeSession'
> {
  return {
    linkSession: (session) =>
      runLoadingStoreAction(
        loadingSetter(set),
        async () => {
          await sendChange(() => linkEncounterSession(session));
          return reloadEncountersAfterMutation(set, get);
        },
        false,
      ),
    completeSession: (session) =>
      runLoadingStoreAction(
        loadingSetter(set),
        async () => {
          await sendChange(() => completeEncounterSession(session));
          return reloadEncountersAfterMutation(set, get);
        },
        false,
      ),
    loadEncounters: loadEncountersAction(set, get),
    createEncounter: createEncounterAction(set, get),
    updateEncounter: updateEncounterAction(set, get),
    deleteEncounter: deleteEncounterAction(set, get),
    setPlayerForce: setPlayerForceAction(set, get),
    clearPlayerForce: clearPlayerForceAction(set, get),
    setOpponentForce: setOpponentForceAction(set, get),
    clearOpponentForce: clearOpponentForceAction(set, get),
    seedSampleEncounters: seedSampleEncountersAction(set, get),
    applyTemplate: applyTemplateAction(set, get),
    validateEncounter: validateEncounterAction(set, get),
    launchEncounter: launchEncounterAction(set, get),
    cloneEncounter: cloneEncounterAction(set, get),
  };
}
