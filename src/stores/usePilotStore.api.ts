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

import {
  keepUnsavedRecords,
  restoreUnsavedRecords,
} from './unsavedPilotRecords';

/**
 * A pilot request not answered by then is aborted and fails like any other:
 * an award PUT, so the pilot's next save can go, and a list GET, so the
 * older loads waiting on it resolve.
 */
const PILOT_REQUEST_TIMEOUT_MS = 15_000;

/** How many list loads have been sent. */
let loadsSent = 0;

/** The newest load that has applied its list; an older one never applies after it. */
let lastApplied = 0;

/** The latest list load sent; an older one resolves only after it. */
let latestLoad: Promise<void> = Promise.resolve();

/**
 * For each load in flight, the pilots whose awards may have changed on the
 * server while it was out, or that hold awards no save carries yet: an award
 * save was in flight or a grant unsaved when it was sent, or either started
 * since.
 */
const loadsInFlight = new Set<Set<string>>();

/**
 * Load every pilot from the REST endpoint and replace the in-memory list
 * (row 2.3.32).
 *
 * A load applies its list unless a newer one already has: an older one
 * answered last would roll the vault back. A load sent later was sent after
 * every earlier mutation landed, so it holds them all. An older list still
 * applies while no newer one has, so a newer load that fails doesn't leave
 * the vault older than a list the client got. An older load resolves once
 * the latest one has, so a caller that awaits a load finds the vault at least
 * that new. Each GET is aborted after PILOT_REQUEST_TIMEOUT_MS, so a latest
 * load that never answers fails and doesn't hold the older ones.
 *
 * A pilot whose award save may have landed after the server handled the
 * load, or whose vault holds a grant or battle record not yet saved, keeps the
 * vault's awards and battle records: the vault is their authoritative record,
 * and award PUTs carry nothing else. Records an earlier page could not save
 * are put back the same way, and sent again.
 */
export function loadPilotsLogic(
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  const load = (loadsSent += 1);
  latestLoad = applyPilotList(load, set, get);
  return latestLoad;
}

async function applyPilotList(
  load: number,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  const awardsChanging = new Set(awardSaves.keys());
  loadsInFlight.add(awardsChanging);
  set({ isLoading: true, error: null });

  try {
    const response = await fetch('/api/pilots', {
      signal: AbortSignal.timeout(PILOT_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Failed to load pilots: ${response.statusText}`);
    }
    const data = (await response.json()) as ListPilotsResponse;
    if (load < lastApplied) return latestLoad;
    lastApplied = load;
    const vault = new Map(get().pilots.map((p) => [p.id, p]));
    const merged = data.pilots.map((p) => {
      const kept = awardsChanging.has(p.id) ? vault.get(p.id) : undefined;
      if (!kept) return p;
      return {
        ...p,
        awards: kept.awards ?? p.awards,
        battleRecords: kept.battleRecords ?? p.battleRecords,
      };
    });
    const { pilots, restored } = restoreUnsavedRecords(merged, awardsChanging);
    set({ pilots, vaultLoaded: true });
    for (const id of restored) void savePilotAwardsLogic(id, set, get);
    if (load !== loadsSent) return latestLoad;
    set({ isLoading: false });
  } catch (error) {
    if (load !== loadsSent) return latestLoad;
    const message =
      error instanceof Error ? error.message : 'Failed to load pilots';
    set({ error: message, isLoading: false });
  } finally {
    loadsInFlight.delete(awardsChanging);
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

/**
 * A pilot whose vault awards are changing: its latest award save, which the
 * next one waits for (null once that settled), and whether the vault holds
 * awards a day granted that no save carries yet (row 2.3.44). A day's grants
 * are written to the vault when the day is computed, but saved only once it
 * stands, after the co-op host's answer and the day's campaign save.
 */
interface IAwardChange {
  save: Promise<boolean> | null;
  unsaved: boolean;
}

/** The pilots whose awards are changing; a list load keeps the vault's for them. */
const awardSaves = new Map<string, IAwardChange>();

/** The pilot's entry, added if new; every load still out keeps its awards. */
function awardChange(id: string): IAwardChange {
  let change = awardSaves.get(id);
  if (!change) {
    change = { save: null, unsaved: false };
    awardSaves.set(id, change);
  }
  for (const awardsChanging of loadsInFlight) awardsChanging.add(id);
  return change;
}

/** Drop the pilot once no save is out and nothing is left unsaved. */
function forgetIfSettled(id: string, change: IAwardChange): void {
  if (change.save || change.unsaved) return;
  if (awardSaves.get(id) === change) awardSaves.delete(id);
}

/**
 * Note that a day granted these pilots awards in the vault that no save
 * carries yet. Until the save that carries them settles, or the day is
 * rolled back (clearUnsavedPilotAwards), a list load keeps the vault's awards
 * for them: one answered first would drop the grant, and the save would then
 * carry the vault without it.
 */
export function markUnsavedPilotAwards(ids: Iterable<string>): void {
  for (const id of ids) awardChange(id).unsaved = true;
}

/** Waits for the award saves that are out; false when one failed. */
export async function pilotAwardsSaved(): Promise<boolean> {
  const saves = await Promise.all(
    Array.from(awardSaves.values(), ({ save }) => save ?? true),
  );
  return saves.every(Boolean);
}

/** The day that granted these pilots awards was rolled back. */
export function clearUnsavedPilotAwards(ids: Iterable<string>): void {
  for (const id of ids) {
    const change = awardSaves.get(id);
    if (!change) continue;
    change.unsaved = false;
    forgetIfSettled(id, change);
  }
}

/**
 * Forget every pending award save and unsaved grant, and detach every list load still out so
 * it can neither apply nor set state (test isolation only). The load count
 * moves on rather than back to 0, so no load still out counts as the latest.
 */
export function resetPilotRequestsForTests(): void {
  awardSaves.clear();
  loadsInFlight.clear();
  loadsSent += 1;
  lastApplied = loadsSent;
  latestLoad = Promise.resolve();
}

/**
 * Save the awards and battle records the vault holds for a pilot, without
 * reloading the list. The vault is their authoritative record; a reload
 * answered before a sibling pilot's award save landed would replace it with a
 * list that lacks that award (row 2.3.20).
 *
 * A pilot's saves go out one after another, so an older list never lands
 * after a newer one. Each carries the vault's awards from when it was asked
 * for: a save queued behind an earlier one must not pick up awards of a later
 * day that is still uncommitted and may be rolled back. Each PUT is aborted
 * after PILOT_REQUEST_TIMEOUT_MS, so a hung request fails like any other and
 * does not hold that pilot's later saves. False, without a request, when the
 * pilot is not in the vault. What it sends is also kept in the browser until
 * the server has it (unsavedPilotRecords).
 */
export function savePilotAwardsLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const pilot = get().pilots.find((p) => p.id === id);
  const { awards, battleRecords } = pilot ?? {};
  const records = { awards, battleRecords };
  const saved =
    awards || battleRecords ? keepUnsavedRecords(id, records) : null;
  const send = async (): Promise<boolean> => {
    if (!saved) return false;
    const stored = await putPilot(
      id,
      records,
      set,
      AbortSignal.timeout(PILOT_REQUEST_TIMEOUT_MS),
    );
    if (stored) saved();
    return stored;
  };
  const change = awardChange(id);
  // This save carries what was unsaved; the pilot stays until it settles.
  change.unsaved = false;
  const previous = change.save;
  const save = previous ? previous.then(send, send) : send();
  change.save = save;
  const forget = (): void => {
    if (change.save !== save) return;
    change.save = null;
    forgetIfSettled(id, change);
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
