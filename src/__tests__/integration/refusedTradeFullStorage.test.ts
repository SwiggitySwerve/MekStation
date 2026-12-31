/**
 * Trades that meet a full browser cache before or after the server answers.
 * Use jsdom's real quota and the campaign route over SQLite.
 */
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { CAMPAIGN_STORE_PERSIST_NAME as CAMPAIGN } from '@/lib/campaign/persistence/lifecycleStorage';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { CAMPAIGN_ROSTER_STORE_NAME as ROSTER } from '@/services/persistence/browserStoreNames';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { resetDayWorld } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import {
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { hireFromMarket } from '@/stores/campaign/saveTrade';
import {
  buyUnit,
  quoteUnitSale,
  sellUnit,
} from '@/stores/campaign/unitMarketActions';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { subscribeToStorageWriteReceipts } from '@/stores/utils/clientSafeStorage';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';
import { ASK_AGAIN_AFTER_MS } from '@/utils/loadJson';

import { send } from './campaignRouteFetch.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
const mockDesigns: { read?: typeof readAssignedDesign } = {};
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: async (
    id: string,
    unit: Parameters<typeof readAssignedDesign>[1],
  ) => mockDesigns.read!(id, unit),
}));

const OTHER = 'other';
const UNIT = 'bought-umo-1';
const originalFetch = global.fetch;
const persistence = () => useCampaignPersistenceStore.getState();
const firstPage = () => ({
  campaign: useCampaignStore(),
  roster: useCampaignRosterStore,
});
let refuse: (() => void) | undefined;

/** The characters jsdom's localStorage takes include the names of the keys. */
function leaveRoom(room: number): void {
  localStorage.removeItem(OTHER);
  const used = Object.keys(localStorage).reduce(
    (sum, key) => sum + key.length + localStorage.getItem(key)!.length,
    0,
  );
  localStorage.setItem(
    OTHER,
    'x'.repeat(5_000_000 - used - OTHER.length - room),
  );
}

function holds({ campaign, roster }: ReturnType<typeof firstPage>) {
  const { units, pilots } = roster.getState();
  const live: ICampaignWithCommand = campaign.getState().campaign!;
  return {
    units: units.map(({ unitId }) => unitId),
    pilots: pilots.map(({ pilotId }) => pilotId),
    balance: live.finances.balance.amount,
    ledger: live.finances.transactions.map(({ id }) => id),
    offers: live.personnelMarket?.map(({ id }) => id),
  };
}

function serverHolds(id: string) {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  const { name, finances, rosterProjection, personnelMarket } =
    read.record.body;
  return {
    name,
    units: rosterProjection?.units.map(({ unitId }) => unitId) ?? [],
    pilots: rosterProjection?.pilots.map(({ pilotId }) => pilotId) ?? [],
    balance: finances.balance,
    ledger: finances.transactions.map(({ id }) => id),
    offers: personnelMarket?.map(({ id }) => id),
  };
}

/** A saved campaign that is offered a Locust, or has bought it. */
async function savedCampaign(owned: boolean): Promise<string> {
  const { campaign, roster } = firstPage();
  const id = campaign
    .getState()
    .createCampaign('Trade', 'mercenary', { startingFunds: 5_000_000 });
  roster.getState().initRoster(id);
  installCampaignPersistenceWiring();
  void campaign.getState().updateCampaign({
    currentDate: new Date('3025-01-02T00:00:00.000Z'),
    personnelMarket: SAMPLE_CANDIDATES,
    unitMarket: [
      {
        id: 'umo-1',
        unitId: 'locust-lct-1v',
        unitName: 'Locust LCT-1V',
        rarity: UnitMarketRarity.UNCOMMON,
        marketType: UnitMarketType.OPEN,
        quality: 'C',
        pricePercent: 110,
        baseCost: 1_512_400,
        expirationDate: '3025-01-31',
      },
    ],
  } as Partial<ICampaignWithCommand>);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  if (owned) {
    expect(await buyUnit('umo-1')).toEqual({ applied: true });
    expect((await persistence().saveCampaign()).status).toBe('saved');
  }
  return id;
}

