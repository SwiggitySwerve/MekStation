/**
 * Older versions left copies in a campaign that nothing reads. They go once the
 * server has confirmed a save of exactly what the page holds, and never before.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '../useCampaignStore';
import {
  countCopies,
  leaveOldCopy,
  oldSalvage,
  RECORD_SIZE,
  withoutCopies,
} from './unreadCampaignCopies.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

type PutAnswer = (stored: SerializedCampaign) => Promise<Response> | Response;

let row: SerializedCampaign | null;
let puts: SerializedCampaign[];
let answerPut: PutAnswer | null;

const answer = (status: number, body: unknown): Response =>
  ({
    ok: status < 300,
    status,
    json: async () => JSON.parse(JSON.stringify(body)) as unknown,
  }) as Response;

const conflict = (current: SerializedCampaign | null): Response =>
  answer(409, {
    kind: 'conflict',
    reason: 'base-state-unavailable',
    recoveryAction: 'resync-to-active-head',
    conflictingFields: [],
    currentVersion: current?.version ?? 0,
    current,
  });

/** The campaign route with its version check; `answerPut` answers instead. */
function serve(): void {
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (!String(url).startsWith('/api/campaigns/')) return answer(404, {});
    if (init?.method !== 'PUT') return row ? answer(200, row) : answer(404, {});
    const { envelope, baseVersion } = JSON.parse(String(init.body)) as {
      envelope: SerializedCampaign;
      baseVersion: number;
    };
    puts.push(envelope);
    if (answerPut) return answerPut({ ...envelope, version: baseVersion + 1 });
    if (baseVersion !== (row?.version ?? 0)) return conflict(row);
    row = { ...envelope, version: baseVersion + 1 };
    return answer(200, row);
  }) as unknown as typeof fetch;
}

const persistence = () => useCampaignPersistenceStore.getState();
const store = () => getCampaignStore();
const campaign = () => store().getState().campaign!;
const oldKey = () => `campaign-${campaign().id}`;
const stored = () =>
  (
    JSON.parse(localStorage.getItem('campaign-store')!) as {
      state: { campaign: ICampaign };
    }
  ).state.campaign;
const edit = (name: string) => void store().getState().updateCampaign({ name });
/** What the campaign holds, with the copies apart. */
const content = (of: object) => toCanonicalJson(withoutCopies(of));

/** An old campaign, saved, on a page that has opened it from the server. */
async function openOldCampaign(): Promise<string> {
  const id = store().getState().createCampaign('Old Company', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  installCampaignPersistenceWiring();
  answerPut = (saved) => {
    row = saved;
    // An answer without content confirms the version only.
    return answer(200, { ...saved, body: { ...saved.body, name: '?' } });
  };
  store()
    .getState()
    .updateCampaign(oldSalvage(['old-1', 'old-2']));
  await persistence().saveCampaign();
  answerPut = null;
  leaveOldCopy(campaign());
  puts = [];
  expect(countCopies(campaign())).toBe(4);
  return id;
}

/** A new page of the same browser: only what is stored is left. */
async function reload(id: string): Promise<void> {
  const kept = Object.keys(localStorage).map(
    (key) => [key, localStorage.getItem(key)!] as const,
  );
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  localStorage.clear();
  kept.forEach(([key, value]) => localStorage.setItem(key, value));
  installCampaignPersistenceWiring();
  await useCampaignRosterStore.persist.rehydrate();
  await persistence().loadCampaign(id);
}

function expectEverythingKept(): void {
  expect(countCopies(campaign())).toBe(4);
  expect(localStorage.getItem(oldKey())).not.toBeNull();
}

function expectCopiesGone(): void {
  expect(countCopies(campaign())).toBe(0);
  expect(countCopies(stored())).toBe(0);
  expect(localStorage.getItem(oldKey())).toBeNull();
}

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  row = null;
  puts = [];
  answerPut = null;
  serve();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('after a confirmed save', () => {
  it('drops the copies and nothing else', async () => {
    await openOldCampaign();
    const before = content(campaign());
    await persistence().saveCampaign();

    expectCopiesGone();
    expect(content(campaign())).toBe(before);
    expect(campaign().salvageAllocations!['old-1'].mercenaryAward).toEqual(
      oldSalvage(['old-1']).salvageAllocations['old-1'].mercenaryAward,
    );
  });

  it('is no edit: nothing is unsaved and no further save follows', async () => {
    await openOldCampaign();
    await persistence().saveCampaign();

    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(store().getState().pendingWrite).toBeNull();
    await jest.advanceTimersByTimeAsync(20 * AUTO_SAVE_DEBOUNCE_MS);
    expect(puts).toHaveLength(1);
  });

  it('hands the server the lighter campaign with the next change', async () => {
    const id = await openOldCampaign();
    await persistence().saveCampaign();
    expect(countCopies(row!.body)).toBe(4);
    await reload(id);
    expectCopiesGone();
    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });

    edit('New name');
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    expect(countCopies(row!.body)).toBe(0);
    expect(row!.body.name).toBe('New name');
    await jest.advanceTimersByTimeAsync(20 * AUTO_SAVE_DEBOUNCE_MS);
    expect(puts).toHaveLength(2);
    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
  });

  it('waits for the end of a day, which may still be taken back', async () => {
    await openOldCampaign();
    store().setState({ dayAdvanceInFlight: true });
    await persistence().saveCampaign();
    expectEverythingKept();

    store().setState({ dayAdvanceInFlight: false });
    expectCopiesGone();
  });

  it('keeps everything when that day ends with an unsaved change', async () => {
    await openOldCampaign();
    store().setState({ dayAdvanceInFlight: true });
    await persistence().saveCampaign();
    edit('Changed during the day');
    store().setState({ dayAdvanceInFlight: false });
    expectEverythingKept();
  });

  const elsewhere: PutAnswer = (sent) =>
    conflict({ ...sent, body: { ...sent.body, name: 'Elsewhere' } });
  it.each<[string, string, PutAnswer]>([
    ['is still on its way', 'saving', () => new Promise(() => {})],
    ['failed', 'error', () => answer(500, {})],
    ['met another version', 'conflict', elsewhere],
  ])(
    'keeps everything when a second save %s as that day ends',
    async (_what, saveState, reply) => {
      await openOldCampaign();
      store().setState({ dayAdvanceInFlight: true });
      await persistence().saveCampaign();
      answerPut = reply;
      void persistence().saveCampaign();
      await jest.advanceTimersByTimeAsync(0);
      expect(persistence()).toMatchObject({ dirty: false, saveState });

      store().setState({ dayAdvanceInFlight: false });
      expectEverythingKept();
    },
  );

  it('keeps everything when the page has read a newer version by then', async () => {
    const id = await openOldCampaign();
    store().setState({ dayAdvanceInFlight: true });
    await persistence().saveCampaign();
    row = { ...row!, version: row!.version + 1 };
    await persistence().loadCampaign(id);
    expect(persistence()).toMatchObject({
      dirty: false,
      saveState: 'saved',
      baseVersion: row.version,
    });

    store().setState({ dayAdvanceInFlight: false });
    expectEverythingKept();
  });
});

