/**
 * Hiding or closing the page while a trade waits for its answer. The closing
 * save carries the whole campaign, so it would store the trade a second way and
 * the answer to the trade's own save would no longer decide it. The stores, the
 * save route and SQLite are the real ones.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { resetDayWorld } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import {
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { hireFromMarket, saveTrade } from '@/stores/campaign/saveTrade';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';
import { ASK_AGAIN_AFTER_MS } from '@/utils/loadJson';

import { send } from './campaignRouteFetch.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const START = 5_000_000;
const originalFetch = global.fetch;
const live = () => useCampaignStore().getState().campaign!;
const persistence = () => useCampaignPersistenceStore.getState();
const rename = (name: string) =>
  void useCampaignStore().getState().updateCampaign({ name });
const order = () =>
  saveTrade(() =>
    addAcquisitionRequest({
      partName: 'Medium Laser',
      quantity: 1,
      availability: AvailabilityRating.C,
      isConsumable: false,
    }),
  );

let visibility: jest.SpyInstance;
function show(state: 'hidden' | 'visible') {
  visibility.mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}
const LEAVE = {
  'a tab switch and back': () => {
    show('hidden');
    show('visible');
  },
  'a hidden tab': () => show('hidden'),
  'a page hide': () => window.dispatchEvent(new Event('pagehide')),
  'a page hide in a hidden tab': () => {
    window.dispatchEvent(new Event('pagehide'));
    show('hidden');
  },
} as const;
const leaving = Object.keys(LEAVE) as (keyof typeof LEAVE)[];

beforeEach(async () => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  resetDayWorld();
  visibility = jest
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('visible');
  localStorage.clear();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
  await savedCampaign('Trades');
});

afterEach(() => {
  resetDayWorld();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  localStorage.clear();
  global.fetch = originalFetch;
});

async function savedCampaign(name: string): Promise<void> {
  const store = useCampaignStore();
  const id = store.getState().createCampaign(name, 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  persistence().initializeCreatedCampaign(id);
  store.setState({
    campaign: {
      ...live(),
      finances: { transactions: [], balance: new Money(START) },
    },
  });
  installCampaignPersistenceWiring();
  expect((await persistence().saveCampaign()).status).toBe('saved');
}

async function row(id = live().id) {
  const response = await send(`/api/campaigns/${id}`);
  return (await response.json()) as SerializedCampaign;
}

/** The page and SQLite hold the same money, ledger and orders. */
async function expectAgreement(orders: number): Promise<void> {
  const { body } = await row();
  const { finances, shoppingList } = live();
  expect(body.finances.transactions).toHaveLength(orders);
  expect(body.shoppingList?.items ?? []).toHaveLength(orders);
  expect(finances.balance.amount).toBe(body.finances.balance);
  expect(finances.transactions.map(({ id }) => id)).toEqual(
    body.finances.transactions.map(({ id }) => id),
  );
  expect((shoppingList?.items ?? []).map(({ id }) => id)).toEqual(
    (body.shoppingList?.items ?? []).map(({ id }) => id),
  );
  if (orders === 0) expect(body.finances.balance).toBe(START);
}

type Answer = 'saved' | 'refused' | 'lost, stored' | 'lost, not stored';

/** Records every PUT and holds the first one until `release`. */
function holdTrade(answer: Answer, later: (typeof fetch)[] = []) {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const writes: { keepalive: boolean; orders: number }[] = [];
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return send(url, init);
    const { envelope } = JSON.parse(String(init.body)) as {
      envelope: SerializedCampaign;
    };
    writes.push({
      keepalive: !!init.keepalive,
      orders: envelope.body.shoppingList?.items.length ?? 0,
    });
    if (writes.length > 1) return (later.shift() ?? send)(url, init);
    // SQLite has the row before the page is left when the answer says so.
    const stored =
      answer === 'saved' || answer === 'lost, stored'
        ? await send(url, init)
        : undefined;
    started.resolve();
    await release.promise;
    if (answer === 'refused') return reply(400, { error: 'Bad request.' });
    if (answer !== 'saved') throw new TypeError('Failed to fetch');
    return stored!;
  }) as typeof fetch;
  return { started: started.promise, release: release.resolve, writes };
}

