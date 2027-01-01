/** Earlier saves must not commit an order before the trade gets its own answer. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  bearerOf,
  mintIdentity,
  routeCampaignFetch,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { reply } from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { hireFromMarket, saveTrade } from '@/stores/campaign/saveTrade';
import { buyUnit } from '@/stores/campaign/unitMarketActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';

import { skipPauses } from './storeApi.test-helpers';

const matchId = 'trade-queue';
const roomCode = 'ABC234';
const persistence = () => useCampaignPersistenceStore.getState();
const originalSave = persistence().saveCampaign;
const save = () => persistence().saveCampaign();
const roster = () => useCampaignRosterStore.getState();
const live = () => campaignStore().getState().campaign!;
const order = () =>
  saveTrade(() =>
    addAcquisitionRequest({
      partName: 'Medium Laser',
      quantity: 1,
      availability: AvailabilityRating.C,
      isConsumable: false,
    }),
  );

function row() {
  const read = readCampaign(live().id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

useTempCampaignDatabase('trade-queue-');

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
  roster().reset();
  persistence().reset();
  _resetCoopRuntimeSessions();
  jest.spyOn(global, 'fetch').mockImplementation(routeCampaignFetch);
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  _resetCampaignHostRegistry();
  useCampaignPersistenceStore.setState({ saveCampaign: originalSave });
  persistence().reset();
  resetCampaignStore();
});

async function savedCampaign(host = false) {
  const store = campaignStore();
  const id = store
    .getState()
    .createCampaign(
      'Trades',
      'mercenary',
      { startingFunds: 5_000_000 },
      host
        ? { coopSession: createHostCoopSession(roomCode, matchId) }
        : undefined,
    );
  roster().initRoster(id);
  const locust = UNIT_MARKET_DESIGNS.find(({ id }) => id === 'locust-lct-1v')!;
  const campaign: ICampaignWithCommand = {
    ...live(),
    currentDate: new Date('3025-01-02T00:00:00Z'),
    personnelMarket: SAMPLE_CANDIDATES,
    unitMarket: [
      {
        id: 'umo-1',
        unitId: locust.id,
        unitName: locust.name,
        rarity: UnitMarketRarity.UNCOMMON,
        marketType: UnitMarketType.OPEN,
        quality: 'C',
        pricePercent: 110,
        baseCost: locust.baseCost,
        expirationDate: '3025-01-31',
      },
    ],
  };
  store.setState({ campaign });
  installCampaignPersistenceWiring();
  expect((await save()).status).toBe('saved');
  if (!host) return;
  const { playerId, wire } = await bearerOf(await mintIdentity('queue-host'));
  storeCoopCampaignToken({
    matchId,
    playerId,
    wireToken: wire,
    displayName: 'Host',
  });
  rememberHostedCoopMatch(matchId, playerId);
  await getCampaignHostRegistry().register(matchId, {
    campaignId: id,
    hostPlayerId: playerId,
    roomCode,
    state: authoritativeStateFromSerializedCampaign(row()),
  });
}

/**
 * Identify the trade's own PUT by its sent-body notification. A refusal by
 * request number would hit a different save once the queue changes order.
 */
function traceSaves(
  onTrade: (input: RequestInfo | URL, init: RequestInit) => Promise<Response>,
) {
  const writes: { trade: boolean; entries: number; status: number }[] = [];
  let sent: jest.SpyInstance | undefined;
  useCampaignPersistenceStore.setState({
    saveCampaign(options) {
      if (options?.confirmTrade)
        sent = jest.spyOn(options.confirmTrade, 'noteSent');
      return originalSave(options);
    },
  });
  jest.mocked(global.fetch).mockImplementation(async (input, init) => {
    if (init?.method !== 'PUT') return routeCampaignFetch(input, init);
    const trade = !!sent?.mock.calls.length;
    sent?.mockClear();
    const { envelope } = JSON.parse(String(init.body)) as {
      envelope: SerializedCampaign;
    };
    const answer = await (trade ? onTrade : routeCampaignFetch)(input, init);
    writes.push({
      trade,
      entries: envelope.body.finances.transactions.length,
      status: answer.status,
    });
    return answer;
  });
  return writes;
}