describe('without a confirmed save of what the page holds', () => {
  it('keeps everything after opening the campaign', async () => {
    const id = await openOldCampaign();
    await reload(id);
    await jest.advanceTimersByTimeAsync(20 * AUTO_SAVE_DEBOUNCE_MS);
    expectEverythingKept();
  });

  const refusal = { kind: 'refused', code: 'NO', reason: 'no', error: 'No.' };
  it.each<[string, PutAnswer]>([
    ['the server is not reached', () => Promise.reject(new TypeError('down'))],
    ['the server fails', () => answer(500, {})],
    ['the save is refused', () => answer(403, refusal)],
    [
      'the save is in conflict',
      (sent) =>
        conflict({ ...sent, body: { ...sent.body, name: 'Elsewhere' } }),
    ],
    [
      'the answer breaks off',
      () =>
        ({
          ok: true,
          status: 200,
          json: () => Promise.reject(new SyntaxError('cut')),
        }) as unknown as Response,
    ],
    [
      'the server stored something else',
      (sent) => answer(200, { ...sent, body: { ...sent.body, name: 'Else' } }),
    ],
    [
      'the server has another roster',
      (sent) =>
        answer(200, {
          ...sent,
          body: {
            ...sent.body,
            rosterProjection: {
              ...sent.body.rosterProjection,
              missionCount: 7,
            },
          },
        }),
    ],
  ])('keeps everything when %s', async (_when, reply) => {
    await openOldCampaign();
    answerPut = reply;
    await persistence().saveCampaign();
    expectEverythingKept();
  });

  it('keeps everything when another window had saved the same', async () => {
    await openOldCampaign();
    answerPut = conflict;
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expectEverythingKept();
  });

  it('keeps everything while a change is unsaved, whatever it is', async () => {
    await openOldCampaign();
    answerPut = (sent) => {
      persistence().markDirty();
      return answer(200, sent);
    };
    await persistence().saveCampaign();
    expect(persistence().dirty).toBe(true);
    expectEverythingKept();
  });

  it('keeps everything when a change was made during the save', async () => {
    await openOldCampaign();
    answerPut = (sent) => {
      edit('Changed meanwhile');
      return answer(200, sent);
    };
    await persistence().saveCampaign();
    expect(persistence().dirty).toBe(true);
    expectEverythingKept();
  });

  it('keeps everything while a battle result is only in the page', async () => {
    await openOldCampaign();
    store().setState({
      pendingBattleOutcomes: [
        { matchId: 'waiting', unitDeltas: [] } as unknown as ICombatOutcome,
      ],
    });
    await persistence().saveCampaign();
    expectEverythingKept();
  });

  it('keeps everything of a campaign only this browser has', async () => {
    const id = await openOldCampaign();
    row = null;
    await reload(id);
    expect(persistence().legacyUnadopted).toBe(true);
    edit('Still only here');
    expect(await persistence().saveCampaign()).toEqual({ status: 'skipped' });
    expectEverythingKept();
  });

  it("keeps everything on a guest's page, which never saves", async () => {
    await openOldCampaign();
    store().setState({
      campaign: {
        ...campaign(),
        coopSession: createGuestCoopSession('match-1', 'ABC234'),
      },
    });
    expect((await persistence().saveCampaign()).status).toBe('error');
    expect(puts).toHaveLength(0);
    expectEverythingKept();
  });
});

