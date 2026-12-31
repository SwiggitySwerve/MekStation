/**
 * A refused trade and a tab lost before its next save. Reopen with fresh
 * stores, using jsdom's real quota and the campaign route over SQLite.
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
  return {
    units: units.map(({ unitId }) => unitId),
    pilots: pilots.map(({ pilotId }) => pilotId),
    balance: campaign.getState().campaign!.finances.balance.amount,
  };
}

function serverHolds(id: string) {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  const { name, finances, rosterProjection } = read.record.body;
  return {
    name,
    units: rosterProjection?.units.map(({ unitId }) => unitId) ?? [],
    pilots: rosterProjection?.pilots.map(({ pilotId }) => pilotId) ?? [],
    balance: finances.balance,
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
async function checkAfterCrash(id: string, before: ReturnType<typeof holds>) {
  expect(holds(firstPage())).toEqual(before);
  uninstallCampaignPersistenceWiring();
  jest.clearAllTimers();
  localStorage.removeItem(OTHER);
  const page = openWindow();
  try {
    expect(await page.persistence.getState().loadCampaign(id)).toBe(true);
    const shown = holds(page);
    page.rename('Later Edit');
    await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);
    expect({ shown, server: serverHolds(id) }).toEqual({
      shown: before,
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