/** Lets the retry of an unanswered save and its answer happen. */
const retry = () => jest.advanceTimersByTimeAsync(ASK_AGAIN_AFTER_MS + 1);
/** Longer than the automatic save waits. */
const autosave = () => jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS + 1);

describe.each(leaving)('%s while an order waits for its answer', (how) => {
  it.each<[Answer, boolean, number]>([
    ['saved', true, 1],
    ['refused', false, 1],
    ['lost, stored', true, 2],
    ['lost, not stored', true, 2],
  ])(
    'leaves an answer that is %s to decide it',
    async (answer, applied, puts) => {
      const held = holdTrade(answer);
      const placed = order();
      await held.started;
      LEAVE[how]();
      // A closing save and the read a returning tab makes would end in here.
      await jest.advanceTimersByTimeAsync(0);
      held.release();
      if (puts > 1) await retry();
      expect((await placed).applied).toBe(applied);
      expect(held.writes).toEqual(
        Array.from({ length: puts }, () => ({ keepalive: false, orders: 1 })),
      );
      const orders = applied ? 1 : 0;
      await expectAgreement(orders);

      // The campaign still takes saves, and another order is billed once.
      expect((await persistence().saveCampaign()).status).toBe('saved');
      rename('Afterwards');
      await autosave();
      expect((await row()).body.name).toBe('Afterwards');
      expect(persistence().dirty).toBe(false);
      await expectAgreement(orders);
      expect((await order()).applied).toBe(true);
      await expectAgreement(orders + 1);
    },
  );

  it('sends nothing between a lost answer and the retry', async () => {
    const held = holdTrade('lost, not stored', [
      (async () => reply(400, { error: 'Bad request.' })) as typeof fetch,
    ]);
    // The player is told at the moment the pause before the retry begins.
    jest.mocked(toast).mockImplementationOnce(() => void LEAVE[how]());
    const placed = order();
    await held.started;
    held.release();
    await retry();
    expect((await placed).applied).toBe(false);
    expect(held.writes.filter(({ keepalive }) => keepalive)).toEqual([]);
    expect(held.writes).toHaveLength(2);
    await expectAgreement(0);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    await expectAgreement(0);
  });

  it('saves an edit made meanwhile after the answer, not before', async () => {
    const held = holdTrade('saved');
    const placed = order();
    await held.started;
    rename('Edited while waiting');
    LEAVE[how]();
    await autosave();
    expect(held.writes).toHaveLength(1);
    held.release();
    expect((await placed).applied).toBe(true);
    await autosave();
    expect(held.writes.map(({ keepalive }) => keepalive)).toEqual([
      false,
      false,
    ]);
    expect((await row()).body.name).toBe('Edited while waiting');
    expect(persistence().dirty).toBe(false);
    await expectAgreement(1);
  });
});

it.each(leaving)('still saves an ordinary edit on %s', async (how) => {
  // After a refused trade, so that nothing of it keeps the closing save back.
  const held = holdTrade('refused');
  const placed = order();
  await held.started;
  held.release();
  expect((await placed).applied).toBe(false);
  rename('Closing edit');
  LEAVE[how]();
  await jest.advanceTimersByTimeAsync(0);
  expect(held.writes.slice(1)).toEqual([{ keepalive: true, orders: 0 }]);
  expect((await row()).body.name).toBe('Closing edit');
  show('visible');
  await autosave();
  expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
  await expectAgreement(0);
});

it('still saves an edit of another campaign while the order of the first one waits', async () => {
  const second = live().id;
  await savedCampaign('First');
  const first = live().id;
  const held = holdTrade('refused');
  const placed = order();
  await held.started;
  await persistence().loadCampaign(second);
  expect(live().id).toBe(second);
  rename('Second, edited');
  LEAVE['a page hide']();
  await jest.advanceTimersByTimeAsync(0);
  expect(held.writes.at(-1)).toEqual({ keepalive: true, orders: 0 });
  expect((await row()).body.name).toBe('Second, edited');
  held.release();
  expect((await placed).applied).toBe(false);
  expect((await row(first)).body.finances.transactions).toEqual([]);
});

