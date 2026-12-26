import type { StateCreator } from 'zustand';

import type {
  IAssignment,
  ICreateForceRequest,
  IForce,
  IUpdateForceRequest,
} from '@/types/force';

import { ForcePosition } from '@/types/force';
import { loadJson } from '@/utils/loadJson';

import type {
  AssignmentResponse,
  CreateForceResponse,
  DeleteForceResponse,
  ForceStore,
  ListForcesResponse,
  UpdateForceResponse,
  ValidateForceResponse,
} from './useForceStore.types';

import { readJson, runLoadingStoreAction } from './utils/apiStoreActions';
import { createChangeOverlap } from './utils/changeOverlap';
import { answerFrom, holds, sendOnce } from './utils/lostAnswer';

type ForceSet = Parameters<StateCreator<ForceStore>>[0];
type ForceGet = Parameters<StateCreator<ForceStore>>[1];

const { sendChange, startList } = createChangeOverlap();

/** Loads every force and puts them in the store; fails when it cannot. */
async function readForces(set: ForceSet): Promise<readonly IForce[]> {
  for (;;) {
    const isStale = startList();
    const { forces } = await loadJson<ListForcesResponse>(
      'The forces could not be loaded',
      '/api/forces',
    );
    // The list may have been read before a change that finished meanwhile.
    if (isStale()) continue;
    set({ forces, isLoading: false });
    return forces;
  }
}

function loadForcesAction(set: ForceSet): ForceStore['loadForces'] {
  return async () => {
    await runLoadingStoreAction(set, () => readForces(set), undefined);
  };
}

function createForceAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['createForce'] {
  return async (request: ICreateForceRequest) =>
    runLoadingStoreAction(
      set,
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

/** Whether a change was stored, by the forces as they are now and were before. */
type WasStored = (now: readonly IForce[], before: readonly IForce[]) => boolean;

type ChangeAnswer = ReturnType<typeof answerFrom>;

/** Sends one change; when its answer is lost, the list tells what became of it. */
function sendForceChange<T extends ChangeAnswer>(
  set: ForceSet,
  get: ForceGet,
  request: () => Promise<Response>,
  wasStored: WasStored,
): Promise<{ data: T; overlapped: boolean }> {
  const before = get().forces;
  return sendChange(() =>
    sendOnce<T>(
      async () => readJson<T>(await request()),
      async () => answerFrom(wasStored(await readForces(set), before)) as T,
      (error) => set({ error, isLoading: false }),
    ),
  );
}

const slotOf = (
  forces: readonly IForce[],
  id: string,
): IAssignment | undefined =>
  forces.flatMap(({ assignments }) => assignments).find((one) => one.id === id);

/**
 * Sends one change of existing forces. The answer carries the changed forces,
 * so only those are replaced; the whole list is loaded when the answer lacks
 * one, names one that is not in the list, or another change overlapped.
 */
function changeForces<T extends ChangeAnswer>(
  set: ForceSet,
  get: ForceGet,
  request: () => Promise<Response>,
  wasStored: WasStored,
  changedForces: (data: T) => readonly IForce[],
  errorMessage: string,
): Promise<boolean> {
  return runLoadingStoreAction(
    set,
    async () => {
      const { data, overlapped } = await sendForceChange<T>(
        set,
        get,
        request,
        wasStored,
      );
      if (!data.success) {
        set({ error: data.error ?? errorMessage, isLoading: false });
        return false;
      }
      const changed = new Map(changedForces(data).map((f) => [f.id, f]));
      const { forces, loadForces } = get();
      const known = forces.filter((force) => changed.has(force.id)).length;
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
      (now) =>
        holds(
          now.find((force) => force.id === id),
          request,
        ),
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
      set,
      async () => {
        const { data } = await sendForceChange<DeleteForceResponse>(
          set,
          get,
          () => fetch(`/api/forces/${id}`, { method: 'DELETE' }),
          (now) => !now.some((force) => force.id === id),
        );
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
  wasStored: WasStored,
  errorMessage: string,
): Promise<boolean> {
  return changeForces<AssignmentResponse>(
    set,
    get,
    request,
    wasStored,
    (data) => data.forces ?? [],
    errorMessage,
  );
}

type SlotChange = Partial<Pick<IAssignment, 'pilotId' | 'unitId' | 'position'>>;

/** One change to a slot, through the assignment route. */
function changeSlot(
  set: ForceSet,
  get: ForceGet,
  assignmentId: string,
  change: SlotChange,
  errorMessage: string,
): Promise<boolean> {
  return assignmentAction(
    set,
    get,
    () =>
      fetch(`/api/forces/assignments/${assignmentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change),
      }),
    (now) => holds(slotOf(now, assignmentId), change),
    errorMessage,
  );
}

function assignPilotAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignPilot'] {
  return (assignmentId: string, pilotId: string) =>
    changeSlot(set, get, assignmentId, { pilotId }, 'Failed to assign pilot');
}

function assignUnitAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignUnit'] {
  return (assignmentId: string, unitId: string) =>
    changeSlot(set, get, assignmentId, { unitId }, 'Failed to assign unit');
}

function assignPilotAndUnitAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['assignPilotAndUnit'] {
  return (assignmentId: string, pilotId: string, unitId: string) =>
    changeSlot(set, get, assignmentId, { pilotId, unitId }, 'Failed to assign');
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
      (now) =>
        holds(slotOf(now, assignmentId), { pilotId: null, unitId: null }),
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
      (now, before) => {
        const has = (id: string, other: string): boolean => {
          const was = slotOf(before, other);
          const { pilotId, unitId } = was ?? {};
          return !!was && holds(slotOf(now, id), { pilotId, unitId });
        };
        return (
          has(assignmentId1, assignmentId2) && has(assignmentId2, assignmentId1)
        );
      },
      'Failed to swap assignments',
    );
}

function setAssignmentPositionAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['setAssignmentPosition'] {
  return (assignmentId: string, position: ForcePosition) =>
    changeSlot(set, get, assignmentId, { position }, 'Failed to set position');
}

function promoteToLeadAction(
  set: ForceSet,
  get: ForceGet,
): ForceStore['promoteToLead'] {
  return (assignmentId: string) =>
    changeSlot(
      set,
      get,
      assignmentId,
      { position: ForcePosition.Lead },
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
      set,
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
    loadForces: loadForcesAction(set),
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