describe('the old second copy', () => {
  it('goes only for the campaign that was saved', async () => {
    await openOldCampaign();
    leaveOldCopy({ ...campaign(), id: 'campaign-other' });
    await persistence().saveCampaign();
    expect(localStorage.getItem(oldKey())).toBeNull();
    expect(localStorage.getItem('campaign-campaign-other')).not.toBeNull();
  });

  it.each<[string, (id: string) => string]>([
    ['no JSON', () => 'campaign'],
    ['nothing', () => 'null'],
    ['a placeholder', () => '{"state":null,"lifecycleSlot":3}'],
    ['another campaign', () => copyOf({ id: 'campaign-other' })],
    ['a store', () => copyOf({}).replace(/}$/, ',"version":0}')],
    ['something with the same id', (id) => JSON.stringify({ state: { id } })],
  ])('stays when its key holds %s', async (_what, value) => {
    await openOldCampaign();
    const held = value(campaign().id);
    localStorage.setItem(oldKey(), held);
    await persistence().saveCampaign();
    expect(localStorage.getItem(oldKey())).toBe(held);
    expect(countCopies(campaign())).toBe(0);
  });

  const copyOf = (changes: object): string => {
    leaveOldCopy({ ...campaign(), ...changes }, 'made');
    return localStorage.getItem('made')!;
  };
});

describe('interrupted or without room', () => {
  it.each([
    ['the storage refuses it', 'QuotaExceededError'],
    ['the page is stopped there', 'AbortError'],
  ])('does the rest with the next save when %s', async (_when, name) => {
    const id = await openOldCampaign();
    const write = Storage.prototype.setItem;
    const refused = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === 'campaign-store' && countCopiesIn(value) === 0)
          throw new DOMException('stopped', name);
        write.call(this, key, value);
      });
    expect((await persistence().saveCampaign()).status).toBe('saved');
    refused.mockRestore();
    // The stored campaign is the whole one, exactly as the server has it.
    expect(countCopies(stored())).toBe(4);

    await reload(id);
    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(countCopies(campaign())).toBe(4);
    await persistence().saveCampaign();
    expectCopiesGone();
  });

  /** Browser storage with room for `free` more characters in all. */
  function limitStorage(free: number): void {
    const used = (): number =>
      Object.keys(localStorage).reduce(
        (sum, key) => sum + key.length + localStorage.getItem(key)!.length,
        0,
      );
    const room = used() + free;
    const write = Storage.prototype.setItem;
    jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        const old = this.getItem(key);
        const freed = old === null ? 0 : key.length + old.length;
        if (used() - freed + key.length + value.length > room)
          throw new DOMException('exceeded the quota', 'QuotaExceededError');
        write.call(this, key, value);
      });
  }

  it('frees a campaign that fits no more, with one save', async () => {
    const id = await openOldCampaign();
    limitStorage(500);
    // More than the wrecks' records take: it needs the old copy's room too.
    const description = 'x'.repeat(5 * RECORD_SIZE);
    const grow = () => store().getState().updateCampaign({ description });
    expect(grow).toThrow('storage is full');

    await persistence().saveCampaign();
    expect(row!.body.description).toBe(description);
    expectCopiesGone();
    expect(stored().description).toBe(description);
    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });

    await reload(id);
    expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(campaign().description).toBe(description);
  });

  it('is not held up by a claim of its own that it could not clear', async () => {
    await openOldCampaign();
    edit('New name');
    const write = Storage.prototype.setItem;
    const refused = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === 'open-campaign-writer')
          throw new DOMException('exceeded the quota', 'QuotaExceededError');
        write.call(this, key, value);
      });
    await persistence().saveCampaign();
    refused.mockRestore();
    expectCopiesGone();
  });

  const countCopiesIn = (value: string): number =>
    countCopies(
      (JSON.parse(value) as { state: { campaign: ICampaign } }).state.campaign,
    );
});