it.each<Answer>(['lost, stored', 'lost, not stored'])(
  'opens a campaign that still takes saves after the page closed on an order whose answer is %s',
  async (answer) => {
    const id = live().id;
    const held = holdTrade(answer);
    void order();
    await held.started;
    LEAVE['a page hide']();
    // The page is gone: nothing of it runs any more.
    uninstallCampaignPersistenceWiring();
    jest.clearAllTimers();
    const reopened = openWindow();
    try {
      await reopened.open(id);
      await autosave();
      const { body } = await row(id);
      const campaign = reopened.campaign.getState().campaign!;
      expect(held.writes.filter(({ keepalive }) => keepalive)).toEqual([]);
      if (answer === 'lost, stored')
        expect(body.finances.transactions).toHaveLength(1);
      expect(body.shoppingList?.items ?? []).toHaveLength(
        body.finances.transactions.length,
      );
      expect(campaign.finances.balance.amount).toBe(body.finances.balance);
      reopened.rename('Reopened');
      expect((await reopened.save()).status).toBe('saved');
      expect((await row(id)).body).toMatchObject({
        name: 'Reopened',
        finances: { balance: body.finances.balance },
      });
    } finally {
      reopened.close();
    }
  },
);

it.each<Answer>(['lost, stored', 'lost, not stored'])(
  'keeps an edit made while the order waited when the page closes before an answer that is %s',
  async (answer) => {
    const id = live().id;
    const held = holdTrade(answer);
    void order();
    await held.started;
    rename('Edited while waiting');
    LEAVE['a page hide']();
    uninstallCampaignPersistenceWiring();
    jest.clearAllTimers();
    expect((await row(id)).body.name).toBe('Trades');
    expect(held.writes).toEqual([{ keepalive: false, orders: 1 }]);
    const reopened = openWindow();
    try {
      await reopened.open(id);
      await autosave();
      const { body } = await row(id);
      expect(body.name).toBe('Edited while waiting');
      expect(body.finances.transactions).toHaveLength(1);
      expect(body.shoppingList?.items).toHaveLength(1);
      expect(reopened.persistence.getState().dirty).toBe(false);
    } finally {
      reopened.close();
    }
  },
);

it.each(['pilot', 'unit'] as const)(
  'keeps a %s edit made while a hire waited when the page closes before the answer',
  async (what) => {
    const id = live().id;
    const campaign: ICampaignWithCommand = {
      ...live(),
      personnelMarket: SAMPLE_CANDIDATES,
    };
    useCampaignStore().setState({ campaign });
    expect((await persistence().saveCampaign()).status).toBe('saved');
    const held = holdTrade('lost, not stored');
    void hireFromMarket(SAMPLE_CANDIDATES[0].id);
    await held.started;
    const roster = useCampaignRosterStore;
    if (what === 'pilot')
      roster.setState(({ pilots }) => ({
        pilots: pilots.map((pilot) => ({ ...pilot, xp: 1 })),
      }));
    // The trade itself does not watch the units: only the edit counter tells.
    else {
      roster.getState().addUnit({
        unitId: 'waiting-unit',
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        unitName: 'Atlas AS7-D',
        chassisVariant: 'AS7-D',
        readiness: 'Ready',
      });
      persistence().markDirty();
    }
    LEAVE['a page hide']();
    uninstallCampaignPersistenceWiring();
    jest.clearAllTimers();
    const reopened = openWindow();
    try {
      await reopened.open(id);
      const { pilots, units } = reopened.roster.getState();
      const { transactions } = reopened.campaign.getState().campaign!.finances;
      expect(pilots).toHaveLength(1);
      expect(transactions).toHaveLength(1);
      if (what === 'pilot') expect(pilots[0]?.xp).toBe(1);
      else expect(units.map(({ unitId }) => unitId)).toEqual(['waiting-unit']);
      expect((await reopened.save()).status).toBe('saved');
      const { body } = await row(id);
      expect(body.rosterProjection?.pilots).toHaveLength(1);
      expect(body.finances.transactions).toHaveLength(1);
    } finally {
      reopened.close();
    }
  },
);