/** Wait for the mutation while the first clean save holds the queue. */
async function withQueuedSave(
  act: () => Promise<{ applied: boolean }>,
  afterStage?: () => void,
) {
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const staged = Promise.withResolvers<void>();
  const send = jest.mocked(global.fetch).getMockImplementation()!;
  jest.mocked(global.fetch).mockImplementationOnce(async (input, init) => {
    held.resolve();
    await release.promise;
    return send(input, init);
  });
  const first = save();
  await held.promise;
  const queued = save();
  const stop = useCampaignPersistenceStore.subscribe(({ dirty }) => {
    if (dirty) staged.resolve();
  });
  const placed = act();
  try {
    await Promise.race([staged.promise, placed]);
    afterStage?.();
  } finally {
    stop();
    release.resolve();
  }
  const [prior, ordinary, result] = await Promise.all([first, queued, placed]);
  expect(prior.status).toBe('saved');
  expect(ordinary.status).toBe('saved');
  return result;
}

const trades = {
  order,
  refund: () =>
    saveTrade(() => removeAcquisitionRequest(live().shoppingList!.items[0].id)),
  hire: () => hireFromMarket(SAMPLE_CANDIDATES[0].id),
  purchase: () => buyUnit('umo-1'),
};

describe.each(['solo', 'live host'])('%s', (mode) => {
  const kinds: (keyof typeof trades)[] = ['order', 'refund', 'purchase'];
  // A co-op hire goes through the host's command route.
  if (mode === 'solo') kinds.push('hire');
  it.each(kinds)(
    'keeps a refused %s out of a previously queued save',
    async (kind) => {
      const host = mode === 'live host';
      await savedCampaign(host);
      if (kind === 'refund') expect((await order()).applied).toBe(true);
      const before = row().body;
      const writes = traceSaves(async (input, init) =>
        host
          ? routeCampaignFetch(input, { ...init, headers: {} })
          : reply(503, { error: 'Unavailable' }),
      );
      const placed = await withQueuedSave(trades[kind]);
      const entries = before.finances.transactions.length;
      expect(writes).toEqual([
        { trade: false, entries, status: 200 },
        { trade: true, entries: entries + 1, status: host ? 401 : 503 },
        { trade: false, entries, status: 200 },
      ]);
      expect(placed.applied).toBe(false);
      expect(live().finances.balance.amount).toBe(before.finances.balance);
      expect(live().shoppingList?.items ?? []).toEqual(
        before.shoppingList?.items ?? [],
      );
      expect(live().forces.get(live().rootForceId)?.unitIds).toEqual([]);
      expect(roster().units).toEqual([]);
      expect(roster().pilots).toEqual([]);
      const stored = row().body;
      expect(stored.finances).toEqual(before.finances);
      expect(stored.shoppingList?.items ?? []).toEqual(
        before.shoppingList?.items ?? [],
      );
      expect(stored.rosterProjection).toEqual(before.rosterProjection);
      expect(stored.forces).toEqual(before.forces);
      expect((await save()).status).toBe('saved');
      expect(row().body.finances).toEqual(before.finances);
    },
  );
});

it.each([2, 3, 4])(
  'does not replay an order from %i same-turn clicks after a dirty edit',
  async (count) => {
    await savedCampaign();
    void campaignStore().getState().updateCampaign({ name: 'Edited first' });
    const writes = traceSaves(async () => reply(400, { error: 'Bad request' }));
    const results = await Promise.all(Array.from({ length: count }, order));
    expect(results.every(({ applied }) => !applied)).toBe(true);
    expect(writes.filter(({ trade }) => trade)).toEqual([
      { trade: true, entries: 1, status: 400 },
    ]);
    expect(
      writes
        .filter(({ trade }) => !trade)
        .every(({ entries }) => entries === 0),
    ).toBe(true);
    expect(row().body.name).toBe('Edited first');
    expect(row().body.finances.transactions).toHaveLength(0);
    expect(live().finances.balance.amount).toBe(row().body.finances.balance);
    jest.mocked(global.fetch).mockImplementation(routeCampaignFetch);
    expect((await save()).status).toBe('saved');
    expect((await order()).applied).toBe(true);
    expect(row().body.shoppingList?.items).toHaveLength(1);
    expect(row().body.finances.transactions).toHaveLength(1);
  },
);

