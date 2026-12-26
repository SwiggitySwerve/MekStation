/**
 * REST/CRUD action helpers for `usePilotStore`.
 *
 * Each function takes Zustand's `set` / `get` directly (typed against the
 * shared `PilotStore` shape) so the main store can compose them as thin
 * pass-throughs while keeping per-file LOC under the lint budget.
 *
 * A change shows the pilot the server returns (`changePilot`); it does not load
 * the list again.
 */

import type { PilotWriteCampaign } from '@/lib/campaign/personnel/campaignPilotRecords';

import { PilotErrorCode } from '@/services/pilots/PilotRepository.types';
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
import {
  loadJson,
  NoAnswerError,
  readJson,
  sendRequest,
} from '@/utils/loadJson';
import { answerFrom, holds, sendOnce } from '@/utils/lostAnswer';
import { newRecordId } from '@/utils/uuid';

import type {
  ListPilotsResponse,
  PilotChangeResponse,
  PilotGetFn,
  PilotSetFn,
} from './usePilotStore.types';

import { hearCampaignSave } from './campaign/campaignSaveAnnouncements';
import { pilotWriteCampaign } from './campaign/campaignStoreAccessor';
import {
  inListOrder,
  type IPilotChange,
  type IPilotRead,
  jsonRequest,
  unansweredPurchases,
  withVaultAwards,
} from './pilotAnswers';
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

const readsInFlight = new Set<IPilotRead>();

function startRead(list = false): IPilotRead {
  const read = {
    list,
    awardsChanging: new Set(awardSaves.keys()),
    changed: new Set<string>(),
  };
  readsInFlight.add(read);
  return read;
}

const listLoading = (): boolean =>
  Array.from(readsInFlight).some(({ list }) => list);

const findPilot = (get: PilotGetFn, id: string): IPilot | undefined =>
  get().pilots.find((pilot) => pilot.id === id);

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
 * vault's awards and battle records beside those of the list. Records an earlier page could not save
 * are put back the same way, and sent again. A pilot changed since the load was
 * sent stays as the change left it, unless the list holds a later state.
 */
export function loadPilotsLogic(
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  const load = (loadsSent += 1);
  latestLoad = applyPilotList(load, set, get);
  return latestLoad;
}

/**
 * Drop the pilots this page holds and load them again: a battle correction
 * took battles and awards back from them. Until a list sent from now on
 * arrives the vault is empty and not loaded, so no old records can be saved
 * and a finished battle waits.
 */
export function loadPilotsAfresh(
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  lastApplied = loadsSent + 1;
  set({ pilots: [], vaultLoaded: false });
  return get().loadPilots();
}

async function applyPilotList(
  load: number,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  const read = startRead(true);
  set({ isLoading: true, error: null });

  try {
    const data = await loadJson<ListPilotsResponse>(
      'The pilots could not be loaded',
      '/api/pilots',
      { signal: AbortSignal.timeout(PILOT_REQUEST_TIMEOUT_MS) },
    );
    if (load < lastApplied) return latestLoad;
    lastApplied = load;
    const vault = new Map(get().pilots.map((p) => [p.id, p]));
    const { changed } = read;
    const listed = new Set(data.pilots.map(({ id }) => id));
    const merged = data.pilots
      .filter(({ id }) => vault.has(id) || !changed.has(id))
      .map((p) => {
        const held = vault.get(p.id);
        const newer =
          held && changed.has(p.id) && held.updatedAt >= p.updatedAt ? held : p;
        return withVaultAwards(newer, read, held);
      });
    const created = get().pilots.filter(
      ({ id }) => changed.has(id) && !listed.has(id),
    );
    const { pilots, restored } = restoreUnsavedRecords(
      changed.size > 0 ? inListOrder([...merged, ...created]) : merged,
      read.awardsChanging,
    );
    set({ pilots, vaultLoaded: true });
    for (const [id, campaign] of restored)
      void savePilotAwardsLogic(id, set, get, campaign);
    if (load !== loadsSent) return latestLoad;
    set({ isLoading: false });
  } catch (error) {
    if (load !== loadsSent) return latestLoad;
    const message =
      error instanceof Error ? error.message : 'Failed to load pilots';
    set({ error: message, isLoading: false });
  } finally {
    readsInFlight.delete(read);
  }
}