/** No close event or outstanding timer of the first page gets a chance to save. */
async function checkAfterCrash(
  id: string,
  before: ReturnType<typeof holds>,
  expectedName = 'Trade',
) {
  const live = holds(firstPage());
  uninstallCampaignPersistenceWiring();
  jest.clearAllTimers();
  localStorage.removeItem(OTHER);
  const page = openWindow();
  try {
    expect(await page.persistence.getState().loadCampaign(id)).toBe(true);
    const shown = holds(page);
    const name = page.campaign.getState().campaign?.name;
    page.rename('Later Edit');
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    expect({ live, shown, name, server: serverHolds(id) }).toEqual({
      live: before,
      shown: before,
      name: expectedName,
      server: { name: 'Later Edit', ...before },
    });
  } finally {
    page.close();
  }
}

beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  resetDayWorld();
  localStorage.clear();
  getSQLiteService({ path: ':memory:' }).initialize();
  refuse = undefined;
  mockDesigns.read = readAssignedDesign;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && refuse) {
      refuse();
      refuse = undefined;
      return reply(403, {
        kind: 'refused',
        code: 'MONEY_MISMATCH',
        reason: 'money-mismatch',
        error: 'Look at the price again.',
      });
    }
    if (url.startsWith('/api/')) return send(url, init);
    const file = path.join(process.cwd(), 'public', url);
    return reply(200, JSON.parse(fs.readFileSync(file, 'utf8')));
  }) as typeof fetch;
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  resetDayWorld();
  localStorage.clear();
  global.fetch = originalFetch;
});

const denied = { applied: false, reason: 'Look at the price again.' };

// Without the design's limits, removing a unit makes the campaign copy grow.
// With limits the removal frees room, which can be taken before the refusal.
it.each<[string, boolean, number, string[]]>([
  ['the roster does not fit', false, 200, [ROSTER]],
  ['the campaign does not fit', true, 0, [CAMPAIGN]],
  ['both fit, without limits', false, 100_000, []],
  ['both fit, with limits', true, 100_000, []],
  ['another tab takes the freed room', true, 100_000, [ROSTER, CAMPAIGN]],
])('undoes a refused sale when %s', async (_what, limits, room, missed) => {
  const id = await savedCampaign(true);
  if (!limits)
    mockDesigns.read = () => ({ kind: 'refused', message: 'No answer.' });
  expect(await persistence().loadCampaign(id)).toBe(true);
  mockDesigns.read = readAssignedDesign;
  const before = holds(firstPage());
  expect(before.units).toEqual([UNIT]);
  const quote = await quoteUnitSale(UNIT);
  if (quote.kind !== 'price') throw new Error(quote.reason);

  leaveRoom(room);
  const failed = new Set<string>();
  const stop = subscribeToStorageWriteReceipts(({ key, status }) => {
    if (status === 'failed' && (key === CAMPAIGN || key === ROSTER))
      failed.add(key);
  });
  try {
    refuse = () => {
      if (missed.length === 2) leaveRoom(0);
      failed.clear();
    };
    expect(await sellUnit(UNIT, quote.price)).toEqual(denied);
    expect(failed).toEqual(new Set(missed));
  } finally {
    stop();
  }
  await checkAfterCrash(id, before);
});

const full = { applied: false, reason: "this browser's storage is full" };
it.each<[number, typeof denied]>([
  [0, full],
  [200, full],
  [300, denied],
  [100_000, denied],
])(
  'undoes a failed purchase with room for %i characters',
  async (room, failure) => {
    const id = await savedCampaign(false);
    const before = holds(firstPage());
    leaveRoom(room);
    refuse = () => undefined;
    expect(await buyUnit('umo-1')).toEqual(failure);
    refuse = undefined;
    await checkAfterCrash(id, before);
  },
);

it('does not enroll a recruit after a refused hire when the restored roster cannot be cached', async () => {
  const id = await savedCampaign(false);
  const before = holds(firstPage());
  const { setItem } = Storage.prototype;
  refuse = () => {
    jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === ROSTER)
          throw new DOMException('Storage full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
  };
  try {
    expect(await hireFromMarket(SAMPLE_CANDIDATES[0].id)).toMatchObject(denied);
  } finally {
    jest.restoreAllMocks();
  }
  await checkAfterCrash(id, before);
});