it.each([false, true])(
  'the earlier save still writes an edit made during confirmation (lost first answer: %s)',
  async (lost) => {
    await savedCampaign();
    skipPauses();
    let attempts = 0;
    const writes = traceSaves(async (input, init) => {
      attempts++;
      if (lost && attempts === 1) throw new TypeError('Disconnected');
      void campaignStore().getState().updateCampaign({ name: 'Later edit' });
      return routeCampaignFetch(input, init);
    });
    expect((await withQueuedSave(order)).applied).toBe(true);
    expect(attempts).toBe(lost ? 2 : 1);
    expect(writes.map(({ trade }) => trade)).toEqual([false, true, false]);
    expect(row().body.name).toBe('Later edit');
    expect(row().body.finances.transactions).toHaveLength(1);
    expect(persistence().dirty).toBe(false);
  },
);

it('a later host edit does not let the earlier save send the order first', async () => {
  await savedCampaign(true);
  const writes = traceSaves(routeCampaignFetch);
  const { updateCampaign } = campaignStore().getState();
  let edit: ReturnType<typeof updateCampaign> | undefined;
  const result = await withQueuedSave(order, () => {
    edit = updateCampaign({ name: 'Later host edit' });
  });
  expect(await edit).toMatchObject({ committed: true });
  expect(writes.find(({ entries }) => entries > 0)?.trade).toBe(true);
  expect(result.applied).toBe(true);
  expect(row().body.name).toBe('Later host edit');
  expect(row().body.finances.transactions).toHaveLength(1);
});

it('starts only one of three same-turn orders when the first succeeds', async () => {
  await savedCampaign();
  void campaignStore().getState().updateCampaign({ name: 'Edited first' });
  const results = await Promise.all([order(), order(), order()]);
  expect(results.filter(({ applied }) => applied)).toHaveLength(1);
  expect(row().body.name).toBe('Edited first');
  expect(row().body.shoppingList?.items).toHaveLength(1);
  expect(row().body.finances.transactions).toHaveLength(1);
});

describe('resending after our own 409', () => {
  beforeEach(async () => {
    await savedCampaign();
    let stored = 0;
    jest.mocked(global.fetch).mockImplementationOnce(async (input, init) => {
      stored = (await routeCampaignFetch(input, init)).status;
      throw new TypeError('Lost clean save reply');
    });
    expect(await save()).toMatchObject({
      status: 'error',
      temporary: 'unanswered',
    });
    expect(stored).toBe(200);
    // The separate roster can change without making the campaign dirty.
    // The next edit records the lost write and lets its 409 trigger a resend.
    roster().addUnit({
      unitId: 'roster-atlas',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      unitName: 'Atlas AS7-D',
      chassisVariant: 'AS7-D',
      readiness: 'Ready',
    });
    expect(persistence().dirty).toBe(false);
  });

  const storedUnits = () =>
    row().body.rosterProjection?.units.map(({ unitId }) => unitId);

  it('still resends the roster with an ordinary edit', async () => {
    const writes = traceSaves(routeCampaignFetch);
    void campaignStore().getState().updateCampaign({ name: 'New name' });
    expect((await save()).status).toBe('saved');
    expect(writes.map(({ status }) => status)).toEqual([409, 200]);
    expect(row().body.name).toBe('New name');
    expect(storedUnits()).toEqual(['roster-atlas']);
  });

  it('saves the roster without collecting a refused order on the resend', async () => {
    const writes = traceSaves(async () => reply(503, { error: 'Unavailable' }));
    expect((await withQueuedSave(order)).applied).toBe(false);
    expect(writes).toEqual([
      { trade: false, entries: 0, status: 409 },
      { trade: true, entries: 1, status: 503 },
      { trade: false, entries: 0, status: 200 },
      { trade: false, entries: 0, status: 200 },
    ]);
    expect(storedUnits()).toEqual(['roster-atlas']);
    expect(row().body.finances.transactions).toHaveLength(0);
    expect(row().body.finances.balance).toBe(live().finances.balance.amount);
    expect((await save()).status).toBe('saved');
  });
});