it('keeps a host’s edit made while the order waited when the page closes', async () => {
  const id = live().id;
  useCampaignStore().setState({
    campaign: {
      ...live(),
      coopSession: createHostCoopSession('ROOM12', 'match-trade'),
    },
  });
  expect((await persistence().saveCampaign()).status).toBe('saved');
  const held = holdTrade('lost, not stored');
  void order();
  await held.started;
  rename('Edited while waiting');
  LEAVE['a page hide']();
  uninstallCampaignPersistenceWiring();
  jest.clearAllTimers();
  const reopened = openWindow();
  try {
    await reopened.open(id);
    const campaign = reopened.campaign.getState().campaign!;
    expect(campaign.name).toBe('Edited while waiting');
    expect(campaign.shoppingList?.items).toHaveLength(1);
    expect(campaign.finances.transactions).toHaveLength(1);
    expect(reopened.persistence.getState().dirty).toBe(true);
  } finally {
    reopened.close();
  }
});

it.each([
  ['an edited order in a hidden tab', true, 'a hidden tab'],
  ['an order alone after the page closed', false, 'a page hide'],
] as const)('does not show another window %s', async (_, edited, how) => {
  const id = live().id;
  const held = holdTrade('refused');
  const placed = order();
  await held.started;
  if (edited) rename('Edited while waiting');
  LEAVE[how]();
  const other = openWindow();
  try {
    await other.open(id);
    const campaign = other.campaign.getState().campaign!;
    expect(campaign.name).toBe('Trades');
    expect(campaign.shoppingList?.items ?? []).toHaveLength(0);
    expect(campaign.finances.balance.amount).toBe(START);
    expect(other.persistence.getState().dirty).toBe(false);
  } finally {
    other.close();
    held.release();
    await placed;
  }
});

it.each<Answer>(['saved', 'refused', 'lost, stored', 'lost, not stored'])(
  'keeps an edit made while the order waited when another campaign is opened and the answer is %s',
  async (answer) => {
    const second = live().id;
    await savedCampaign('First');
    const first = live().id;
    const held = holdTrade(answer);
    const placed = order();
    await held.started;
    rename('Edited while waiting');
    await persistence().loadCampaign(second);
    held.release();
    await placed;
    expect((await row(first)).body.name).toBe('First');
    await persistence().loadCampaign(first);
    expect(live().name).toBe('Edited while waiting');
    await autosave();
    expect((await row(first)).body.name).toBe('Edited while waiting');
    expect(persistence().dirty).toBe(false);
    await expectAgreement(1);
  },
);

it('leaves an order alone to the server when another campaign is opened', async () => {
  const second = live().id;
  await savedCampaign('First');
  const first = live().id;
  const held = holdTrade('refused');
  const placed = order();
  await held.started;
  await persistence().loadCampaign(second);
  held.release();
  expect((await placed).applied).toBe(false);
  await persistence().loadCampaign(first);
  await autosave();
  expect(held.writes).toHaveLength(1);
  await expectAgreement(0);
});

describe('an order still being packed when the page is hidden', () => {
  const streams = ['CompressionStream', 'Blob', 'Response'] as const;
  const originals = streams.map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  afterEach(() => {
    for (const [name, original] of originals)
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
  });

  it('is sent at once as its own save, and only that', async () => {
    const packing = Promise.withResolvers<void>();
    // jsdom has no streams. This packing never ends.
    const fakes = {
      CompressionStream: class {},
      Blob: class {
        stream = () => ({ pipeThrough: () => null });
      },
      Response: class {
        arrayBuffer = () => {
          packing.resolve();
          return new Promise(() => undefined);
        };
      },
    };
    for (const name of streams)
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: fakes[name],
      });
    const held = holdTrade('refused');
    const placed = order();
    await packing.promise;
    expect(held.writes).toEqual([]);
    LEAVE['a page hide']();
    await held.started;
    held.release();
    expect((await placed).applied).toBe(false);
    expect(held.writes).toEqual([{ keepalive: false, orders: 1 }]);
    await expectAgreement(0);
  });
});