it.each([0, 500])(
  'keeps a rename made during the save before a sale with %i characters free',
  async (room) => {
    const id = await savedCampaign(true);
    expect(await persistence().loadCampaign(id)).toBe(true);
    const before = holds(firstPage());
    const quote = await quoteUnitSale(UNIT);
    if (quote.kind !== 'price') throw new Error(quote.reason);
    const { campaign } = firstPage();
    void campaign.getState().updateCampaign({ name: 'First change' });
    const fetch = global.fetch;
    let writes = 0;
    global.fetch = async (url, init) => {
      const result = await fetch(url, init);
      if (init?.method === 'PUT' && ++writes === 1) {
        // The server stored the first change. The player keeps typing before
        // its answer reaches the page. A premature sale would be refused.
        void campaign.getState().updateCampaign({ name: 'Newer change' });
        leaveRoom(room);
        refuse = () => leaveRoom(room);
      }
      return result;
    };
    const result = await sellUnit(UNIT, quote.price);
    global.fetch = fetch;
    refuse = undefined;
    expect(campaign.getState().campaign?.name).toBe('Newer change');
    await checkAfterCrash(id, before, 'Newer change');
    expect(result).toEqual({
      applied: false,
      reason: expect.stringMatching(/changed.*try again/i),
    });
    expect(writes).toBe(1);
  },
);

it('undoes a hire when the charge fits but the new pilot and the restored campaign do not', async () => {
  const id = await savedCampaign(false);
  const before = holds(firstPage());
  const candidate = SAMPLE_CANDIDATES[0];
  expect(before.offers).toContain(candidate.id);
  leaveRoom(60);
  let charged = false;
  let rosterFailed = false;
  let restoreFailed = false;
  const stop = subscribeToStorageWriteReceipts(({ key, status }) => {
    if (key === CAMPAIGN && status === 'saved' && !rosterFailed) {
      const stored = JSON.parse(localStorage.getItem(CAMPAIGN)!).state.campaign;
      charged = stored.finances.balance < before.balance;
    }
    if (key === ROSTER && status === 'failed') rosterFailed = true;
    if (rosterFailed && key === CAMPAIGN && status === 'failed')
      restoreFailed = true;
  });
  const submitted = jest.fn();
  refuse = submitted;
  try {
    expect(await hireFromMarket(candidate.id)).toEqual(full);
  } finally {
    stop();
    refuse = undefined;
  }
  expect(submitted).not.toHaveBeenCalled();
  await checkAfterCrash(id, before);
  expect({ charged, rosterFailed, restoreFailed }).toEqual({
    charged: true,
    rosterFailed: true,
    restoreFailed: true,
  });
});

it.each([
  ['hire', `act-hired-${SAMPLE_CANDIDATES[0].id}`],
  ['purchase', `act-unit-purchase-${UNIT}`],
  ['sale', `act-unit-sale-${UNIT}`],
])(
  'confirms a saved %s when storage fills and the reply is lost',
  async (trade, activityId) => {
    const id = await savedCampaign(trade === 'sale');
    const before = holds(firstPage());
    const quote = trade === 'sale' ? await quoteUnitSale(UNIT) : null;
    if (quote?.kind === 'refused') throw new Error(quote.reason);

    const fetch = global.fetch;
    let firstStatus: number | undefined;
    global.fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (init?.method === 'PUT' && firstStatus === undefined) {
        firstStatus = response.status;
        leaveRoom(0);
        throw new TypeError('Lost reply');
      }
      return response;
    };
    const operation = quote
      ? sellUnit(UNIT, quote.price)
      : trade === 'hire'
        ? hireFromMarket(SAMPLE_CANDIDATES[0].id)
        : buyUnit('umo-1');
    const [result] = await Promise.all([
      operation,
      jest.advanceTimersByTimeAsync(ASK_AGAIN_AFTER_MS),
    ]);

    expect(firstStatus).toBe(200);
    expect(result).toMatchObject({ applied: true });
    const after = holds(firstPage());
    expect(after.ledger).toHaveLength(before.ledger.length + 1);
    expect(serverHolds(id)).toEqual({ name: 'Trade', ...after });
    const { pendingWrite, activityLog } = firstPage().campaign.getState();
    expect(pendingWrite).toBeNull();
    expect(
      activityLog.filter((entry) => entry.id === activityId),
    ).toMatchObject([{ campaignId: id }]);
    localStorage.removeItem(OTHER);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(serverHolds(id)).toEqual({ name: 'Trade', ...after });
    const reloaded = openWindow();
    try {
      expect(reloaded.campaign.getState().activityLog).toEqual(activityLog);
    } finally {
      reloaded.close();
    }
  },
);
