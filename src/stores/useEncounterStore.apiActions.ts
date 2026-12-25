import type {
  ICreateEncounterInput,
  IUpdateEncounterInput,
} from '@/types/encounter';

import {
  EDIT_ORDER_HEADER,
  encounterPath,
} from '@/services/encounter/encounterApiPath';
import { linkEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { sendRequest, untilAnswered } from '@/utils/loadJson';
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
  encounterChanges,
  loadEncountersAction,
  readEncounters,
  reloadEncountersAfterMutation,
  type EncounterGet,
  type EncounterSet,
} from './useEncounterStore.loading';
import { readJson, runLoadingStoreAction } from './utils/apiStoreActions';
import { answerFrom, sendOnce } from './utils/lostAnswer';

function createEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['createEncounter'] {
  return async (input: ICreateEncounterInput) =>
    runLoadingStoreAction(
      set,
      async () => {
        const { data } = await encounterChanges.sendChange(async () =>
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

/** Sends one change; when its answer is lost, the list tells what became of it. */
function sendEncounterChange(
  set: EncounterSet,
  request: () => Promise<Response>,
  wasStored: (now: ListEncountersResponse) => boolean,
): Promise<{ data: EncounterResponse; overlapped: boolean }> {
  return encounterChanges.sendChange(() =>
    sendOnce<EncounterResponse>(
      async () => readJson<EncounterResponse>(await request()),
      async () => answerFrom(wasStored(await readEncounters(set))),
      (error) => set({ error, isLoading: false }),
    ),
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
  sending: () => ReturnType<typeof sendEncounterChange>,
  errorMessage: string,
): Promise<boolean> {
  return runLoadingStoreAction(
    set,
    async () => {
      const { data, overlapped } = await sending();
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
      () =>
        encounterChanges.sendChange(async () =>
          readJson<EncounterResponse>(
            await untilAnswered(
              () =>
                sendRequest(
                  'The encounter could not be saved',
                  encounterPath(id),
                  encounterPatch(input),
                ),
              () => set({ error: 'The server did not answer. Saving again…' }),
            ),
          ),
        ),
      'Failed to update encounter',
    );
}

function deleteEncounterAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['deleteEncounter'] {
  return async (id: string) =>
    runLoadingStoreAction(
      set,
      async () => {
        const { data } = await sendEncounterChange(
          set,
          () => fetch(encounterPath(id), { method: 'DELETE' }),
          ({ encounters }) => !encounters.some((one) => one.id === id),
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

/** Sends the force of one side; null leaves the side without one. */
function sendForceChoice(
  set: EncounterSet,
  encounterId: string,
  side: 'player' | 'opponent',
  forceId: string | null,
): ReturnType<typeof sendEncounterChange> {
  const path = `${encounterPath(encounterId)}/${side}-force`;
  return sendEncounterChange(
    set,
    () =>
      fetch(
        path,
        forceId === null
          ? { method: 'DELETE' }
          : {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ forceId }),
            },
      ),
    ({ rawForceIds }) =>
      rawForceIds?.[encounterId]?.[`${side}ForceId`] === forceId,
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
      () => sendForceChoice(set, encounterId, 'player', forceId),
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
      () => sendForceChoice(set, encounterId, 'player', null),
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
      () => sendForceChoice(set, encounterId, 'opponent', forceId),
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
      () => sendForceChoice(set, encounterId, 'opponent', null),
      'Failed to clear opponent force',
    );
}

function seedSampleEncountersAction(
  set: EncounterSet,
  get: EncounterGet,
): EncounterStore['seedSampleEncounters'] {
  return async () =>
    runLoadingStoreAction(
      set,
      async () => {
        const { data } = await encounterChanges.sendChange(async () =>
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
      set,
      async () => {
        const { data } = await encounterChanges.sendChange(async () =>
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
      set,
      async () => {
        const { data } = await encounterChanges.sendChange(async () =>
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
  | 'validateEncounter'
  | 'launchEncounter'
  | 'cloneEncounter'
  | 'linkSession'
> {
  return {
    linkSession: (session) =>
      runLoadingStoreAction(
        set,
        async () => {
          await encounterChanges.sendChange(() =>
            linkEncounterSession(session),
          );
          return reloadEncountersAfterMutation(set, get);
        },
        false,
      ),
    loadEncounters: loadEncountersAction(set),
    createEncounter: createEncounterAction(set, get),
    updateEncounter: updateEncounterAction(set, get),
    deleteEncounter: deleteEncounterAction(set, get),
    setPlayerForce: setPlayerForceAction(set, get),
    clearPlayerForce: clearPlayerForceAction(set, get),
    setOpponentForce: setOpponentForceAction(set, get),
    clearOpponentForce: clearOpponentForceAction(set, get),
    seedSampleEncounters: seedSampleEncountersAction(set, get),
    validateEncounter: validateEncounterAction(set, get),
    launchEncounter: launchEncounterAction(set, get),
    cloneEncounter: cloneEncounterAction(set, get),
  };
}