/** Show a pilot as the server has them, or drop them when it has none (null). */
function showPilot(
  id: string,
  answered: IPilot | null,
  read: IPilotRead,
  set: PilotSetFn,
  get: PilotGetFn,
): void {
  for (const other of Array.from(readsInFlight)) other.changed.add(id);
  const held = findPilot(get, id);
  const others = get().pilots.filter((pilot) => pilot.id !== id);
  const { pilots, restored } = restoreUnsavedRecords(
    answered
      ? inListOrder([...others, withVaultAwards(answered, read, held)])
      : others,
    read.awardsChanging,
    false,
  );
  set({ pilots });
  for (const [restoredId, campaign] of restored)
    void savePilotAwardsLogic(restoredId, set, get, campaign);
}

/**
 * Read one pilot again and show them; null when the server has none. Fails
 * when the server does not answer. An answer that something overtook is not
 * shown; the pilot is read once more.
 */
async function readPilotAgain(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<IPilot | null> {
  const failed = 'The pilot could not be loaded';
  for (;;) {
    const before = findPilot(get, id);
    const read = startRead();
    try {
      const response = await sendRequest(failed, pilotPath(id), {
        signal: AbortSignal.timeout(PILOT_REQUEST_TIMEOUT_MS),
      });
      const pilot =
        response.status === 404
          ? null
          : (await readJson<{ pilot: IPilot }>(failed, response)).pilot;
      if (findPilot(get, id) !== before) continue;
      showPilot(id, pilot, read, set, get);
      return pilot;
    } finally {
      readsInFlight.delete(read);
    }
  }
}

const NOT_REFRESHED =
  'Pilot saved, but the change could not be shown. Reload to see it.';

/** Show a pilot whom another request (a campaign save) changed on the server. */
export async function refreshPilotLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  await readPilotAgain(id, set, get).catch(() => set({ error: NOT_REFRESHED }));
}

/**
 * Send a change to one pilot and show the pilot the server returns. Fails only
 * when nobody can say whether it was stored; never because something failed
 * after it.
 *
 * When the answer is lost, the pilot is read again, as soon as the server
 * answers, and `stored` tells whether the change is in it. The change itself
 * is never sent twice, except a purchase, which the server counts once.
 *
 * Nothing says in which order the server handled two requests that were out
 * together. So when anything touched the pilot in the vault while this one was
 * out, the later of the two states is shown and the pilot is read again.
 *
 * When the server does not know the pilot, they are read again, and leave the
 * vault if they are gone.
 *
 * A change made before any list was loaded asks for the list without waiting:
 * until it arrives `vaultLoaded` says the vault is not complete.
 */
