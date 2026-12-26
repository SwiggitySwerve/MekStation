/**
 * A pilot change shows the pilot the server returns instead of loading the
 * whole list again. The store must still end where a full load would leave it.
 *
 * Pilot requests go to the real routes over the real service and SQLite
 * (heldPilotRequests); the test decides when the server handles each one and
 * when its answer arrives.
 */
import type { IPilotAward } from '@/types/award/AwardInterfaces';

import { skipPauses } from '@/__tests__/integration/storeApi.test-helpers';
import { outcomesAwaitPilotVault } from '@/lib/campaign/processors/pilotVaultReadiness';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  type IPilot,
  PilotExperienceLevel,
  PilotStatus,
  PilotType,
} from '@/types/pilot';

import {
  answer,
  awardsOf,
  createVaultPilot,
  drain,
  flush,
  holdPilotRequests,
  jsonResponse,
  open,
  serve,
  serverPilot,
  vaultPilot,
  type HeldRequest,
} from './heldPilotRequests.test-helpers';

const store = () => usePilotStore.getState();
const isList = (r: HeldRequest) =>
  r.method === 'GET' && r.path === '/api/pilots';
const sent = (held: HeldRequest[]) => held.map((r) => `${r.method} ${r.path}`);

/** What `GET /api/pilots` answers now, as the browser reads it. */
const serverList = () =>
  JSON.parse(JSON.stringify(getPilotRepository().list())) as IPilot[];

/**
 * The store holds what a full load would give, in the same order. A returned
 * pilot may carry more than its row in the list, never less.
 */
function expectStoreEqualsServer(): void {
  expect(store().pilots.map(({ id }) => id)).toEqual(
    serverList().map(({ id }) => id),
  );
  expect(store().pilots).toMatchObject(serverList());
}

function resetWorld(): void {
  jest.restoreAllMocks();
  window.localStorage.clear();
  usePilotStore.setState({
    pilots: [],
    selectedPilotId: null,
    error: null,
    isLoading: false,
    vaultLoaded: false,
  });
  resetPilotService();
  resetPilotRepository();
  resetSQLiteService();
  resetPilotRequestsForTests();
}

const NAMES = ['Bravo', 'alpha', 'Zulu', 'Alpha', 'Zulu', '😀', 'Ａ', 'Mike'];

/**
 * A stored vault of `NAMES`, each able to pay; `Mike` is hurt. `ids` has the
 * older of the two pilots named Zulu.
 */
function buildVault(): { held: HeldRequest[]; ids: Record<string, string> } {
  getSQLiteService({ path: ':memory:' }).initialize();
  const ids: Record<string, string> = {};
  for (const name of NAMES) {
    const id = createVaultPilot(name);
    ids[name] ??= id;
  }
  // Pilots are stored at different times, as they are in the app.
  getSQLiteService()
    .getDatabase()
    .exec(
      `UPDATE pilots SET xp = 9000, total_xp_earned = 9000,
         created_at = printf('2025-01-%02dT00:00:00.000Z', rowid)`,
    );
  getPilotRepository().update(ids.Mike, {
    wounds: 3,
    status: PilotStatus.Injured,
  });
  return { held: holdPilotRequests(), ids };
}

async function buildLoadedVault() {
  const world = buildVault();
  const load = store().loadPilots();
  await drain(world.held);
  await load;
  world.held.length = 0;
  return world;
}

const FLAW = 'clan_pilot_training';
const identity = { name: 'Kilo' };

type Ids = Record<string, string>;

const pay = async (id: string, route: string, request: object) =>
  (await store().payFromPilot(id, route, request)).success;

