import type { StateCreator } from 'zustand';

import type {
  ICreateForceRequest,
  IForce,
  IUpdateForceRequest,
} from '@/types/force';

import { ForcePosition } from '@/types/force';

import type {
  AssignmentResponse,
  CreateForceResponse,
  DeleteForceResponse,
  ForceStore,
  ListForcesResponse,
  UpdateForceResponse,
  ValidateForceResponse,
} from './useForceStore.types';

import {
  readJson,
  runLoadingStoreAction,
  type LoadingStorePatch,
} from './utils/apiStoreActions';

type ForceSet = Parameters<StateCreator<ForceStore>>[0];
type ForceGet = Parameters<StateCreator<ForceStore>>[1];

type ForceActionSet = (patch: LoadingStorePatch) => void;

function loadingSetter(set: ForceSet): ForceActionSet {
  return (patch) => set(patch);
}

/** Changes of existing forces so far, to notice answers that overlap. */
const changes = { started: 0, finished: 0 };

function loadForcesAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['loadForces'] {
  return async () => {
    await runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const finishedBefore = changes.finished;
        const response = await fetch('/api/forces');
        if (!response.ok) {
          throw new Error('Failed to load forces');
        }
        const data = await readJson<ListForcesResponse>(response);
        // The list may have been read before a change that finished meanwhile.
        if (changes.finished !== finishedBefore) return get().loadForces();
        set({ forces: data.forces, isLoading: false });
      },
      undefined,
    );
  };
}

function createForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['createForce'] {
  return async (request: ICreateForceRequest) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const response = await fetch('/api/forces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        });
        const data = await readJson<CreateForceResponse>(response);
        if (!data.success || !data.id) {
          set({
            error: data.error ?? 'Failed to create force',
            isLoading: false,
          });
          return null;
        }
        await get().loadForces();
        return data.id;
      },
      null,
    );
}

/**
 * Sends one change of existing forces. The answer carries the changed forces,
 * so only those are replaced; the whole list is loaded when the answer lacks
 * one, names one that is not in the list, or another change overlapped.
 */
function changeForces<T extends { success: boolean; error?: string }>(
  set: ForceSet,
  get: ForceGet,
  request: () => Promise<Response>,
  changedForces: (data: T) => readonly IForce[],
  errorMessage: string,
): Promise<boolean> {
  return runLoadingStoreAction(
    loadingSetter(set),
    async () => {
      const alone = changes.started === changes.finished;
      const turn = ++changes.started;
      let data: T;
      try {
        data = await readJson<T>(await request());
      } finally {
        changes.finished++;
      }
      if (!data.success) {
        set({ error: data.error ?? errorMessage, isLoading: false });
        return false;
      }
      const changed = new Map(changedForces(data).map((f) => [f.id, f]));
      const { forces, loadForces } = get();
      const known = forces.filter((force) => changed.has(force.id)).length;
      const overlapped = !alone || changes.started !== turn;
      if (overlapped || known === 0 || known !== changed.size) {
        await loadForces();
      } else {
        set({
          forces: forces.map((force) => changed.get(force.id) ?? force),
          isLoading: false,
        });
      }
      return true;
    },
    false,
  );
}

function updateForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['updateForce'] {
  return (id: string, request: IUpdateForceRequest) =>
    changeForces<UpdateForceResponse>(
      set,
      get,
      () =>
        fetch(`/api/forces/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        }),
      // A new parent also changes the child lists of the old and new parent.
      ({ force }) => (force && request.parentId === undefined ? [force] : []),
      'Failed to update force',
    );
}

function deleteForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['deleteForce'] {
  return async (id: string) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const response = await fetch(`/api/forces/${id}`, { method: 'DELETE' });
        const data = await readJson<DeleteForceResponse>(response);
        if (!data.success) {
          set({
            error: data.error ?? 'Failed to delete force',
            isLoading: false,
          });
          return false;
        }
        if (get().selectedForceId === id) {
          set({ selectedForceId: null });
        }
        await get().loadForces();
        return true;
      },
      false,
    );
}

function assignmentAction(
  set: ForceSet,
  get: ForceGet,
  request: () => Promise<Response>,
  errorMessage: string,
): Promise<boolean> {
  return changeForces<AssignmentResponse>(
    set,
    get,
    request,
    (data) => data.forces ?? [],
    errorMessage,
  );
}

/** One change to a slot, through the assignment route. */
function updateAssignmentRequest(
  assignmentId: string,
  change: { pilotId?: string; unitId?: string; position?: ForcePosition },
): () => Promise<Response> {
  return () =>
    fetch(`/api/forces/assignments/${assignmentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
    });
}

function assignPilotAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignPilot'] {
  return (assignmentId: string, pilotId: string) =>
    assignmentAction(
      set,
      get,
      updateAssignmentRequest(assignmentId, { pilotId }),
      'Failed to assign pilot',
    );
}

function assignUnitAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignUnit'] {
  return (assignmentId: string, unitId: string) =>
    assignmentAction(
      set,
      get,
      updateAssignmentRequest(assignmentId, { unitId }),
      'Failed to assign unit',
    );
}

function assignPilotAndUnitAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignPilotAndUnit'] {
  return (assignmentId: string, pilotId: string, unitId: string) =>
    assignmentAction(
      set,
      get,
      () =>
        fetch(`/api/forces/assignments/${assignmentId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pilotId, unitId }),
        }),
      'Failed to assign',
    );
}

function clearAssignmentAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['clearAssignment'] {
  return (assignmentId: string) =>
    assignmentAction(
      set,
      get,
      () =>
        fetch(`/api/forces/assignments/${assignmentId}`, {
          method: 'DELETE',
        }),
      'Failed to clear assignment',
    );
}

function swapAssignmentsAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['swapAssignments'] {
  return (assignmentId1: string, assignmentId2: string) =>
    assignmentAction(
      set,
      get,
      () =>
        fetch('/api/forces/assignments/swap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assignmentId1, assignmentId2 }),
        }),
      'Failed to swap assignments',
    );
}

function setAssignmentPositionAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['setAssignmentPosition'] {
  return (assignmentId: string, position: ForcePosition) =>
    assignmentAction(
      set,
      get,
      updateAssignmentRequest(assignmentId, { position }),
      'Failed to set position',
    );
}

function promoteToLeadAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['promoteToLead'] {
  return (assignmentId: string) =>
    assignmentAction(
      set,
      get,
      updateAssignmentRequest(assignmentId, { position: ForcePosition.Lead }),
      'Failed to make lead',
    );
}

function validateForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['validateForce'] {
  return async (id: string) => {
    try {
      const response = await fetch(`/api/forces/${id}/validate`);
      if (!response.ok) {
        return null;
      }
      const data = await readJson<ValidateForceResponse>(response);
      const validations = new Map(get().validations);
      validations.set(id, data.validation);
      set({ validations });
      return data.validation;
    } catch {
      return null;
    }
  };
}

function cloneForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['cloneForce'] {
  return async (id: string, newName: string) =>
    runLoadingStoreAction(
      loadingSetter(set),
      async () => {
        const response = await fetch(`/api/forces/${id}/clone`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newName }),
        });
        const data = await readJson<CreateForceResponse>(response);
        if (!data.success || !data.id) {
          set({
            error: data.error ?? 'Failed to clone force',
            isLoading: false,
          });
          return null;
        }
        await get().loadForces();
        return data.id;
      },
      null,
    );
}

export function createForceApiActions(
  set: ForceSet,
  get: ForceGet,
): Pick<
  ForceStore,
  | 'loadForces'
  | 'createForce'
  | 'updateForce'
  | 'deleteForce'
  | 'assignPilot'
  | 'assignUnit'
  | 'assignPilotAndUnit'
  | 'clearAssignment'
  | 'swapAssignments'
  | 'setAssignmentPosition'
  | 'promoteToLead'
  | 'validateForce'
  | 'cloneForce'
> {
  return {
    loadForces: loadForcesAction(set, get),
    createForce: createForceAction(set, get),
    updateForce: updateForceAction(set, get),
    deleteForce: deleteForceAction(set, get),
    assignPilot: assignPilotAction(set, get),
    assignUnit: assignUnitAction(set, get),
    assignPilotAndUnit: assignPilotAndUnitAction(set, get),
    clearAssignment: clearAssignmentAction(set, get),
    swapAssignments: swapAssignmentsAction(set, get),
    setAssignmentPosition: setAssignmentPositionAction(set, get),
    promoteToLead: promoteToLeadAction(set, get),
    validateForce: validateForceAction(set, get),
    cloneForce: cloneForceAction(set, get),
  };
}