export async function sendPilotChange(
  { id, path, init, removes = false, purchase, stored }: IPilotChange,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<PilotChangeResponse> {
  const before = findPilot(get, id);
  const read = startRead();
  let lost = false;
  const send = async () => {
    const response = await fetch(path, init);
    const answer = (await response.json()) as PilotChangeResponse;
    return { answer, status: response.status };
  };
  const sendAgain = () =>
    send().catch((error: Error) => {
      // The server's own crash page is an answer, but not one about this.
      throw error.name === 'SyntaxError'
        ? new Error('The server could not store the change. Try again.')
        : new NoAnswerError('The change got no answer');
    });
  const readBack = async () => {
    if (!stored) return sendAgain();
    const now = await readPilotAgain(id, set, get);
    const answer: PilotChangeResponse = answerFrom(stored(now, before));
    return { answer, status: 200 };
  };
  try {
    const { answer, status } = await sendOnce(send, readBack, (error) => {
      lost = true;
      set({ error });
    });
    if (lost) set({ error: null });
    if (purchase) unansweredPurchases.delete(purchase);
    const unknown =
      status === 404 || answer.errorCode === PilotErrorCode.NotFound;
    if (unknown) {
      await readPilotAgain(id, set, get).catch(() => undefined);
      if (!findPilot(get, id))
        return { ...answer, error: 'This pilot has been deleted.' };
    }
    if (!answer.success) return answer;
    // What was read back is shown already.
    if (answer.pilots)
      for (const pilot of answer.pilots)
        showPilot(pilot.id, pilot, read, set, get);
    else if (!lost || purchase)
      await showAnswer(answer, before, read, { id, removes }, set, get);
    if (!get().vaultLoaded && !listLoading()) void get().loadPilots();
    return answer;
  } finally {
    readsInFlight.delete(read);
  }
}

/** Show a stored change from its answer (see `sendPilotChange`). */
async function showAnswer(
  { id: answeredId, pilot }: PilotChangeResponse,
  before: IPilot | undefined,
  read: IPilotRead,
  change: Pick<IPilotChange, 'id' | 'removes'>,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<void> {
  const id = answeredId ?? change.id;
  if (change.removes) return showPilot(id, null, read, set, get);
  const held = findPilot(get, id);
  const overtaken = held !== before;
  if (pilot && (!overtaken || (held && pilot.updatedAt > held.updatedAt)))
    showPilot(id, pilot, read, set, get);
  if (!pilot) await refreshPilotLogic(id, set, get);
  else if (overtaken) await readPilotAgain(id, set, get).catch(() => undefined);
}

/**
 * `sendPilotChange` for the store's own actions: null, with the store's error
 * set, when the server did not confirm the change.
 */
export async function changePilot(
  change: IPilotChange,
  errorFallback: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<PilotChangeResponse | null> {
  set({ error: null });
  try {
    const answer = await sendPilotChange(change, set, get);
    if (answer.success) return answer;
    set({ error: answer.error || errorFallback });
  } catch (error) {
    set({ error: error instanceof Error ? error.message : errorFallback });
  }
  return null;
}

const pilotPath = (id: string): string => `/api/pilots/${id}`;

/**
 * Shared POST-pilot helper. The create flows (full / template / random / a
 * list) only differ in the JSON body shape. The page names the new pilots, so
 * it can ask for them when the answer is lost; `newId` is stored with all
 * others of the request or not at all.
 */
async function postCreate(
  body: object,
  newId: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<PilotChangeResponse | null> {
  set({ isLoading: true });
  const created = await changePilot(
    {
      id: newId,
      path: '/api/pilots',
      init: jsonRequest('POST', body),
      stored: (now) => now !== null,
    },
    'Failed to create pilot',
    set,
    get,
  );
  set({
    isLoading: listLoading(),
    ...(created && { selectedPilotId: created.id ?? newId }),
  });
  return created;
}

async function postCreatePilot(
  body: object,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  const id = newRecordId('pilot');
  const created = await postCreate({ ...body, id }, id, set, get);
  return created && (created.id ?? id);
}

/** Creates every pilot or, when one is refused, none, in one request. */
export async function createPilotsLogic(
  options: readonly ICreatePilotOptions[],
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<readonly string[] | null> {
  const pilots = options.map((one) => ({
    id: newRecordId('pilot'),
    mode: 'full',
    options: one,
  }));
  const last = pilots[pilots.length - 1];
  if (!last) return [];
  const created = await postCreate({ pilots }, last.id, set, get);
  // After a lost answer only one of them was read.
  if (created && !created.pilots) await get().loadPilots();
  return created && pilots.map(({ id }) => id);
}

export function createPilotLogic(
  options: ICreatePilotOptions,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  return postCreatePilot({ mode: 'full', options }, set, get);
}

export function createFromTemplateLogic(
  level: PilotExperienceLevel,
  identity: IPilotIdentity,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<string | null> {
  return postCreatePilot(
    { mode: 'template', template: level, identity },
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
  return postCreatePilot({ mode: 'random', identity, skills }, set, get);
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

/**
 * PUT the pilot's awards and battle records. 'failed', with the error set,
 * when the server did not answer or could not store them; 'outdated' when the
 * page is from before the campaign's last battle correction. The page then
 * reads the campaign again.
 */
async function putPilot(
  id: string,
  updates: Partial<IPilot> & { readonly campaign?: PilotWriteCampaign },
  set: PilotSetFn,
  signal?: AbortSignal,
): Promise<'stored' | 'failed' | 'outdated'> {
  set({ error: null });

  try {
    const response = await fetch(pilotPath(id), {
      ...jsonRequest('PUT', updates),
      signal,
    });

    const data = (await response.json()) as PilotChangeResponse & {
      readonly version?: number;
    };

    if (data.success) return 'stored';
    if (response.status === 409 && updates.campaign) {
      const { campaignId } = updates.campaign;
      hearCampaignSave({ campaignId, version: data.version });
      return 'outdated';
    }
    set({ error: data.error || 'Failed to update pilot' });
    return 'failed';
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update pilot';
    set({ error: message });
    return 'failed';
  }
}

export async function updatePilotLogic(
  id: string,
  updates: Partial<IPilot>,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const changed = await changePilot(
    {
      id,
      path: pilotPath(id),
      init: jsonRequest('PUT', updates),
      stored: (now) => holds(now, updates),
    },
    'Failed to update pilot',
    set,
    get,
  );
  return changed !== null;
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

/** The pilot's entry, added if new; every read still out keeps its awards. */
function awardChange(id: string): IAwardChange {
  let change = awardSaves.get(id);
  if (!change) {
    change = { save: null, unsaved: false };
    awardSaves.set(id, change);
  }
  for (const { awardsChanging } of Array.from(readsInFlight))
    awardsChanging.add(id);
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
  unansweredPurchases.clear();
  awardSaves.clear();
  readsInFlight.clear();
  loadsSent += 1;
  lastApplied = loadsSent;
  latestLoad = Promise.resolve();
}

/**
 * Save the awards and battle records the vault holds for a pilot, without
 * reloading the list. The server adds them to those it has. A reload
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
 *
 * `campaign` is the one the records were written for, as this page knows it.
 * The server refuses a page from before its last battle correction; what the
 * page held is then dropped and the pilots are read again.
 */
export function savePilotAwardsLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
  campaign: PilotWriteCampaign | null = pilotWriteCampaign(),
): Promise<boolean> {
  const pilot = get().pilots.find((p) => p.id === id);
  const { awards, battleRecords } = pilot ?? {};
  const records = { awards, battleRecords, ...(campaign && { campaign }) };
  let outdated = false;
  const saved =
    awards || battleRecords ? keepUnsavedRecords(id, records) : null;
  const send = async (): Promise<boolean> => {
    if (!saved) return false;
    const answer = await putPilot(
      id,
      records,
      set,
      AbortSignal.timeout(PILOT_REQUEST_TIMEOUT_MS),
    );
    if (answer !== 'failed') saved();
    outdated = answer === 'outdated';
    return answer === 'stored';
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
    // Not before: a load keeps what the page holds while a save is out.
    if (outdated) void get().loadPilots();
  };
  void save.then(forget, forget);
  return save;
}

export async function deletePilotLogic(
  id: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const deleted = await changePilot(
    {
      id,
      path: pilotPath(id),
      init: { method: 'DELETE' },
      removes: true,
      stored: (now) => now === null,
    },
    'Failed to delete pilot',
    set,
    get,
  );
  if (deleted && get().selectedPilotId === id) set({ selectedPilotId: null });
  return deleted !== null;
}