const CHANGES: readonly [string, (ids: Ids) => Promise<unknown>][] = [
  [
    'createPilot',
    () =>
      store().createPilot({
        identity: { name: 'Zulu' },
        type: PilotType.Persistent,
        skills: { gunnery: 4, piloting: 5 },
        startingXp: 50,
      }),
  ],
  [
    'createPilots',
    () =>
      store().createPilots(
        ['Zulu', 'Alpha', 'Kilo'].map((name) => ({
          identity: { name },
          type: PilotType.Persistent,
          skills: { gunnery: 4, piloting: 5 },
        })),
      ),
  ],
  [
    'createFromTemplate',
    () => store().createFromTemplate(PilotExperienceLevel.Veteran, identity),
  ],
  [
    'createRandom',
    () => store().createRandom(identity, { gunnery: 3, piloting: 4 }),
  ],
  [
    'updatePilot, details',
    (ids) => store().updatePilot(ids.Zulu, { callsign: 'Zed' }),
  ],
  [
    'updatePilot, a new name',
    (ids) => store().updatePilot(ids.Bravo, { name: 'Ｂravo' }),
  ],
  [
    'updatePilot, the name of younger pilots',
    (ids) => store().updatePilot(ids.Bravo, { name: 'Zulu' }),
  ],
  ['improveGunnery', (ids) => store().improveGunnery(ids.Zulu)],
  ['improvePiloting', (ids) => store().improvePiloting(ids.Zulu)],
  ['applyWound', (ids) => store().applyWound(ids.Zulu)],
  ['healWounds', (ids) => store().healWounds(ids.Mike)],
  ['purchaseSPA', (ids) => store().purchaseSPA(ids.Zulu, FLAW)],
  [
    'payFromPilot, Leadership',
    (ids) =>
      pay(ids.Zulu, 'train-command-skill', { skill: 'leadership', level: 0 }),
  ],
  [
    'payFromPilot, a trade',
    (ids) =>
      pay(ids.Zulu, 'learn-trade', {
        trade: CampaignPersonnelRole.VEHICLE_DRIVER,
        person: { primaryRole: CampaignPersonnelRole.PILOT },
      }),
  ],
  ['payFromPilot, Edge', (ids) => pay(ids.Zulu, 'buy-edge', { edge: 0 })],
  ['deletePilot', (ids) => store().deletePilot(ids.Zulu)],
];

/** They carry an id, so the page may send them again. */
const isPurchase = ([name]: (typeof CHANGES)[number]) =>
  /^(improve|payFrom)/.test(name);
const PURCHASES = CHANGES.filter(isPurchase);
const OTHERS = CHANGES.filter((change) => !isPurchase(change));

/** The request fails: the connection was cut, or it took too long. */
async function cut(request: HeldRequest): Promise<void> {
  request.done = true;
  request.fail(new TypeError('Failed to fetch'));
  await flush();
}

beforeEach(resetWorld);
afterEach(resetWorld);

describe.each(CHANGES)('%s', (_name, change) => {
  it('leaves the store as a full load would, with one request', async () => {
    const { held, ids } = await buildLoadedVault();
    const result = change(ids);
    await drain(held);

    expect(await result).toBeTruthy();
    expect(held).toHaveLength(1);
    expectStoreEqualsServer();
    expect(store()).toMatchObject({ error: null, isLoading: false });
  });

  it('is not undone by a list read before it that arrives after it', async () => {
    const { held, ids } = await buildLoadedVault();
    const load = store().loadPilots();
    await flush();
    const [list] = held;
    await serve(list);
    const result = change(ids);
    await flush();
    await answer(held[1]);
    await answer(list);
    await drain(held);

    expect(await result).toBeTruthy();
    await load;
    expectStoreEqualsServer();
    expect(store()).toMatchObject({ error: null, isLoading: false });
  });

  it('counts as saved although no list can be loaded', async () => {
    const { held, ids } = await buildLoadedVault();
    const result = change(ids);
    await flush();
    await answer(held[0]);
    for (const list of held.filter((r) => isList(r) && !r.done))
      await cut(list);

    expect(await result).toBeTruthy();
    expectStoreEqualsServer();
  });
});

describe.each(OTHERS)('%s, when the connection drops', (_name, change) => {
  const changesSent = (held: HeldRequest[]) =>
    held.filter(({ method }) => method !== 'GET');

  it('counts as saved when the server stored it, and is sent once', async () => {
    const { held, ids } = await buildLoadedVault();
    skipPauses();
    const result = change(ids);
    await flush();
    await serve(held[0]);
    await cut(held[0]);
    // The connection is still down when the page first asks what was stored.
    await cut(held[1]);
    expect(store().error).toMatch(/did not answer/);
    await drain(held);

    expect(await result).toBeTruthy();
    expect(changesSent(held)).toHaveLength(1);
    expectStoreEqualsServer();
    expect(store()).toMatchObject({ error: null, isLoading: false });
  });

  it('counts as refused when it never arrived, and can be sent again', async () => {
    const { held, ids } = await buildLoadedVault();
    skipPauses();
    const before = serverList();
    const result = change(ids);
    await flush();
    await cut(held[0]);
    await drain(held);

    expect(await result).toBeFalsy();
    expect(serverList()).toEqual(before);
    expectStoreEqualsServer();
    expect(store().isLoading).toBe(false);

    const again = change(ids);
    await drain(held);
    expect(await again).toBeTruthy();
    expect(changesSent(held)).toHaveLength(2);
    expectStoreEqualsServer();
  });
});

