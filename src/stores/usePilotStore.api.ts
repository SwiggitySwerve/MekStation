/**
 * REST/CRUD action helpers for `usePilotStore`.
 *
 * Each function takes Zustand's `set` / `get` directly (typed against the
 * shared `PilotStore` shape) so the main store can compose them as thin
 * pass-throughs while keeping per-file LOC under the lint budget.
 *
 * Mutations succeed only after their subsequent list reload succeeds, except
 * award saves (`savePilotAwardsLogic`), which do not reload.
 */

import {
  IPilot,
  IPilotIdentity,
  IPilotSkills,
  IPilotStatblock,
  ICreatePilotOptions,
  PilotExperienceLevel,
  PilotStatus,
  PilotType,
} from '@/types/pilot';

import type {
  CreatePilotResponse,
  DeletePilotResponse,
  ListPilotsResponse,
  PilotGetFn,
  PilotSetFn,
  UpdatePilotResponse,
} from './usePilotStore.types';

/** Load every pilot from the REST endpoint and replace the in-memory list. */
export async function loadPilotsLogic(set: PilotSetFn): Promise<void> {
  set({ isLoading: true, error: null });

  try {
    const response = await fetch('/api/pilots');
    if (!response.ok) {
      throw new Error(`Failed to load pilots: ${response.statusText}`);
    }
    const data = (await response.json()) as ListPilotsResponse;
    set({ pilots: data.pilots, isLoading: false });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load pilots';
    set({ error: message, isLoading: false });
  }
}

/** Preserve server success in the error so a failed reload does not invite duplicates. */
export async function reloadPilotsAfterMutation(
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  await get().loadPilots();
  const { error } = get();
  if (error === null) return true;
  set({
    error: `Pilot saved, but the list could not be refreshed. Reload to see it. ${error}`,
    isLoading: false,
  });
  return false;
}

/**
 * Shared POST-pilot helper. The three create flows (full / template /
 * random) only differ in the JSON body shape — DRYing them avoids three
 * near-identical try/catch ladders.
 */
async function postCreatePilot(
  body: unknown,
  errorFallback: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  set({ isLoading: true, error: null });

  try {
    const response = await fetch('/api/pilots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = (await response.json()) as CreatePilotResponse;

    if (data.success && data.id) {
      if (!(await reloadPilotsAfterMutation(set, get))) return null;
      set({ selectedPilotId: data.id, isLoading: false });
      return data.id;
    }
    set({ error: data.error || errorFallback, isLoading: false });
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : errorFallback;
    set({ error: message, isLoading: false });
    return null;
  }
}

export function createPilotLogic(
  options: ICreatePilotOptions,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  return postCreatePilot(
    { mode: 'full', options },
    'Failed to create pilot',
    set,
    get,
  );
}

export function createFromTemplateLogic(
  level: PilotExperienceLevel,
  identity: IPilotIdentity,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  return postCreatePilot(
    { mode: 'template', template: level, identity },
    'Failed to create pilot',
    set,
    get,
  );
}

export function createRandomLogic(
  identity: IPilotIdentity,
  set: PilotSetFn,
  get: PilotGetFn,
  skills?: IPilotSkills,
): Promise<string | null> {
  return postCreatePilot(
    { mode: 'random', identity, skills },
    'Failed to create pilot',
    set,
    get,
  );
}

/**
 * Build an in-memory `IPilot` from a statblock. Statblock pilots are
 * intentionally not persisted — they exist only for the duration of a
 * scenario / pre-battle screen.
 */
export function createStatblockLogic(statblock: IPilotStatblock): IPilot {
  const now = new Date().toISOString();
  return {
    id: `statblock-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    name: statblock.name,
    type: PilotType.Statblock,
    status: PilotStatus.Active,
    skills: {
      gunnery: statblock.gunnery,
      piloting: statblock.piloting,
    },
    wounds: 0,
    abilities: (statblock.abilityIds || []).map((id) => ({
      abilityId: id,
      acquiredDate: now,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

/** PUT `updates` to the pilot. False, with the error set, unless the server stored them. */
async function putPilot(
  id: string,
  updates: Partial<IPilot>,
  set: PilotSetFn,
  signal?: AbortSignal,
): Promise<boolean> {
  set({ error: null });

  try {
    const response = await fetch(`/api/pilots/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
      signal,
    });

    const data = (await response.json()) as UpdatePilotResponse;

    if (data.success) return true;
    set({ error: data.error || 'Failed to update pilot' });
    return false;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update pilot';
    set({ error: message });
    return false;
  }
}

export async function updatePilotLogic(
  id: string,
  updates: Partial<IPilot>,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  return (
    (await putPilot(id, updates, set)) &&
    (await reloadPilotsAfterMutation(set, get))
  );
}

/** Each pilot's latest award save; the next one waits for it. */
const awardSaves = new Map<string, Promise<boolean>>();

/** An award PUT not answered by then is aborted, so the pilot's next save can go. */
const AWARD_SAVE_TIMEOUT_MS = 15_000;

/** Forget every pending award save (test isolation only). */
export function resetPilotAwardSavesForTests(): void {
  awardSaves.clear();
}

/**
 * Save the awards the vault holds for a pilot, without reloading the list.
 * The vault is the authoritative record of awards; a reload answered before
 * a sibling pilot's award save landed would replace it with a list that
 * lacks that award (row 2.3.20).
 *
 * A pilot's saves go out one after another, so an older list never lands
 * after a newer one. Each carries the vault's awards from when it was asked
 * for: a save queued behind an earlier one must not pick up awards of a later
 * day that is still uncommitted and may be rolled back. Each PUT is aborted
 * after AWARD_SAVE_TIMEOUT_MS, so a hung request fails like any other and
 * does not hold that pilot's later saves. False, without a request, when the
 * pilot is not in the vault.
 */
export function savePilotAwardsLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const awards = get().pilots.find((p) => p.id === id)?.awards;
  const send = (): Promise<boolean> => {
    if (!awards) return Promise.resolve(false);
    return putPilot(
      id,
      { awards },
      set,
      AbortSignal.timeout(AWARD_SAVE_TIMEOUT_MS),
    );
  };
  const previous = awardSaves.get(id);
  const save = previous ? previous.then(send, send) : send();
  awardSaves.set(id, save);
  const forget = (): void => {
    if (awardSaves.get(id) === save) awardSaves.delete(id);
  };
  void save.then(forget, forget);
  return save;
}

export async function deletePilotLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  set({ error: null });

  try {
    const response = await fetch(`/api/pilots/${id}`, {
      method: 'DELETE',
    });

    const data = (await response.json()) as DeletePilotResponse;

    if (data.success) {
      const { selectedPilotId } = get();
      if (selectedPilotId === id) {
        set({ selectedPilotId: null });
      }
      return await reloadPilotsAfterMutation(set, get);
    }
    set({ error: data.error || 'Failed to delete pilot' });
    return false;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete pilot';
    set({ error: message });
    return false;
  }
}