describe('a purchase whose answer is lost, from a page with an old number', () => {
  /** The server has less than the page shows. */
  async function oldPage() {
    const world = await buildLoadedVault();
    getPilotRepository().spendXp(world.ids.Zulu, 1000);
    skipPauses();
    return world;
  }
  const xp = (id: string) => serverPilot(id)?.career?.xp ?? NaN;

  describe.each(PURCHASES)('%s', (_name, buy) => {
    it.each([
      ['was stored', true],
      ['never arrived', false],
    ])('is paid for once when it %s, the next one again', async (_, stored) => {
      const { held, ids } = await oldPage();
      const before = xp(ids.Zulu);
      const first = buy(ids);
      await flush();
      if (stored) await serve(held[0]);
      await cut(held[0]);
      // The connection is still down when the page first asks again.
      await cut(held[1]);
      expect(store().error).toMatch(/did not answer/);
      await answer(held[2]);
      const left = xp(ids.Zulu);
      const { xpSpent } = (await held[2].served?.json()) as {
        xpSpent: number;
      };
      await drain(held);

      expect(await first).toBe(true);
      expect(xpSpent).toBeGreaterThan(0);
      expect(before - left).toBe(xpSpent);
      expect(store()).toMatchObject({ error: null, isLoading: false });
      expectStoreEqualsServer();

      const second = buy(ids);
      await drain(held);
      expect(await second).toBe(true);
      expect(xp(ids.Zulu)).toBeLessThan(left);
      expectStoreEqualsServer();
    });
  });

  it('is paid for once when the player asks again after the server failed too', async () => {
    const { held, ids } = await oldPage();
    const skill = () => serverPilot(ids.Zulu)?.skills.gunnery;
    const first = store().improveGunnery(ids.Zulu);
    await flush();
    await serve(held[0]);
    await cut(held[0]);
    held[1].done = true;
    held[1].settle({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError('Unexpected token I');
      },
    } as unknown as Response);
    await drain(held);
    expect(await first).toBe(false);
    expect(store().error).toMatch(/try again/i);

    const again = store().improveGunnery(ids.Zulu);
    await drain(held);
    expect(await again).toBe(true);
    expect(skill()).toBe(3);
    expectStoreEqualsServer();
  });
});

it('gives back an ability as a full load would', async () => {
  const { held, ids } = await buildLoadedVault();
  const bought = store().purchaseSPA(ids.Zulu, FLAW);
  await drain(held);
  await bought;
  const removed = store().removeSPA(ids.Zulu, FLAW);
  await drain(held);

  expect(await removed).toBe(true);
  expect(sent(held).filter((path) => path === 'GET /api/pilots')).toEqual([]);
  expectStoreEqualsServer();
});

it('charges the second purchase from what the first one left', async () => {
  const { held, ids } = await buildLoadedVault();
  const first = store().improveGunnery(ids.Zulu);
  await flush();
  await answer(held[0]);
  for (const list of held.filter((r) => isList(r) && !r.done)) await cut(list);

  expect(await first).toBe(true);
  expect(vaultPilot(ids.Zulu)).toMatchObject({
    skills: { gunnery: 3 },
    career: { xp: serverPilot(ids.Zulu)?.career?.xp },
  });
});

it('passes a refused price on without the store’s error', async () => {
  const { held, ids } = await buildLoadedVault();
  const before = store().pilots;
  const paid = store().payFromPilot(ids.Zulu, 'learn-trade', {});
  await drain(held);

  expect(await paid).toMatchObject({
    success: false,
    error: 'Invalid trade request',
  });
  expect(store()).toMatchObject({ pilots: before, error: null });
  expect(held).toHaveLength(1);
});

describe('two changes to one pilot at the same time', () => {
  const both = async (ids: Ids) => [
    store().applyWound(ids.Zulu),
    store().improveGunnery(ids.Zulu),
  ];

  it.each([
    [0, 1, 0, 1],
    [0, 1, 1, 0],
    [1, 0, 0, 1],
    [1, 0, 1, 0],
  ])(
    'handled %i, %i and answered %i, %i: ends on the latest state',
    async (...order) => {
      const { held, ids } = await buildLoadedVault();
      const results = await both(ids);
      await flush();
      const [first, second, answerFirst, answerSecond] = order.map(
        (i) => held[i],
      );
      await serve(first);
      await serve(second);
      await answer(answerFirst);
      await answer(answerSecond);
      await drain(held);

      expect(await Promise.all(results)).toEqual([true, true]);
      expect(vaultPilot(ids.Zulu)).toMatchObject({
        wounds: 1,
        skills: { gunnery: 3 },
      });
      expectStoreEqualsServer();
      expect(sent(held)).not.toContain('GET /api/pilots');
    },
  );

  it('ends on the latest state when a third change overtakes the check', async () => {
    const { held, ids } = await buildLoadedVault();
    const results = await both(ids);
    await flush();
    await answer(held[1]);
    await answer(held[0]);
    // The check of both is read, then a third change is stored and shown.
    const check = held[2];
    await serve(check);
    const third = store().improvePiloting(ids.Zulu);
    await flush();
    await answer(held[3]);
    await answer(check);
    await drain(held);

    expect(await Promise.all([...results, third])).toEqual([true, true, true]);
    expectStoreEqualsServer();
  });

  it.each([
    ['last', 0, 1],
    ['first', 1, 0],
  ])(
    'keeps the newer answer, arriving %s, when the check fails',
    async (_when, answerFirst, answerSecond) => {
      const { held, ids } = await buildLoadedVault();
      const results = await both(ids);
      await flush();
      await serve(held[0]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await serve(held[1]);
      await answer(held[answerFirst]);
      await answer(held[answerSecond]);
      await cut(held[2]);

      expect(await Promise.all(results)).toEqual([true, true]);
      expectStoreEqualsServer();
    },
  );

  it('does not bring a deleted pilot back', async () => {
    const { held, ids } = await buildLoadedVault();
    const renamed = store().updatePilot(ids.Zulu, { name: 'Yankee' });
    const deleted = store().deletePilot(ids.Zulu);
    await flush();
    await serve(held[0]);
    await answer(held[1]);
    await answer(held[0]);
    await drain(held);

    expect(await Promise.all([renamed, deleted])).toEqual([true, true]);
    expect(vaultPilot(ids.Zulu)).toBeUndefined();
    expectStoreEqualsServer();
  });

  it.each([
    ['update', (id: string) => store().updatePilot(id, { name: 'Yankee' })],
    ['skill step', (id: string) => store().improveGunnery(id)],
    ['delete', (id: string) => store().deletePilot(id)],
  ])(
    'removes a pilot another window deleted when a %s is refused',
    async (_what, change) => {
      const { held, ids } = await buildLoadedVault();
      getPilotRepository().delete(ids.Zulu);
      const changed = change(ids.Zulu);
      await drain(held);

      expect(await changed).toBe(false);
      expect(vaultPilot(ids.Zulu)).toBeUndefined();
      expect(store().error).toBe('This pilot has been deleted.');
      expectStoreEqualsServer();
    },
  );
});

describe('awards the server does not have yet', () => {
  /** An award save does not bring back its own save time; nothing shows it. */
  const expectSameButSaveTime = (): void => {
    const strip = (pilots: readonly IPilot[]) =>
      pilots.map((pilot) => ({ ...pilot, updatedAt: undefined }));
    expect(strip(store().pilots)).toMatchObject(strip(serverList()));
  };
  const award: IPilotAward = {
    awardId: 'award-june',
    earnedAt: '3025-06-01T00:00:00.000Z',
    context: { campaignId: 'campaign-1' },
    timesEarned: 1,
  };
  const grant = (id: string): Promise<boolean> => {
    usePilotStore.setState(({ pilots }) => ({
      pilots: pilots.map((p) => (p.id === id ? { ...p, awards: [award] } : p)),
    }));
    return store().savePilotAwards(id);
  };

  it.each(['before', 'after'])(
    'survive a change sent %s their save',
    async (when) => {
      const { held, ids } = await buildLoadedVault();
      const saves = when === 'after' ? [grant(ids.Zulu)] : [];
      const change = store().improveGunnery(ids.Zulu);
      if (when === 'before') saves.push(grant(ids.Zulu));
      await flush();
      const skill = held.find((r) => r.method === 'POST')!;
      await answer(skill);

      expect(awardsOf(vaultPilot(ids.Zulu))).toHaveProperty('award-june');
      await drain(held);
      expect(await Promise.all([change, ...saves])).toEqual([true, true]);
      expect(vaultPilot(ids.Zulu)?.skills.gunnery).toBe(3);
      expectSameButSaveTime();
    },
  );

  it.each(['Zulu', 'Mike'])(
    'are sent again after their save failed, with a change to %s',
    async (changed) => {
      const { held, ids } = await buildLoadedVault();
      const save = grant(ids.Zulu);
      await flush();
      await cut(held[0]);
      expect(await save).toBe(false);

      const change = store().updatePilot(ids[changed], { callsign: 'Ace' });
      await drain(held);
      expect(await change).toBe(true);
      expect(awardsOf(serverPilot(ids.Zulu))).toHaveProperty('award-june');
      expectSameButSaveTime();
    },
  );

  it('of a pilot this page does not know stay in the browser', async () => {
    const { held, ids } = await buildLoadedVault();
    const key = 'mekstation:unsaved-pilot:pilot-of-another-tab';
    window.localStorage.setItem(key, '{}');
    const change = store().updatePilot(ids.Zulu, { callsign: 'Ace' });
    await drain(held);
    await change;

    expect(window.localStorage.getItem(key)).toBe('{}');
  });
});

describe('a change before any list was loaded', () => {
  const campaign = {} as Parameters<typeof outcomesAwaitPilotVault>[0];
  /** Whether a battle of the pilot waits for the vault to load. */
  const battleWaits = (pilotId: string) =>
    outcomesAwaitPilotVault(
      campaign,
      [{ unitDeltas: [{ pilotRef: pilotId, unitId: 'unit' }] }] as never,
      {
        vault: usePilotStore,
        roster: { getState: () => ({ pilots: [{ pilotId }] }) },
      } as never,
    );

  it('does not wait for the list, which it asks for once', async () => {
    const { held, ids } = buildVault();
    const created = [];
    for (const name of ['One', 'Two', 'Three']) {
      const create = store().createRandom({ name });
      await flush();
      await answer(open(held, 'POST')[0]);
      created.push(await create);
    }
    expect(created).toEqual([
      expect.any(String),
      expect.any(String),
      expect.any(String),
    ]);
    const lists = held.filter(isList);
    expect(lists).toHaveLength(1);
    // Three pilots are not the vault.
    expect(store()).toMatchObject({ vaultLoaded: false, isLoading: true });
    expect(battleWaits(ids.Zulu)).toBe(true);
    expect(battleWaits(created[0]!)).toBe(false);

    await answer(lists[0]);
    expect(store()).toMatchObject({ vaultLoaded: true, isLoading: false });
    expectStoreEqualsServer();
    expect(battleWaits(ids.Zulu)).toBe(false);
  });

  it('keeps every pilot created while the list was on its way', async () => {
    const { held } = buildVault();
    const first = store().createRandom({ name: 'One' });
    await flush();
    await answer(held[0]);
    await first;
    const list = held.find(isList)!;
    await serve(list);
    const second = store().createRandom({ name: 'Two' });
    await flush();
    await answer(open(held, 'POST')[0]);
    await second;
    await answer(list);

    expectStoreEqualsServer();
  });

  it('leaves the vault unloaded when the list fails', async () => {
    const { held, ids } = buildVault();
    const create = store().createRandom({ name: 'One' });
    await flush();
    await answer(held[0]);
    const list = held.find(isList)!;
    list.done = true;
    list.settle(jsonResponse(500, {}));
    await flush();

    expect(await create).toEqual(expect.any(String));
    expect(store()).toMatchObject({ vaultLoaded: false, isLoading: false });
    expect(battleWaits(ids.Zulu)).toBe(true);
  });
});
