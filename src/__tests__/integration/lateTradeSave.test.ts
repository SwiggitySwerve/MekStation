import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';
import { setImmediate as drainRequests } from 'node:timers/promises';

/**
 * The first save of a trade can still be on its way when its connection drops.
 * A refusal of the retry and a read without the trade then prove nothing: the
 * first save lands later. A trade is only called refused once the server has
 * spent the ids of its saves. The stores, the save route and SQLite are real.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  bearerOf,
  mintIdentity,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import {
  WAITED,
  whileHostFinishes,
  whileHostOpens,
} from '@/__tests__/api/campaigns/campaignOpeningFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { DayPhase, getDayPipeline } from '@/lib/campaign/dayPipeline';
import { sellPartsFromCampaign } from '@/lib/campaign/markets/partSale';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import { CAMPAIGN_WRITE_ID_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import campaignHandler from '@/pages/api/campaigns/[id]';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { carriedTrades } from '@/stores/campaign/campaignTradeConfirmation';
import { sellParts } from '@/stores/campaign/partSaleActions';
import { saveTrade } from '@/stores/campaign/saveTrade';
import { deliverDueUnits } from '@/stores/campaign/unitDeliveryActions';
import { buyUnit } from '@/stores/campaign/unitMarketActions';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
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

const matchId = 'late-trade';
const roomCode = 'ABC234';
const persistence = () => useCampaignPersistenceStore.getState();
const roster = () => useCampaignRosterStore.getState();
const live = () => campaignStore().getState().campaign!;

/** The route behind fetch, with every header: a save is known by its id. */
async function route(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const [, id] = /^\/api\/campaigns\/([^/?]+)$/.exec(String(input)) ?? [];
  if (!id) return reply(404, {});
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(id) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  await campaignHandler(req, res);
  const status = res._getStatusCode();
  const body: unknown = res._getJSONData();
  return {
    ok: status < 300,
    status,
    json: async () => body,
    headers: new Headers(res._getHeaders() as Record<string, string>),
  } as Response;
}

useTempCampaignDatabase('late-trade-');

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
  roster().reset();
  persistence().reset();
  _resetCoopRuntimeSessions();
  jest.spyOn(global, 'fetch').mockImplementation(route);
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  _resetCampaignHostRegistry();
  persistence().reset();
  resetCampaignStore();
});

function row(): SerializedCampaign {
  const read = readCampaign(live().id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

async function savedCampaign(host: boolean) {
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
  const locust = UNIT_MARKET_DESIGNS.find((it) => it.id === 'locust-lct-1v')!;
  const campaign: ICampaignWithCommand = {
    ...live(),
    currentDate: new Date('3025-01-02T00:00:00Z'),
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
  expect((await persistence().saveCampaign()).status).toBe('saved');
  if (!host) return;
  const { playerId, wire } = await bearerOf(await mintIdentity('late-host'));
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

const trades = {
  order: () =>
    saveTrade(() =>
      addAcquisitionRequest({
        partName: 'Medium Laser',
        quantity: 1,
        availability: AvailabilityRating.C,
        isConsumable: false,
      }),
    ),
  purchase: () => buyUnit('umo-1'),
};

/** Refuse just this storage key, leaving all other reads and writes real. */
function rejectStorageWrites(target: string, once = false) {
  const write = Storage.prototype.setItem;
  let failed = false;
  const spy = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (key === target && (!once || !failed)) {
        failed = true;
        throw new DOMException('full', 'QuotaExceededError');
      }
      write.call(this, key, value);
    });
  return {
    mockRestore(expectedFailure = true) {
      spy.mockRestore();
      expect(failed).toBe(expectedFailure);
    },
  };
}

const onPage = (window?: ReturnType<typeof openWindow>) => {
  const campaign = window ? window.campaign.getState().campaign! : live();
  const list = window ? window.roster.getState() : roster();
  return {
    balance: campaign.finances.balance.amount,
    ledger: campaign.finances.transactions.map(({ id }) => id),
    orders: (campaign.shoppingList?.items ?? []).map(({ id }) => id),
    units: list.units.map(({ unitId }) => unitId),
  };
};

const onServer = () => {
  const { finances, shoppingList, rosterProjection } = row().body;
  return {
    balance: finances.balance,
    ledger: finances.transactions.map(({ id }) => id),
    orders: (shoppingList?.items ?? []).map(({ id }) => id),
    units: (rosterProjection?.units ?? []).map(({ unitId }) => unitId),
  };
};

const badRequest = () => reply(400, { error: 'Bad request.' });
const typedRefusal = () =>
  reply(403, { kind: 'refused', code: 'MONEY_MISMATCH', error: 'Refused.' });

interface ILink {
  /** The answer to a save after the first; the route's own without one. */
  readonly answer?: () => Response | undefined;
  readonly duringFirst?: () => void;
  /** Takes the place of the request that settles the trade. */
  readonly settle?: (
    ask: () => Promise<Response>,
    init: RequestInit,
  ) => Promise<Response>;
}

/**
 * Drops the connection of the first save and holds the request itself.
 * `arrive` hands every save of the trade to the server as it was sent.
 */
function dropFirstSave({ answer, duringFirst, settle }: ILink) {
  skipPauses();
  const saves: (() => Promise<Response>)[] = [];
  const ids = new Set<string | null>();
  jest.mocked(global.fetch).mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH' && settle)
      return settle(() => route(input, init), init);
    if (init?.method !== 'PUT') return route(input, init);
    const { signal: _, ...sent } = init;
    ids.add(new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER));
    if (saves.push(() => route(input, sent)) === 1) {
      duringFirst?.();
      throw new TypeError('Failed to fetch');
    }
    return answer?.() ?? route(input, init);
  });
  return {
    ids,
    arrive: async () => {
      const statuses = [];
      for (const save of saves.splice(0)) statuses.push((await save()).status);
      return statuses;
    },
  };
}

/** The page and the server agree, and the campaign still takes an edit. */
async function expectSettled(expected: ReturnType<typeof onServer>) {
  expect({ page: onPage(), server: onServer() }).toEqual({
    page: expected,
    server: expected,
  });
  jest.mocked(global.fetch).mockImplementation(route);
  void campaignStore().getState().updateCampaign({ name: 'Later Work' });
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(row().body.name).toBe('Later Work');
  expect({ page: onPage(), server: onServer() }).toEqual({
    page: expected,
    server: expected,
  });
}

const damageRoster = () =>
  roster().replaceUnitsForCampaign(
    live().id,
    roster().units.map((unit) => ({ ...unit, readiness: 'Damaged' as const })),
  );

describe.each(['solo', 'live host'])('%s', (mode) => {
  const host = mode === 'live host';

  describe.each(['order', 'purchase'] as const)('%s', (kind) => {
    it.each([
      ['an unexplained 400', badRequest],
      ['a typed refusal', typedRefusal],
    ])(
      'cannot be charged by its first save after %s',
      async (_name, answer) => {
        await savedCampaign(host);
        const before = onServer();
        const { version } = row();
        const { arrive } = dropFirstSave({ answer });
        const placed = await trades[kind]();
        expect(placed.applied).toBe(false);
        expect(placed).not.toMatchObject({
          reason: expect.stringMatching(/already have stored/i),
        });
        expect(await arrive()).toEqual([422, 422]);
        // Ruling it out moves nobody else's campaign.
        expect(row().version).toBe(version);
        await expectSettled(before);
      },
      15_000,
    );
  });

  it('is applied once when its first save lands before the server settles it', async () => {
    await savedCampaign(host);
    const before = onServer();
    let arrived: number[] = [];
    let refused = false;
    const link = dropFirstSave({
      answer: () => {
        if (refused) return undefined;
        refused = true;
        return badRequest();
      },
      settle: async (ask) => {
        arrived = await link.arrive();
        return ask();
      },
    });
    expect((await trades.order()).applied).toBe(true);
    // The retry was the same save under the same id.
    expect(arrived).toEqual([200, 200]);
    const stored = onServer();
    expect(stored.orders).toHaveLength(1);
    expect(stored.ledger).toHaveLength(before.ledger.length + 1);
    await expectSettled(stored);
  }, 15_000);

  it('stays on the page, not refused, while the server does not settle it', async () => {
    await savedCampaign(host);
    const { timeout } = AbortSignal;
    jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
    const { arrive } = dropFirstSave({
      answer: badRequest,
      settle: (_ask, { signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason));
        }),
    });
    const placed = await trades.order();
    expect(placed.applied).toBe(false);
    expect(placed.reason).toMatch(/may already have stored/i);
    expect(onPage().orders).toHaveLength(1);
    expect(await arrive()).toEqual([200, 200]);
    const stored = onServer();
    expect(stored.orders).toEqual(onPage().orders);
    // Save Now finds the trade stored. It neither pays again nor conflicts.
    jest.mocked(global.fetch).mockImplementation(route);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    await expectSettled(stored);
  }, 15_000);
});

describe.each(['solo', 'live host'])('a temporary error first, %s', (mode) => {
  const host = mode === 'live host';

  /** Answers the first save with `status`; the route gets it `stored` or late. */
  function failFirstSave(status: number, stored: boolean) {
    const sent: string[] = [];
    let late!: () => Promise<Response>;
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET') sent.push(method);
      if (method !== 'PUT' || sent.length > 1) return route(input, init);
      const { signal: _, ...rest } = init!;
      late = () => route(input, rest);
      if (stored) expect((await late()).status).toBe(200);
      return reply(status, {});
    });
    return { sent, arrive: async () => (await late()).status };
  }

  it.each([408, 429, 500, 502, 503, 504])(
    'takes the trade back after %i only once its save can no longer land',
    async (status) => {
      await savedCampaign(host);
      const before = onServer();
      const { version } = row();
      const { sent, arrive } = failFirstSave(status, false);
      expect(await trades.order()).toEqual({
        applied: false,
        reason: `MekStation answered with error ${status}`,
      });
      // One question settles it. The save itself is not sent again.
      expect(sent).toEqual(['PUT', 'PATCH']);
      expect(await arrive()).toBe(422);
      expect(row().version).toBe(version);
      await expectSettled(before);
    },
  );

  it.each(['order', 'purchase'] as const)(
    'applies a stored %s once after a 503',
    async (kind) => {
      await savedCampaign(host);
      const { version } = row();
      const { sent } = failFirstSave(503, true);
      expect((await trades[kind]()).applied).toBe(true);
      expect(sent).toEqual(['PUT', 'PATCH', 'PUT']);
      expect(row().version).toBe(version + 1);
      const stored = onServer();
      expect(stored.ledger).toHaveLength(1);
      expect([...stored.orders, ...stored.units]).toHaveLength(1);
      await expectSettled(stored);
    },
  );

  it('keeps the trade while a server that stays busy cannot settle it', async () => {
    await savedCampaign(host);
    const link = failFirstSave(503, false);
    const first = jest.mocked(global.fetch).getMockImplementation()!;
    jest
      .mocked(global.fetch)
      .mockImplementation(async (input, init) =>
        init?.method === 'PATCH' ? reply(503, {}) : first(input, init),
      );
    const placed = await trades.order();
    expect(placed.applied).toBe(false);
    expect(placed.reason).toMatch(/may already have stored/i);
    expect(onPage().orders).toHaveLength(1);
    expect(link.sent).toEqual(['PUT']);
    expect(await link.arrive()).toBe(200);
    const stored = onServer();
    expect(stored.orders).toEqual(onPage().orders);
    jest.mocked(global.fetch).mockImplementation(route);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    await expectSettled(stored);
  });

  it('refuses at once, without a question, after a 400', async () => {
    await savedCampaign(host);
    const before = onServer();
    const { sent } = failFirstSave(400, false);
    expect((await trades.order()).applied).toBe(false);
    expect(sent).toEqual(['PUT']);
    await expectSettled(before);
  });
});

it('takes a trade back at once when the read before its save was refused', async () => {
  await savedCampaign(false);
  const before = onServer();
  // A page that holds only the stored copy reads the record before it saves.
  persistence().reset();
  campaignStore().setState({ rehydratedCampaignId: live().id });
  const sent: string[] = [];
  jest.mocked(global.fetch).mockImplementation(async (_input, init) => {
    sent.push(init?.method ?? 'GET');
    return reply(503, {});
  });
  expect(await trades.order()).toEqual({
    applied: false,
    reason: 'MekStation answered with error 503',
  });
  expect(sent).toEqual(['GET']);
  expect(onPage()).toEqual(before);
  expect(onServer()).toEqual(before);
});

it('applies a trade the live host stored before one of its listeners failed', async () => {
  await savedCampaign(true);
  const { version } = row();
  const stop = getCampaignHostRegistry()
    .get(matchId)!
    .host.subscribe(() => {
      throw new Error('listener');
    });
  const answers: string[] = [];
  jest.mocked(global.fetch).mockImplementation(async (input, init) => {
    const answer = await route(input, init);
    if (init?.method) answers.push(`${init.method} ${answer.status}`);
    return answer;
  });
  const placed = await trades.order();
  stop();
  expect(answers).toEqual(['PUT 500', 'PATCH 200', 'PUT 200']);
  expect(placed.applied).toBe(true);
  expect(row().version).toBe(version + 1);
  expect(onServer().ledger).toHaveLength(1);
  await expectSettled(onServer());
});

it('keeps a stored trade when its 503 is followed by a failed host edit', async () => {
  await savedCampaign(true);
  let edit: unknown;
  let puts = 0;
  jest.mocked(global.fetch).mockImplementation(async (input, init) => {
    if (init?.method !== 'PUT' || ++puts > 2) return route(input, init);
    if (puts === 1) {
      expect((await route(input, init)).status).toBe(200);
      edit = campaignStore().getState().updateCampaign({ name: 'Edit' });
    }
    return reply(503, {});
  });
  expect((await trades.order()).applied).toBe(true);
  expect(await edit).toMatchObject({ committed: false });
  const stored = onServer();
  expect(stored.ledger).toHaveLength(1);
  await expectSettled(stored);
});

it.each([
  'another source',
  'another root',
  'a copy',
  'a stalled read',
] as const)(
  'keeps the paid trade if the failed host edit reads %s',
  async (fault) => {
    await savedCampaign(true);
    const before = row();
    let puts = 0;
    let reads = 0;
    let edit: unknown;
    const release = Promise.withResolvers<Response>();
    const stopped = Promise.withResolvers<void>();
    const timeout = new AbortController();
    jest.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      if (init?.method === 'PUT') {
        if (++puts === 1) {
          expect((await route(input, init)).status).toBe(200);
          edit = campaignStore().getState().updateCampaign({ name: 'Edit' });
        }
        return reply(503, {});
      }
      if (init?.method === 'PATCH') return reply(503, {});
      // Only interrupt the rollback read. The subscription and receipt
      // checks have separate lifetimes.
      if (
        String(input) !== `/api/campaigns/${before.campaignId}` ||
        new Headers(init?.headers).has(CAMPAIGN_WRITE_ID_HEADER)
      )
        return route(input, init);
      reads += 1;
      if (fault === 'a stalled read') {
        stopped.resolve();
        return release.promise;
      }
      return reply(200, {
        ...before,
        version: row().version,
        ...(fault === 'another source' && { instanceId: 'other' }),
        ...(fault === 'another root' && {
          body: { ...before.body, rootForceId: 'other' },
        }),
        ...(fault === 'a copy' && {
          authority: { ...before.authority, role: 'replica' },
        }),
      });
    });
    const order = trades.order();
    if (fault === 'a stalled read') {
      await stopped.promise;
      timeout.abort();
      try {
        expect(
          await Promise.race([
            order.then(() => 'done'),
            drainRequests().then(() => 'waiting'),
          ]),
        ).toBe('done');
      } finally {
        release.resolve(reply(503, {}));
      }
    }
    const result = await order;
    expect(await edit).toMatchObject({ committed: false });
    expect(reads).toBe(1);
    expect(result.applied).toBe(false);
    expect(onServer().orders).toHaveLength(1);
    expect(onPage()).toEqual(onServer());
    expect(persistence().metadata.instanceId).toBe(before.instanceId);
  },
);

it('keeps a trade pending when the answer names another save', async () => {
  await savedCampaign(false);
  const link = dropFirstSave({
    answer: badRequest,
    settle: async () =>
      reply(200, {
        outcome: 'spent',
        spend: ['37bd9f0b-c56b-42ec-8898-d8dda445927c'],
      }),
  });
  const placed = await trades.order();
  expect(placed.reason).toMatch(/may already have stored/i);
  expect(onPage().orders).toHaveLength(1);
  expect(await link.arrive()).toEqual([200, 200]);
  await expectSettled(onServer());
});

it('does not confirm an old trade through a newly opened campaign', async () => {
  await savedCampaign(false);
  const link = dropFirstSave({
    answer: badRequest,
    settle: async (ask) => {
      expect(await link.arrive()).toEqual([200, 200]);
      const response = await ask();
      expect(await response.json()).toMatchObject({ outcome: 'stored' });
      resetCampaignStore();
      persistence().reset();
      campaignStore().getState().createCampaign('Other', 'mercenary');
      jest.spyOn(persistence(), 'saveCampaign');
      return response;
    },
  });
  const placed = await trades.order();
  expect(placed.reason).toMatch(/campaign you left/i);
  expect(live().name).toBe('Other');
  expect(persistence().saveCampaign).not.toHaveBeenCalled();
});

it('keeps an edit made while the server settles the trade', async () => {
  await savedCampaign(false);
  const { arrive } = dropFirstSave({
    answer: badRequest,
    settle: async (ask) => {
      const response = await ask();
      void campaignStore().getState().updateCampaign({ name: 'Meanwhile' });
      return response;
    },
  });
  const placed = await trades.order();
  expect(placed.applied).toBe(false);
  expect(placed.reason).toMatch(/was kept/);
  expect(live().name).toBe('Meanwhile');
  expect(await arrive()).toEqual([422, 422]);
  // The change that was kept is saved once, on the version the server is at.
  jest.mocked(global.fetch).mockImplementation(route);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(row().body.name).toBe('Meanwhile');
  expect(onServer().ledger).toHaveLength(1);
  await expectSettled(onServer());
}, 15_000);

it('keeps a roster edit, and spends both ids of a trade that was sent as two saves', async () => {
  await savedCampaign(false);
  expect((await trades.purchase()).applied).toBe(true);
  const before = onServer();
  const { ids, arrive } = dropFirstSave({
    answer: badRequest,
    duringFirst: damageRoster,
  });
  expect((await trades.order()).applied).toBe(false);
  expect(ids.size).toBe(2);
  expect(await arrive()).toEqual([422, 422]);
  await expectSettled(before);
  expect(roster().units[0]?.readiness).toBe('Damaged');
  expect(row().body.rosterProjection?.units[0]?.readiness).toBe('Damaged');
}, 15_000);

describe('the request that settles a save', () => {
  const ask = (spend: unknown, wire?: string, overrides = {}) =>
    route(`/api/campaigns/${live().id}`, {
      method: 'PATCH',
      headers: wire ? { Authorization: `Bearer ${wire}` } : {},
      body: JSON.stringify({
        spend,
        instanceId: row().instanceId,
        rootForceId: live().rootForceId,
        ...overrides,
      }),
    });
  const ID = '6f0c1c57-3f0e-4f0e-9d53-0d3a6b1f9a01';
  const OTHER = '094da055-d3e8-478e-8ee9-a51bb54bb7ff';

  it.each([[undefined], [[]], ['text'], [['not-an-id']]])(
    'refuses %j',
    async (spend) => {
      await savedCampaign(false);
      expect((await ask(spend)).status).toBe(400);
    },
  );

  it.each(['instanceId', 'rootForceId'])(
    'rejects a different %s before spending any ids',
    async (field) => {
      await savedCampaign(false);
      expect((await ask([ID], undefined, { [field]: OTHER })).status).toBe(409);
      expect(findReceipt(ID)).toBeUndefined();
    },
  );

  function findReceipt(id: string) {
    return getSQLiteService()
      .getDatabase()
      .prepare('SELECT digest FROM campaign_write_receipts WHERE write_id = ?')
      .get(id);
  }

  it.each(['instance_id', 'root_force_id', 'version'])(
    'cannot use a receipt with a different %s or spend its neighbours',
    async (field) => {
      await savedCampaign(false);
      expect((await ask([ID])).status).toBe(200);
      getSQLiteService()
        .getDatabase()
        .prepare(
          `UPDATE campaign_write_receipts SET ${field} = ? WHERE write_id = ?`,
        )
        .run(field === 'version' ? row().version + 1 : OTHER, ID);
      expect((await ask([OTHER, ID])).status).toBe(409);
      expect(findReceipt(OTHER)).toBeUndefined();
    },
  );

  it('repeats a mixed request without advancing the campaign or announcing a save', async () => {
    await savedCampaign(false);
    const before = row();
    const spend = [ID, OTHER, ID];
    for (let n = 0; n < 2; n++) {
      const response = await ask(spend);
      expect(await response.json()).toEqual({ outcome: 'spent', spend });
      expect(response.headers.has('x-mekstation-campaign-changes')).toBe(false);
      expect(row()).toEqual(before);
    }
    expect(findReceipt(ID)).toEqual({ digest: '' });
    expect(findReceipt(OTHER)).toEqual({ digest: '' });
  });

  it('rechecks the writer when a host was opening before the request', async () => {
    await savedCampaign(false);
    const { answer } = await whileHostOpens(live().id, () => ask([ID]));
    expect(answer.status).toBe(403);
    expect(findReceipt(ID)).toBeUndefined();
  });

  it('waits for the last day of a host that was let go of', async () => {
    await savedCampaign(false);
    const { version } = row();
    const { answer, ...order } = await whileHostFinishes(live().id, () =>
      ask([ID]),
    );
    expect(order).toEqual(WAITED);
    expect(await answer.json()).toEqual({ outcome: 'spent', spend: [ID] });
    expect(row().version).toBe(version + 1);
  });

  it('is only taken from the host of a live campaign', async () => {
    await savedCampaign(true);
    const { wire } = await bearerOf(await mintIdentity('late-stranger'));
    expect((await ask([ID])).status).toBe(401);
    expect((await ask([ID], wire)).status).toBe(403);
  });

  it('says nothing about a save of another campaign', async () => {
    await savedCampaign(false);
    expect(await (await ask([ID])).json()).toEqual({
      outcome: 'spent',
      spend: [ID],
    });
    expect(await (await ask([ID])).json()).toEqual({
      outcome: 'spent',
      spend: [ID],
    });
    await savedCampaign(false);
    expect((await ask([ID])).status).toBe(409);
  });

  it('is not answered by a computer that only holds a copy', async () => {
    await savedCampaign(false);
    getSQLiteService()
      .getDatabase()
      .prepare('UPDATE campaign_host_instance SET instance_id = ?')
      .run('0'.repeat(32));
    expect((await ask([ID])).status).toBe(409);
  });
});

/** Another save sends the campaign with the unproven trade still in it. */
describe('a save that carries the trade under an id of its own', () => {
  const lost = (): never => {
    throw new TypeError('Failed to fetch');
  };

  const rename = () =>
    Promise.resolve(
      campaignStore().getState().updateCampaign({ name: 'Carrier' }),
    );

  /**
   * Gives each save in turn to `answers`, later ones to the route. No read is
   * answered before the last of them. `arrive` hands all saves to the server.
   */
  function link(
    answers: readonly ((
      send: () => Promise<Response>,
    ) => Response | Promise<Response>)[],
    settle = (ask: () => Promise<Response>) => ask(),
  ) {
    skipPauses();
    const saves: { id: string | null; send: () => Promise<Response> }[] = [];
    const spent: string[][] = [];
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      const { signal: _, ...sent } = init ?? {};
      const send = () => route(input, sent);
      if (init?.method === 'PATCH') {
        spent.push(JSON.parse(String(init.body)).spend);
        return settle(send);
      }
      if (init?.method !== 'PUT')
        return saves.length > 0 && saves.length < answers.length
          ? lost()
          : send();
      const id = new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER);
      const answer = answers[saves.push({ id, send }) - 1];
      return answer ? answer(send) : send();
    });
    return {
      saves,
      spent,
      arrive: async () => {
        const statuses = [];
        for (const { send } of [...saves]) statuses.push((await send()).status);
        return statuses;
      },
    };
  }

  it.each([
    ['a rename by the host', true, rename],
    [
      'the save of a day',
      false,
      () => persistence().saveCampaign({ quiet: true, pilotRecords: [] }),
    ],
  ])(
    'cannot charge a refused trade: %s that was lost',
    async (_name, host, carry) => {
      await savedCampaign(host);
      const before = onServer();
      const { saves, spent, arrive } = link([
        () => {
          void carry();
          return lost();
        },
        lost,
        badRequest,
      ]);
      const placed = await trades.order();
      expect(placed).toEqual({
        applied: false,
        reason: 'MekStation answered with error 400',
      });
      expect(await arrive()).toEqual([422, 422, 422]);
      expect(spent).toEqual([[...new Set(saves.map(({ id }) => id))]]);
      await expectSettled(before);
    },
    15_000,
  );

  it.each([
    ['lands', true],
    ['is lost', false],
  ])(
    'is answered before the trade is settled: a rename on its way that %s',
    async (_name, lands) => {
      await savedCampaign(true);
      const before = onServer();
      let renamed: ReturnType<typeof rename> | undefined;
      const { spent, arrive } = link([
        lost,
        () => {
          renamed = rename();
          return badRequest();
        },
        async (send) => {
          await drainRequests();
          return lands ? send() : lost();
        },
      ]);
      expect((await trades.order()).applied).toBe(lands);
      expect(await renamed).toMatchObject({ committed: lands });
      expect(live().name).toBe(lands ? 'Carrier' : 'Trades');
      expect(spent).toHaveLength(1);
      expect(spent[0]).toHaveLength(2);
      if (!lands) expect(await arrive()).toEqual([422, 422, 422]);
      const stored = onServer();
      expect(stored.orders).toHaveLength(lands ? 1 : 0);
      expect(stored.ledger).toHaveLength(
        before.ledger.length + (lands ? 1 : 0),
      );
      await expectSettled(stored);
    },
    15_000,
  );

  it('waits while the server settles the trade, and is then saved', async () => {
    await savedCampaign(true);
    let renamed: ReturnType<typeof rename> | undefined;
    let sent = 0;
    const { saves } = link([lost, badRequest], async (ask) => {
      const response = await ask();
      renamed = rename();
      await drainRequests();
      sent = saves.length;
      return response;
    });
    const placed = await trades.order();
    expect(sent).toBe(2);
    expect(placed.applied).toBe(false);
    expect(placed.reason).toMatch(/was kept/);
    expect(await renamed).toMatchObject({ committed: true });
    expect(row().body.name).toBe('Carrier');
    expect(onServer().orders).toHaveLength(1);
    await expectSettled(onServer());
  }, 15_000);

  it('is no save of a campaign opened meanwhile', async () => {
    await savedCampaign(true);
    const { id } = live();
    let other: ReturnType<ReturnType<typeof persistence>['saveCampaign']>;
    const { saves, spent } = link([
      lost,
      () => {
        void rename();
        return badRequest();
      },
      async () => {
        await drainRequests();
        resetCampaignStore();
        persistence().reset();
        campaignStore().getState().createCampaign('Other', 'mercenary');
        other = persistence().saveCampaign();
        await drainRequests();
        return lost();
      },
    ]);
    expect((await trades.order()).reason).toMatch(/campaign you left/i);
    expect((await other!).status).toBe('saved');
    expect(saves).toHaveLength(4);
    expect(spent).toEqual([[saves[0]!.id, saves[2]!.id]]);
    expect(row().body.name).toBe('Other');
    expect(readCampaign(id)).toMatchObject({
      record: { body: { name: 'Trades', finances: { transactions: [] } } },
    });
  }, 15_000);
});

/**
 * A failed host edit puts the server's record back. The save of the trade the
 * edit was made on can still be on its way, so its ids are settled first, also
 * once the check of the trade itself has ended without an answer.
 */
describe('a failed host edit after a trade the server has not decided', () => {
  const lost = (): never => {
    throw new TypeError('Failed to fetch');
  };
  const rename = (name: string) =>
    Promise.resolve(campaignStore().getState().updateCampaign({ name }));

  beforeEach(() => skipPauses());

  interface ILine {
    put: (send: () => Promise<Response>) => Response | Promise<Response>;
    patch: (send: () => Promise<Response>) => Response | Promise<Response>;
  }

  /** Reads work. `line` answers the rest and can change between two steps. */
  function connect(line: Partial<ILine>) {
    const saves: { id: string | null; send: () => Promise<Response> }[] = [];
    const spent: string[][] = [];
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      const { signal: _, ...sent } = init ?? {};
      const send = () => route(input, sent);
      if (init?.method === 'PATCH') {
        spent.push(JSON.parse(String(init.body)).spend);
        return line.patch ? line.patch(send) : send();
      }
      if (init?.method !== 'PUT') return send();
      const id = new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER);
      saves.push({ id, send });
      return line.put ? line.put(send) : send();
    });
    return {
      line,
      saves,
      spent,
      arrive: async () => {
        const statuses = [];
        for (const { send } of [...saves]) statuses.push((await send()).status);
        return statuses;
      },
    };
  }

  const busy = () => reply(503, {});

  /** Another writer renames the campaign on the server. */
  function storeNewerRow() {
    const other = row();
    getSQLiteService()
      .getDatabase()
      .transaction(() => {
        expect(
          saveCampaign(
            {
              ...other,
              version: other.version + 1,
              body: { ...other.body, name: 'Elsewhere' },
            },
            other.version,
          ).kind,
        ).toBe('ok');
      })();
  }

  /** Leaves an order on the page whose save and settlement both got a 503. */
  async function undecidedOrder(stored: boolean, prepare = savedCampaign) {
    await prepare(true);
    const link = connect({
      put: async (send) => {
        if (stored) expect((await send()).status).toBe(200);
        return busy();
      },
      patch: busy,
    });
    const placed = await trades.order();
    expect(placed.applied).toBe(false);
    expect(placed.reason).toMatch(/may already have stored/i);
    expect(onPage().orders).toHaveLength(1);
    link.line.put = busy;
    return { ...link, page: onPage() };
  }

  it.each([
    ['no answer', lost],
    ['a 503', busy],
    ['a 408', () => reply(408, {})],
  ])(
    'takes the trade back after %s only once neither save can land',
    async (_name, fail) => {
      await savedCampaign(true);
      const before = onServer();
      let edit: ReturnType<typeof rename> | undefined;
      const { line, saves, spent, arrive } = connect({
        put: () => {
          edit ??= rename('Edit');
          return fail();
        },
      });
      const placed = await trades.order();
      expect(await edit).toMatchObject({ committed: false });
      expect(placed.applied).toBe(false);
      expect(placed.reason).not.toMatch(/already have stored|different copy/i);
      expect(saves).toHaveLength(2);
      expect(spent).toEqual([saves.map(({ id }) => id)]);
      expect(await arrive()).toEqual([422, 422]);
      expect({ page: onPage(), server: onServer() }).toEqual({
        page: before,
        server: before,
      });
      // Trying again, as told, orders once each time.
      line.put = (send) => send();
      for (const count of [1, 2]) {
        expect((await trades.order()).applied).toBe(true);
        expect(onServer().orders).toHaveLength(count);
      }
      await expectSettled(onServer());
    },
  );

  it('applies the trade when its save lands after the page read the row', async () => {
    await savedCampaign(true);
    let edit: ReturnType<typeof rename> | undefined;
    const { saves } = connect({
      put: () => {
        edit ??= rename('Edit');
        return lost();
      },
      patch: async (send) => {
        expect((await saves[0]!.send()).status).toBe(200);
        return send();
      },
    });
    expect((await trades.order()).applied).toBe(true);
    expect(await edit).toMatchObject({ committed: false });
    expect(onServer().ledger).toHaveLength(1);
    expect(live().name).toBe('Trades');
    await expectSettled(onServer());
  });

  it('leaves the trade to its own retry when the first question gets no answer', async () => {
    await savedCampaign(true);
    let edit: ReturnType<typeof rename> | undefined;
    const link = connect({
      put: (send) => {
        edit ??= rename('Edit');
        return link.saves.length > 2 ? send() : lost();
      },
      patch: lost,
    });
    expect((await trades.order()).applied).toBe(true);
    expect(await edit).toMatchObject({ committed: false });
    expect(onServer().ledger).toHaveLength(1);
    // Only the save that was stored is known again.
    expect(await link.arrive()).toEqual([409, 409, 200]);
    expect(onServer().ledger).toHaveLength(1);
    await expectSettled(onServer());
  });

  it('stays undecided while the server answers neither question', async () => {
    await savedCampaign(true);
    let edit: ReturnType<typeof rename> | undefined;
    const { saves, spent, arrive } = connect({
      put: () => {
        edit ??= rename('Edit');
        return busy();
      },
      patch: busy,
    });
    expect((await trades.order()).reason).toMatch(/may already have stored/i);
    expect(await edit).toMatchObject({ committed: false });
    const ids = saves.map(({ id }) => id);
    expect(spent).toEqual([ids, ids]);
    expect(onPage().orders).toHaveLength(1);
    expect(await arrive()).toEqual([200, 409]);
    expect(onServer()).toEqual(onPage());
  });

  it('keeps an undecided trade through failed edits, and stores it once', async () => {
    const { line, saves, spent, arrive, page } = await undecidedOrder(false);
    for (const name of ['One', 'Two']) {
      expect(await rename(name)).toMatchObject({ committed: false });
      expect(onPage()).toEqual(page);
      expect(live().name).toBe('Trades');
      expect(persistence()).toMatchObject({ dirty: true, saveState: 'error' });
      // Every save so far can still bring the trade.
      expect(spent.at(-1)).toEqual(saves.map(({ id }) => id));
    }
    // Another order needs a saved campaign first, so it is not made.
    expect((await trades.order()).applied).toBe(false);
    expect(onPage()).toEqual(page);
    line.put = (send) => send();
    expect((await persistence().saveCampaign()).status).toBe('saved');
    // Only the save that was stored is known again.
    expect(await arrive()).toEqual([...saves.slice(1).map(() => 409), 200]);
    // It is stored: the next edit that fails is just taken back.
    const asked = spent.length;
    line.put = busy;
    expect(await rename('Three')).toMatchObject({ committed: false });
    expect(persistence().dirty).toBe(false);
    expect(spent).toHaveLength(asked);
    await expectSettled(page);
  });

  it.each([
    ['was stored', true],
    ['lands before the next edit fails', false],
  ])(
    'puts back the row with an undecided trade that %s',
    async (_n, stored) => {
      const { saves, page } = await undecidedOrder(stored);
      if (!stored) expect((await saves[0]!.send()).status).toBe(200);
      expect(await rename('Edit')).toMatchObject({ committed: false });
      expect(persistence().dirty).toBe(false);
      await expectSettled(page);
    },
  );

  it.each(['saved', 'closed'])(
    'releases the previous order and its roster when the campaign is %s',
    async (finish) => {
      const { line } = await undecidedOrder(false);
      const base = persistence().baseVersion;
      expect(carriedTrades(base)).toHaveLength(1);
      if (finish === 'saved') {
        line.put = (send) => send();
        expect((await persistence().saveCampaign()).status).toBe('saved');
        expect(persistence().baseVersion).toBeGreaterThan(base);
        expect(onServer().orders).toHaveLength(1);
      } else persistence().reset();
      expect(carriedTrades(base)).toHaveLength(0);
    },
  );

  it('takes an undecided trade back once the server has ruled it out', async () => {
    const { line, arrive } = await undecidedOrder(false);
    line.patch = (send) => send();
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(onPage()).toEqual(onServer());
    expect(new Set(await arrive())).toEqual(new Set([422]));
    expect(persistence().dirty).toBe(false);
    expect(onServer().ledger).toEqual([]);
    await expectSettled(onServer());
  });

  it('stores an undecided trade whose settlement was spent without an answer', async () => {
    const { line, arrive, page } = await undecidedOrder(false);
    line.patch = async (send) => {
      expect(await (await send()).json()).toMatchObject({ outcome: 'spent' });
      return lost();
    };
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(onPage()).toEqual(page);
    expect(await arrive()).toEqual([422, 422]);
    line.put = (send) => send();
    expect((await persistence().saveCampaign()).status).toBe('saved');
    await expectSettled(page);
  });

  it('settles two undecided trades together', async () => {
    const { line, saves, spent, arrive } = await undecidedOrder(false);
    const { campaign, commitRosterChange } = campaignStore().getState();
    const second = await commitRosterChange(campaign!, (it) => it, {
      forces: campaign!.forces,
      name: 'Second',
    });
    expect(second.committed).toBe(false);
    expect(onPage().orders).toHaveLength(1);
    expect(live().name).toBe('Second');
    line.patch = (send) => send();
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(new Set(spent.at(-1))).toEqual(new Set(saves.map(({ id }) => id)));
    expect(live().name).toBe('Trades');
    expect(new Set(await arrive())).toEqual(new Set([422]));
    expect(onServer().ledger).toEqual([]);
    await expectSettled(onServer());
  });

  async function reopenWithOrder(prepare = savedCampaign) {
    const link = await undecidedOrder(false, prepare);
    const id = live().id;
    // A later edit leaves the order and its payment in the browser copy.
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(onPage()).toEqual(link.page);
    uninstallCampaignPersistenceWiring();
    const next = openWindow();
    await next.open(id);
    expect(onPage(next)).toEqual(link.page);
    expect(next.persistence.getState().dirty).toBe(true);
    return { ...link, id, next };
  }

  it.each(['sent later', 'never sent'])(
    'keeps a reopened order while its original save is %s and Save Now loses its reply',
    async (arrival) => {
      const { line, saves, page, next, spent } = await reopenWithOrder();
      try {
        const questions = spent.length;
        line.put = lost;
        expect((await next.save()).status).toBe('error');
        const waiting = onPage(next);
        const dirty = next.persistence.getState().dirty;
        if (arrival === 'sent later')
          expect((await saves[0]!.send()).status).toBe(200);
        expect(spent).toHaveLength(questions);
        expect(waiting).toEqual(page);
        expect(dirty).toBe(true);
        line.put = (send) => send();
        const result = await next.save();
        if (result.status === 'conflict')
          await next.persistence.getState().resolveConflictTakeServer();
        expect(onServer()).toEqual(page);
        expect(onPage(next)).toEqual(waiting);
        expect(next.persistence.getState().dirty).toBe(false);
      } finally {
        next.close();
      }
    },
  );

  it('settles a reopened order from the newer row after a lost answer', async () => {
    const { line, saves, page, next } = await reopenWithOrder();
    try {
      line.put = async () => {
        expect((await saves[0]!.send()).status).toBe(200);
        return busy();
      };
      expect((await next.save()).status).toBe('error');
      expect(onPage(next)).toEqual(page);
      expect(onServer()).toEqual(page);
      expect(next.persistence.getState()).toMatchObject({
        dirty: false,
        baseVersion: row().version,
      });
      // A failed ordinary edit after settlement still rolls back.
      line.put = busy;
      await next.campaign.getState().updateCampaign({ name: 'Later' });
      expect(next.campaign.getState().campaign?.name).toBe(row().body.name);
      expect(next.persistence.getState().dirty).toBe(false);
    } finally {
      next.close();
    }
  });

  it.each(['instance', 'root force'])(
    'does not settle a reopened order from another %s at a higher version',
    async (other) => {
      const { line, next, page } = await reopenWithOrder();
      try {
        line.put = busy;
        const current = row();
        const fetch = jest.mocked(global.fetch);
        const answer = fetch.getMockImplementation()!;
        let reads = 0;
        fetch.mockImplementation(async (url, init) => {
          if (init?.method === 'PUT') return answer(url, init);
          reads++;
          return reply(200, {
            ...current,
            version: current.version + 1,
            ...(other === 'instance'
              ? { instanceId: 'other' }
              : { body: { ...current.body, rootForceId: 'other' } }),
          });
        });
        expect((await next.save()).status).toBe('error');
        expect(reads).toBeGreaterThan(0);
        expect(onPage(next)).toEqual(page);
        expect(next.persistence.getState()).toMatchObject({
          dirty: true,
          baseVersion: current.version,
        });
      } finally {
        next.close();
      }
    },
  );

  it('keeps a reopened order through two page closes without a server answer', async () => {
    const { line, id, page, next } = await reopenWithOrder();
    line.put = busy;
    try {
      const fetch = jest.mocked(global.fetch);
      const answer = fetch.getMockImplementation()!;
      fetch.mockImplementation(async (url, init) =>
        init?.method === 'PUT' ? answer(url, init) : lost(),
      );
      expect((await next.save()).status).toBe('error');
      fetch.mockImplementation(answer);
    } finally {
      next.close();
    }
    const again = openWindow();
    try {
      await again.open(id);
      expect((await again.save()).status).toBe('error');
      expect(onPage(again)).toEqual(page);
      expect(again.persistence.getState().dirty).toBe(true);
      line.put = (send) => send();
      expect((await again.save()).status).toBe('saved');
      expect(onServer()).toEqual(page);
    } finally {
      again.close();
    }
  });

  /** A bought unit is due, so opening the campaign tries to enrol it. */
  async function campaignWithDueUnit(host: boolean, count = 1) {
    await savedCampaign(host);
    const locust = UNIT_MARKET_DESIGNS.find((it) => it.id === 'locust-lct-1v')!;
    campaignStore().setState({
      campaign: {
        ...live(),
        unitDeliveries: Array.from({ length: count }, (_, i) => ({
          unitId: `due-${i + 1}`,
          unitRef: locust.id,
          unitName: locust.name,
          chassisVariant: locust.variant,
          arrivesOn: '3025-01-01',
        })),
      } as never,
    });
    expect((await persistence().saveCampaign()).status).toBe('saved');
  }

  describe('and a second change on the reopened page', () => {
    type Page = ReturnType<typeof openWindow>;
    const deliver = (page: Page) => deliverDueUnits(page.campaign.getState);
    const storedCopy = () => localStorage.getItem('campaign-store')!;
    const aside = (id: string) =>
      localStorage.getItem(`unsaved-campaign-${id}`);

    /** Runs `check` in the next page, which has the order and a due unit. */
    async function onReopened(
      check: (
        link: Awaited<ReturnType<typeof reopenWithOrder>>,
      ) => Promise<void>,
    ) {
      const link = await reopenWithOrder(campaignWithDueUnit);
      try {
        await check(link);
      } finally {
        link.next.close();
      }
    }

    /** What the page opened next shows. The order's first save then lands. */
    async function expectOrderKept({
      id,
      page,
      saves,
    }: Pick<
      Awaited<ReturnType<typeof reopenWithOrder>>,
      'id' | 'page' | 'saves'
    >) {
      const again = openWindow();
      try {
        await again.open(id);
        const { dirty } = again.persistence.getState();
        expect({ shown: onPage(again), dirty }).toEqual({
          shown: page,
          dirty: true,
        });
        // The restored copy still does not know the ids of the first save.
        await again.campaign.getState().updateCampaign({ name: 'Later' });
        expect(onPage(again)).toEqual(page);
        expect((await saves[0]!.send()).status).toBe(200);
        expect(onServer()).toEqual(page);
      } finally {
        again.close();
      }
    }

    it.each([
      ['refused', typedRefusal, busy],
      [
        'ruled out after a 503',
        busy,
        (send: () => Promise<Response>) => send(),
      ],
    ])('keeps the order when the delivery is %s', async (_name, put, patch) => {
      await onReopened(async (link) => {
        const { line, page, next, id, saves } = link;
        Object.assign(line, { put, patch });
        const sent = saves.length;
        await deliver(next);
        expect(saves.length).toBeGreaterThan(sent);
        // Only the delivery is taken back, and no second copy stays behind.
        expect(onPage(next)).toEqual(page);
        expect(storedCopy()).toContain('"keptHostTrade":true');
        expect(aside(id)).toBeNull();
        line.put = busy;
        await next.campaign.getState().updateCampaign({ name: 'Later' });
        expect(onPage(next)).toEqual(page);
        expect(next.persistence.getState().dirty).toBe(true);
        next.close();
        await expectOrderKept(link);
      });
    });

    it.each(['before', 'after'])(
      'keeps the order, not the delivery, when the page closes %s its check ends',
      async (moment) => {
        await onReopened(async (link) => {
          const { line, next, page } = link;
          const asked = Promise.withResolvers<void>();
          const answer = Promise.withResolvers<void>();
          line.patch = async () => {
            asked.resolve();
            await answer.promise;
            return busy();
          };
          const delivery = deliver(next);
          await asked.promise;
          expect(onPage(next).units).toEqual(['due-1']);
          if (moment === 'after') {
            answer.resolve();
            await delivery;
            expect(onPage(next).units).toEqual(['due-1']);
          }
          next.close();
          expect(page.units).toEqual([]);
          await expectOrderKept(link);
          answer.resolve();
          await delivery;
        });
      },
    );

    it('keeps a reopened order through an edit during the delivery check and a later 503', async () => {
      await onReopened(async ({ line, next, page, id, saves }) => {
        let edit: Promise<unknown> | undefined;
        line.patch = () => {
          edit ??= Promise.resolve(
            next.campaign
              .getState()
              .updateCampaign({ name: 'During delivery' }),
          );
          return busy();
        };
        await deliver(next);
        expect(edit).toBeDefined();
        await edit;
        // The source can now rule out this page's attempts, but the first
        // page's order can still land. Its payment must stay with it.
        line.patch = (send) => send();
        const { balance, ledger, orders } = page;
        const purchase = { balance, ledger, orders };
        await next.campaign.getState().updateCampaign({ name: 'Later' });
        expect(onPage(next)).toMatchObject(purchase);
        expect(next.persistence.getState().dirty).toBe(true);
        next.close();
        const again = openWindow();
        try {
          await again.open(id);
          expect(onPage(again)).toMatchObject(purchase);
          expect(again.persistence.getState().dirty).toBe(true);
          expect((await saves[0]!.send()).status).toBe(200);
          expect(onServer()).toEqual(page);
        } finally {
          again.close();
        }
      });
    });

    it('keeps the order when the first page itself makes the second change', async () => {
      const link = await undecidedOrder(false, campaignWithDueUnit);
      const { id } = live();
      expect(await rename('Edit')).toMatchObject({ committed: false });
      await deliverDueUnits(campaignStore().getState);
      expect(onPage().units).toEqual(['due-1']);
      uninstallCampaignPersistenceWiring();
      await expectOrderKept({ ...link, id });
    });

    it('takes the row of a delivery that was stored before the page closed', async () => {
      await onReopened(async ({ line, next, id, page }) => {
        line.put = async (send) => {
          expect((await send()).status).toBe(200);
          line.put = busy;
          return busy();
        };
        await deliver(next);
        next.close();
        const again = openWindow();
        try {
          await again.open(id);
          expect(onServer()).toEqual({ ...page, units: ['due-1'] });
          expect(onPage(again)).toEqual(onServer());
          expect(again.persistence.getState().dirty).toBe(false);
          expect(aside(id)).toBeNull();
        } finally {
          again.close();
        }
      });
    });

    it('drops the older copy once a save has stored both', async () => {
      await onReopened(async ({ line, next, id, page }) => {
        line.put = (send) => send();
        await deliver(next);
        expect(onServer()).toEqual({ ...page, units: ['due-1'] });
        expect(onPage(next)).toEqual(onServer());
        expect(aside(id)).toBeNull();
        expect(storedCopy()).not.toContain('keptHostTrade');
      });
    });

    it('gives way to a newer row that refuses the delivery', async () => {
      await onReopened(async ({ line, next, id }) => {
        line.put = (send) => {
          storeNewerRow();
          return send();
        };
        await deliver(next);
        expect(next.campaign.getState().campaign?.name).toBe('Elsewhere');
        expect(onPage(next)).toEqual(onServer());
        expect(onServer()).toMatchObject({ orders: [], units: [] });
        expect(aside(id)).toBeNull();
        next.close();
        const again = openWindow();
        try {
          await again.open(id);
          expect(onPage(again)).toEqual(onServer());
          expect(again.persistence.getState().dirty).toBe(false);
        } finally {
          again.close();
        }
      });
    });

    it('still shows an undecided delivery after its campaign is read again', async () => {
      await onReopened(async ({ next, id, page }) => {
        await deliver(next);
        await next.open(id);
        expect(onPage(next)).toEqual({ ...page, units: ['due-1'] });
        expect(next.persistence.getState().dirty).toBe(true);
      });
    });

    it('leaves a later copy of another window aside', async () => {
      await onReopened(async ({ next, id, page }) => {
        const other = openWindow();
        try {
          await other.open(id);
          other.campaign.setState(({ campaign }) => ({
            campaign: { ...campaign!, name: 'Other' },
          }));
          expect(other.persistence.getState().dirty).toBe(true);
          other.persistence.getState().reset();
          other.campaign.getState().createCampaign('Third', 'mercenary');
          await deliver(next);
          next.close();
        } finally {
          other.close();
        }
        const again = openWindow();
        try {
          await again.open(id);
          expect(onPage(again)).toEqual(page);
          expect(again.campaign.getState().campaign?.name).toBe('Other');
        } finally {
          again.close();
        }
      });
    });

    it('keeps an older copy of another window beside its own', async () => {
      await onReopened(async ({ next, id }) => {
        const other = openWindow();
        try {
          await other.open(id);
          void other.campaign.getState().updateCampaign({ name: 'Window two' });
          other.persistence.getState().reset();
          other.campaign.getState().createCampaign('Third', 'mercenary');
          expect(aside(id)).toContain('Window two');
          await next.campaign.getState().updateCampaign({ name: 'Mine' });
          await deliver(next);
        } finally {
          next.close();
          other.close();
        }
        expect(aside(id)).toContain('Window two');
      });
    });

    it('refuses the delivery when the older copy has no room', async () => {
      await onReopened(async (link) => {
        const { next, id, page, saves } = link;
        const full = rejectStorageWrites(`unsaved-campaign-${id}`);
        const sent = saves.length;
        try {
          await deliver(next);
        } finally {
          full.mockRestore();
        }
        expect(saves).toHaveLength(sent);
        expect(onPage(next)).toEqual(page);
        next.close();
        await expectOrderKept(link);
      });
    });
  });

  describe('and a delivery on a solo page that keeps the order for a later edit', () => {
    const aside = (id: string) =>
      localStorage.getItem(`unsaved-campaign-${id}`);
    const status = (page: ReturnType<typeof openWindow>) => {
      const { dirty, saveState, baseVersion } = page.persistence.getState();
      return { dirty, saveState, baseVersion };
    };

    /** Autosaves and their retries wait two seconds. Here only the test saves. */
    beforeEach(() => {
      const { setTimeout: wait } = window;
      window.setTimeout = ((run: () => void, ms?: number) =>
        ms === AUTO_SAVE_DEBOUNCE_MS
          ? 0
          : wait(run, ms)) as typeof window.setTimeout;
    });

    /** The order without an answer, and an edit that keeps it as unsaved. */
    async function keptOrder() {
      const link = await undecidedOrder(false, () =>
        campaignWithDueUnit(false),
      );
      await rename('Edit');
      expect(persistence().dirty).toBe(true);
      return { ...link, id: live().id };
    }

    /** Starts the delivery and stops at the question whether it was stored. */
    async function startDelivery(
      line: Partial<ILine>,
      get = campaignStore,
      outcome: 'saved' | 'refused' | 'pending' = 'pending',
    ) {
      const asked = Promise.withResolvers<void>();
      const answer = Promise.withResolvers<void>();
      const method = outcome === 'saved' ? 'put' : 'patch';
      const before = line[method];
      line[method] = async (send) => {
        asked.resolve();
        await answer.promise;
        return outcome === 'pending' ? busy() : send();
      };
      const delivery = deliverDueUnits(get().getState);
      await asked.promise;
      line[method] = before;
      return async () => {
        answer.resolve();
        await delivery;
      };
    }

    const crash = () => uninstallCampaignPersistenceWiring();
    const close = () => {
      window.dispatchEvent(new Event('pagehide'));
      crash();
    };

    /** Runs `check` in a page opened on what the browser and server have. */
    async function reopened(
      id: string,
      check: (page: ReturnType<typeof openWindow>) => Promise<void>,
    ) {
      const page = openWindow();
      try {
        await page.open(id);
        await check(page);
      } finally {
        page.close();
      }
    }

    /** The order is saved once, and the unit that is still due then joins. */
    async function expectSavedOnce(
      page: ReturnType<typeof openWindow>,
      line: Partial<ILine>,
      order: ReturnType<typeof onPage>,
    ) {
      line.put = line.patch = (send) => send();
      expect((await page.save()).status).toBe('saved');
      expect(onServer()).toEqual(order);
      await deliverDueUnits(page.campaign.getState);
      expect(onServer()).toEqual({ ...order, units: ['due-1'] });
      expect(onPage(page)).toEqual(onServer());
      expect(status(page)).toMatchObject({ dirty: false, saveState: 'saved' });
      expect(row().body.name).toBe('Edit');
      expect(aside(row().campaignId)).toBeNull();
    }

    it.each([
      ['crashes during the check', false, crash],
      ['closes during the check', false, close],
      ['crashes after the check', true, crash],
    ])(
      'keeps the order when the page %s and nothing was stored',
      async (_name, checked, end) => {
        const { line, id, page: order } = await keptOrder();
        const finish = await startDelivery(line);
        expect(onPage().units).toEqual(['due-1']);
        if (checked) await finish();
        end();
        await reopened(id, async (page) => {
          expect(onPage(page)).toEqual(order);
          expect(status(page).dirty).toBe(true);
          expect(aside(id)).toBeNull();
          await expectSavedOnce(page, line, order);
        });
        await finish();
      },
    );

    it.each([
      'no further change',
      'another edit',
      'a roster edit',
      'a second delivery',
      'a third window creates a campaign',
    ])(
      'recovers both copies after the other window edits during delivery and then %s',
      async (next) => {
        await campaignWithDueUnit(false, next === 'a second delivery' ? 2 : 1);
        const { id } = live();
        const other = openWindow();
        await other.open(id);
        const { line } = connect({ put: busy, patch: busy });
        await trades.order();
        await rename('Edit');
        const order = onPage();
        expect(order.orders).toHaveLength(1);
        expect(order.ledger).toHaveLength(1);
        const finish = await startDelivery(line);
        try {
          await other.campaign
            .getState()
            .updateCampaign({ name: 'Window two' });
          if (next === 'another edit') void rename('Work in progress');
          if (next === 'a roster edit') damageRoster();
          if (next === 'a second delivery') await finish();
          if (next === 'a third window creates a campaign') {
            const third = openWindow();
            third.campaign.getState().createCampaign('Third', 'mercenary');
            third.close();
          }
          crash();
          other.close();
          line.put = line.patch = (send) => send();
          const seen: (ReturnType<typeof onPage> & { name?: string })[] = [];
          for (const _ of [1, 2])
            await reopened(id, async (page) => {
              seen.push({
                name: page.campaign.getState().campaign?.name,
                ...onPage(page),
              });
              if (status(page).dirty) await page.save();
            });
          expect(seen).toContainEqual(
            expect.objectContaining({
              name: 'Window two',
              orders: [],
              units: [],
              ledger: [],
            }),
          );
          expect(seen).toContainEqual({ name: 'Edit', ...order });
        } finally {
          other.close();
          await finish();
        }
      },
    );

    it('forgets the copy under a stored delivery, also under a newer one of another window', async () => {
      const { line, id } = await keptOrder();
      const finish = await startDelivery(line, campaignStore, 'saved');
      crash();
      const under = JSON.parse(aside(id)!);
      await finish();
      expect(onServer().units).toEqual(['due-1']);
      localStorage.setItem(
        `unsaved-campaign-${id}`,
        JSON.stringify({
          ...under,
          window: 'another',
          underTrade: undefined,
          older: [under],
        }),
      );
      await reopened(id, async (page) => {
        expect(page.campaign.getState().campaign?.name).toBe('Edit');
        expect(aside(id)).toBeNull();
      });
    });

    it.each([
      ['saved', true, false],
      ['pending', true, false],
      ['refused', true, false],
      ['saved', false, false],
      ['pending', false, false],
      ['refused', false, false],
      ['saved', true, true],
      ['saved', false, true],
    ] as const)(
      'keeps the matching roster after a %s delivery, a later edit and a crash (earlier order: %s, first roster write fails: %s)',
      async (outcome, ordered, full) => {
        await campaignWithDueUnit(false);
        const { id } = live();
        const other = openWindow();
        await other.open(id);
        const { line } = connect({ put: busy, patch: busy });
        if (ordered) {
          await trades.order();
          await rename('Edit');
        }
        const before = onPage();
        expect(before.orders).toHaveLength(ordered ? 1 : 0);
        const finish = await startDelivery(line, campaignStore, outcome);
        try {
          await other.campaign
            .getState()
            .updateCampaign({ name: 'Window two' });
        } finally {
          const rejected = full
            ? rejectStorageWrites(CAMPAIGN_ROSTER_STORE_NAME, true)
            : null;
          try {
            await finish();
          } finally {
            other.close();
            rejected?.mockRestore();
          }
        }
        const expected = {
          ...before,
          units: outcome === 'refused' ? [] : ['due-1'],
        };
        expect(onPage()).toEqual(expected);
        if (outcome === 'saved') expect(onServer()).toEqual(expected);
        await rename('Later');
        crash();
        line.put = line.patch = (send) => send();
        await reopened(id, async (page) => {
          expect(page.campaign.getState().campaign?.name).toBe('Later');
          expect(onPage(page)).toEqual(expected);
          expect((await page.save()).status).toBe('saved');
          expect(onServer()).toEqual(expected);
          const due =
            row().body.unitDeliveries?.map(({ unitId }) => unitId) ?? [];
          expect([...onServer().units, ...due]).toEqual(['due-1']);
        });
        await reopened(id, async (page) => {
          expect(page.campaign.getState().campaign).toMatchObject({
            name: 'Window two',
            unitDeliveries: [{ unitId: 'due-1' }],
          });
          expect(onPage(page).units).toEqual([]);
          expect(status(page).saveState).toBe('conflict');
        });
      },
    );

    it.each(['shared', 'aside'])(
      'leaves a unit due while another window needs the %s copy',
      async (where) => {
        await campaignWithDueUnit(false);
        const { id } = live();
        const { line, saves } = connect({ put: busy, patch: busy });
        crash();
        await reopened(id, async (first) => {
          await reopened(id, async (second) => {
            const edit = (page: typeof first, name: string) =>
              page.campaign.getState().updateCampaign({ name });
            if (where === 'shared') await edit(first, 'Window one');
            await edit(second, 'Window two');
            if (where === 'aside') await edit(first, 'Window one');
          });
          const copies = () => [
            aside(id),
            localStorage.getItem('campaign-store'),
          ];
          expect(copies().join()).toContain('Window two');
          expect(copies().join()).toContain('Window one');
          const sent = saves.length;
          line.put = line.patch = (send) => send();
          await deliverDueUnits(first.campaign.getState);
          expect(copies().join()).toContain('Window two');
          expect(copies().join()).toContain('Window one');
          expect(saves).toHaveLength(sent);
          expect(onServer().units).toEqual([]);
          expect(onPage(first).units).toEqual([]);
          expect(first.campaign.getState().campaign).toMatchObject({
            unitDeliveries: [{ unitId: 'due-1' }],
          });
          expect(status(first).dirty).toBe(true);
          expect((await first.save()).status).toBe('saved');
          expect(row().body.name).toBe('Window one');
        });
        await reopened(id, async (other) => {
          expect(other.campaign.getState().campaign?.name).toBe('Window two');
          expect(status(other)).toMatchObject({
            dirty: true,
            saveState: 'conflict',
          });
          await other.persistence.getState().resolveConflictTakeServer();
          await deliverDueUnits(other.campaign.getState);
          expect(onServer().units).toEqual(['due-1']);
          expect(row().body.name).toBe('Window one');
        });
      },
    );

    /** Another window leaves a campaign and a roster edit in the browser. */
    async function editInOtherWindow(id: string, where: string) {
      const setup = openWindow();
      const elsewhere = setup.campaign
        .getState()
        .createCampaign('Elsewhere', 'mercenary');
      setup.roster.getState().initRoster(elsewhere);
      expect((await setup.save()).status).toBe('saved');
      setup.close();
      const dirty = openWindow();
      await dirty.open(id);
      const { campaign, roster: units } = dirty;
      await campaign.getState().updateCampaign({ name: 'Window one' });
      units.getState().replaceUnitsForCampaign(id, [
        {
          unitId: 'edit-1',
          unitRef: 'locust-lct-1v',
          unitSource: 'canonical',
          unitName: 'Locust',
          chassisVariant: 'LCT-1V',
          readiness: 'Ready',
        },
      ]);
      const edited = onPage(dirty);
      expect(edited.units).toEqual(['edit-1']);
      dirty.close();
      // A third page that opens another campaign leaves the edits aside.
      if (where === 'aside') {
        await reopened(elsewhere, async () =>
          expect(aside(id)).toContain('edit-1'),
        );
      }
      return edited;
    }

    /** A page without edits, and one whose campaign and roster edits wait. */
    async function besideUnsavedWindow(
      id: string,
      where: string,
      check: (
        clean: ReturnType<typeof openWindow>,
        edited: ReturnType<typeof onPage>,
      ) => Promise<void>,
    ) {
      crash();
      await reopened(id, async (clean) =>
        check(clean, await editInOtherWindow(id, where)),
      );
    }

    /** A saved solo campaign with an offer to buy and a part to sell. */
    async function campaignWithGoods() {
      await savedCampaign(false);
      campaignStore().setState({
        campaign: {
          ...live(),
          partsInventory: [
            {
              inventoryId: 'parts-1',
              partId: 'ppc',
              partName: 'PPC',
              quantity: 2,
              source: 'manual',
              acquiredAt: '3025-01-01T00:00:00.000Z',
            },
          ],
        },
      });
      expect((await persistence().saveCampaign()).status).toBe('saved');
      return live().id;
    }

    const goods = {
      purchase: () => buyUnit('umo-1'),
      'part sale': () => sellParts('ppc', 1),
    };
    const stock = () => row().body.partsInventory?.[0]?.quantity;

    it.each(
      (['purchase', 'part sale'] as const).flatMap((kind) =>
        (['shared', 'aside'] as const).flatMap((where) =>
          (
            ['saved', 'refused', 'undecided', 'interrupted', 'full'] as const
          ).map((outcome) => [kind, outcome, where] as const),
        ),
      ),
    )(
      'makes a %s, %s, on a page without edits and keeps the other window’s %s copy',
      async (kind, outcome, where) => {
        const id = await campaignWithGoods();
        const { line, saves } = connect({});
        const edited = await editInOtherWindow(id, where);
        const before = { page: onPage(), server: onServer() };
        const sent = saves.length;
        const asked = Promise.withResolvers<void>();
        const answer = Promise.withResolvers<void>();
        if (outcome === 'refused') line.put = badRequest;
        if (outcome === 'undecided') line.put = line.patch = busy;
        if (outcome === 'interrupted')
          line.put = async () => {
            asked.resolve();
            await answer.promise;
            return badRequest();
          };
        const rejected =
          outcome === 'full'
            ? rejectStorageWrites(CAMPAIGN_ROSTER_STORE_NAME, true)
            : null;
        const trade = goods[kind]();
        let page: ReturnType<typeof onPage> | undefined;
        try {
          if (outcome === 'interrupted') await asked.promise;
          else {
            const { applied } = await trade;
            expect(applied).toBe(outcome === 'saved');
            page = onPage();
          }
        } finally {
          rejected?.mockRestore();
          crash();
        }
        expect(saves.length > sent).toBe(outcome !== 'full');
        const saved = outcome === 'saved';
        const server = onServer();
        if (saved) {
          expect(page).toEqual(server);
          expect(server.ledger).toHaveLength(1);
          expect(server.units).toEqual(
            kind === 'purchase' ? ['bought-umo-1'] : [],
          );
          expect(stock()).toBe(kind === 'purchase' ? 2 : 1);
        } else {
          expect(server).toEqual(before.server);
          if (outcome !== 'undecided' && page)
            expect(page).toEqual(before.page);
        }
        line.put = line.patch = (send) => send();
        const seen: (ReturnType<typeof onPage> & { name?: string })[] = [];
        for (const _ of [1, 2])
          await reopened(id, async (next) => {
            seen.push({
              name: next.campaign.getState().campaign?.name,
              ...onPage(next),
            });
            if (status(next).dirty && seen.at(-1)?.name !== 'Window one')
              await next.save();
          });
        expect(seen).toContainEqual({ name: 'Window one', ...edited });
        expect(onServer()).toEqual(server);
        answer.resolve();
        await trade;
      },
    );

    describe('beside edits that cannot be put aside', () => {
      type Page = ReturnType<typeof openWindow>;
      const kinds = {
        order: trades.order,
        ...goods,
        // As a battle-loss choice or salvage: no save goes before it.
        'roster change': async () => {
          const { campaign, commitRosterChange } = campaignStore().getState();
          const { committed, reason } = await commitRosterChange(
            campaign!,
            (it) => it,
            {
              forces: campaign!.forces,
              ...sellPartsFromCampaign(campaign!, 'ppc', 1),
            },
          );
          return { applied: committed, reason };
        },
      };
      const names = Object.keys(kinds) as (keyof typeof kinds)[];
      const why = ['full storage', 'a third window'] as const;
      const noRoom = (id: string) =>
        rejectStorageWrites(`unsaved-campaign-${id}`);
      const browser = () => JSON.stringify({ ...localStorage });

      /** Two other windows on the saved campaign, closed after `check`. */
      async function withOthers(
        id: string,
        check: (one: Page, two: Page) => Promise<void>,
      ) {
        const [one, two] = [openWindow(), openWindow()];
        try {
          await one.open(id);
          await two.open(id);
          await check(one, two);
        } finally {
          one.close();
          two.close();
        }
      }

      /** Leaves a campaign and a roster edit without a save. */
      async function edit(page: Page, name: string) {
        await page.campaign.getState().updateCampaign({ name });
        page.roster.getState().replaceUnitsForCampaign(live().id, [
          {
            unitId: name,
            unitRef: 'locust-lct-1v',
            unitSource: 'canonical',
            unitName: 'Locust',
            chassisVariant: 'LCT-1V',
            readiness: 'Ready',
          },
        ]);
        const edited = onPage(page);
        expect(edited.units).toEqual([name]);
        return { name, ...edited };
      }

      /** Every copy the browser still opens, with the player's way out of it. */
      async function recovered(id: string) {
        const seen: unknown[] = [];
        for (const _ of [1, 2, 3])
          await reopened(id, async (page) => {
            seen.push({
              name: page.campaign.getState().campaign?.name,
              ...onPage(page),
            });
            if (status(page).saveState === 'conflict')
              await page.persistence.getState().resolveConflictTakeServer();
            else if (status(page).dirty)
              expect((await page.save()).status).toBe('saved');
          });
        return seen;
      }

      it.each(
        names.flatMap((kind) => why.map((cause) => [kind, cause] as const)),
      )(
        'refuses a %s before anything changes with %s, until those edits are saved',
        async (kind, cause) => {
          const id = await campaignWithGoods();
          const { line, saves } = connect({ put: busy, patch: busy });
          const edits: unknown[] = [];
          let full: ReturnType<typeof noRoom> | undefined;
          await withOthers(id, async (one, two) => {
            edits.push(await edit(one, 'Window one'));
            if (cause === 'a third window')
              edits.push(await edit(two, 'Window two'));
            else full = noRoom(id);
            const before = {
              browser: browser(),
              campaign: live(),
              units: roster().units,
              pilots: roster().pilots,
              sent: saves.length,
            };
            const refused = await kinds[kind]();
            expect(refused).toMatchObject({
              applied: false,
              reason: expect.stringMatching(/Save them there first/),
            });
            expect(saves).toHaveLength(before.sent);
            expect(browser()).toBe(before.browser);
            expect(live()).toBe(before.campaign);
            expect(roster().units).toBe(before.units);
            expect(roster().pilots).toBe(before.pilots);
            expect(persistence().dirty).toBe(false);
          });
          line.put = line.patch = (send) => send();
          // The way out that the refusal names, also while there is no room.
          expect(await recovered(id)).toEqual(expect.arrayContaining(edits));
          expect(await persistence().loadCampaign(id)).toBe(true);
          expect((await kinds[kind]()).applied).toBe(true);
          full?.mockRestore();
          expect(onServer().ledger).toHaveLength(1);
          expect(onPage()).toEqual(onServer());
        },
      );

      it.each(
        (['order', 'purchase', 'part sale'] as const).flatMap((kind) =>
          (['saved', 'refused', 'undecided'] as const).flatMap((outcome) =>
            why.map((cause) => [kind, outcome, cause] as const),
          ),
        ),
      )(
        'keeps edits made while a %s waits, which is then %s, with %s',
        async (kind, outcome, cause) => {
          const id = await campaignWithGoods();
          const { line } = connect({ put: busy, patch: busy });
          const edits: unknown[] = [];
          await withOthers(id, async (one, two) => {
            if (cause === 'a third window')
              edits.push(await edit(two, 'Window two'));
            const full = cause === 'full storage' ? noRoom(id) : null;
            const asked = Promise.withResolvers<void>();
            const answer = Promise.withResolvers<void>();
            line.put = async (send) => {
              asked.resolve();
              await answer.promise;
              if (outcome === 'saved') return send();
              return outcome === 'refused' ? badRequest() : busy();
            };
            const trade = kinds[kind]();
            await asked.promise;
            const { put } = line;
            line.put = busy;
            edits.push(await edit(one, 'Window one'));
            line.put = put;
            answer.resolve();
            expect((await trade).applied).toBe(outcome === 'saved');
            expect(onServer().ledger).toHaveLength(outcome === 'saved' ? 1 : 0);
            if (outcome === 'saved') expect(onPage()).toEqual(onServer());
            // A still undecided order sends its original copy again. Its
            // receipt already fits, so the retry needs no new storage slot.
            else {
              const marker = campaignStore().getState().pendingWrite;
              expect((await persistence().saveCampaign()).status).toBe('error');
              if (outcome === 'undecided' && full) {
                expect(marker?.save?.digest).toBeTruthy();
                expect(campaignStore().getState().pendingWrite).toBe(marker);
              }
            }
            crash();
            full?.mockRestore(outcome !== 'undecided');
          });
          line.put = line.patch = (send) => send();
          expect(await recovered(id)).toEqual(expect.arrayContaining(edits));
        },
      );

      it('refuses before it saves this page’s own edit, and keeps both', async () => {
        const id = await campaignWithGoods();
        const { saves } = connect({ put: busy, patch: busy });
        await withOthers(id, async (one) => {
          await rename('Mine');
          const edited = await edit(one, 'Window one');
          const full = noRoom(id);
          const sent = saves.length;
          const before = browser();
          expect((await goods.purchase()).applied).toBe(false);
          full.mockRestore();
          expect(saves).toHaveLength(sent);
          expect(browser()).toBe(before);
          expect(live().name).toBe('Mine');
          expect(persistence().dirty).toBe(true);
          expect(before).toContain(edited.name);
        });
      });

      it.each(['goes on', 'closes at once'])(
        'swaps this page’s own edit with the other one when there is room, and %s',
        async (next) => {
          const id = await campaignWithGoods();
          const { line } = connect({ put: busy, patch: busy });
          await withOthers(id, async (one) => {
            await rename('Mine');
            const edited = await edit(one, 'Window one');
            line.put = line.patch = (send) => send();
            if (next === 'closes at once') line.put = busy;
            const trade = goods.purchase();
            // No moment without both copies in the browser.
            expect(localStorage.getItem('campaign-store')).toContain('Mine');
            expect(aside(id)).toContain('Window one');
            if (next === 'closes at once') crash();
            const { applied } = await trade;
            if (next === 'goes on') {
              expect(applied).toBe(true);
              expect(row().body.name).toBe('Mine');
              expect(onServer().ledger).toHaveLength(1);
              expect(onPage()).toEqual(onServer());
              crash();
            }
            one.close();
            line.put = line.patch = (send) => send();
            const seen = await recovered(id);
            expect(seen).toContainEqual(edited);
            expect(seen).toContainEqual(
              expect.objectContaining({ name: 'Mine' }),
            );
          });
        },
      );

      it.each([
        ['refuses an order beside an edit that is stored', true],
        ['makes an order when an edit does not fit', false],
      ])('%s during the save before it', async (_, fits) => {
        const id = await campaignWithGoods();
        const { line, saves } = connect({ put: busy, patch: busy });
        await withOthers(id, async (one) => {
          await rename('Mine');
          const asked = Promise.withResolvers<void>();
          const answer = Promise.withResolvers<void>();
          line.put = async (send) => {
            asked.resolve();
            await answer.promise;
            return send();
          };
          const sent = saves.length;
          const trade = trades.order();
          await asked.promise;
          const { put } = line;
          line.put = busy;
          let full: ReturnType<typeof noRoom>;
          if (fits) {
            await edit(one, 'Window one');
            full = noRoom(id);
          } else {
            full = noRoom(id);
            await expect(edit(one, 'Window one')).rejects.toThrow(
              /storage is full/,
            );
          }
          line.put = put;
          answer.resolve();
          expect((await trade).applied).toBe(!fits);
          full.mockRestore();
          if (fits) expect(saves.length - sent).toBe(1);
          expect(row().body.name).toBe('Mine');
          expect(onServer().orders).toHaveLength(fits ? 0 : 1);
          expect(onPage()).toEqual(onServer());
          expect(localStorage.getItem('campaign-store')).toContain(
            fits ? 'Window one' : 'Mine',
          );
        });
      });

      it('stores a later edit of this page after a refused trade once both fit', async () => {
        const id = await campaignWithGoods();
        const { line } = connect({ put: badRequest, patch: busy });
        await withOthers(id, async (one) => {
          expect((await goods.purchase()).applied).toBe(false);
          line.put = busy;
          await edit(one, 'Window one');
          const before = browser();
          const full = noRoom(id);
          expect(() => rename('Mine')).toThrow(/storage is full/);
          full.mockRestore();
          expect(browser()).toBe(before);
          expect(live().name).toBe('Mine');
          await rename('Mine again');
          expect(localStorage.getItem('campaign-store')).toContain(
            'Mine again',
          );
          expect(aside(id)).toContain('Window one');
        });
      });

      it('is no reason to refuse when the same window only edits again', async () => {
        const id = await campaignWithGoods();
        const { line } = connect({ put: busy, patch: busy });
        await withOthers(id, async (one) => {
          for (const [i, name] of [
            'Window one',
            'Window one again',
          ].entries()) {
            line.put = line.patch = busy;
            await edit(one, name);
            line.put = line.patch = (send) => send();
            expect((await trades.order()).applied).toBe(true);
            expect(onServer().orders).toHaveLength(i + 1);
            expect(aside(id)).toContain(name);
          }
        });
      });

      it('refuses beside edits of another campaign', async () => {
        await savedCampaign(false);
        const elsewhere = live().id;
        crash();
        campaignStore().getState().createCampaign('Trades', 'mercenary', {
          startingFunds: 5_000_000,
        });
        roster().initRoster(live().id);
        installCampaignPersistenceWiring();
        expect((await persistence().saveCampaign()).status).toBe('saved');
        const { saves } = connect({ put: busy, patch: busy });
        await reopened(elsewhere, async (other) => {
          await other.campaign
            .getState()
            .updateCampaign({ name: 'Window one' });
          const full = noRoom(elsewhere);
          const before = browser();
          const sent = saves.length;
          expect((await trades.order()).applied).toBe(false);
          full.mockRestore();
          expect(saves).toHaveLength(sent);
          expect(browser()).toBe(before);
          expect(before).toContain('Window one');
        });
      });

      it('refuses beside a paid order that another window of the host keeps', async () => {
        await savedCampaign(true);
        const { id } = live();
        const { line, saves } = connect({ put: busy, patch: busy });
        await reopened(id, async (next) => {
          expect((await trades.order()).applied).toBe(false);
          await rename('Edit');
          const kept = onPage().orders;
          expect(kept).toHaveLength(1);
          line.put = line.patch = (send) => send();
          const full = noRoom(id);
          const before = browser();
          const sent = saves.length;
          const refused = await next.trade.saveTrade(() =>
            next.command.addAcquisitionRequest({
              partName: 'Medium Laser',
              quantity: 1,
              availability: AvailabilityRating.C,
              isConsumable: false,
            }),
          );
          full.mockRestore();
          expect(refused.applied).toBe(false);
          expect(saves).toHaveLength(sent);
          expect(browser()).toBe(before);
          crash();
          next.close();
          await reopened(id, async (page) => {
            expect(onPage(page)).toMatchObject({ orders: kept });
          });
        });
      });

      it('refuses a purchase when the whole storage has too few bytes left', async () => {
        const id = await campaignWithGoods();
        const { saves } = connect({ put: busy, patch: busy });
        await withOthers(id, async (one) => {
          await edit(one, 'Window one');
          const used = () =>
            Object.entries({ ...localStorage }).reduce(
              (sum, [key, value]) => sum + key.length + String(value).length,
              0,
            );
          const limit = used() + 1000;
          const write = Storage.prototype.setItem;
          const spy = jest
            .spyOn(Storage.prototype, 'setItem')
            .mockImplementation(function (this: Storage, key, value) {
              const old = this.getItem(key);
              const now = old === null ? 0 : key.length + old.length;
              if (used() - now + key.length + value.length > limit)
                throw new DOMException('full', 'QuotaExceededError');
              write.call(this, key, value);
            });
          const before = browser();
          const sent = saves.length;
          const refused = await goods.purchase();
          spy.mockRestore();
          expect(refused.applied).toBe(false);
          expect(saves).toHaveLength(sent);
          expect(browser()).toBe(before);
          expect(onPage().ledger).toEqual([]);
        });
      });
    });

    it.each(['purchase', 'part sale'] as const)(
      'pays once for a %s that was refused in one window and retried in another',
      async (kind) => {
        const id = await campaignWithGoods();
        const { line, saves } = connect({ put: badRequest });
        await reopened(id, async (first) => {
          const campaign = first.campaign.getState().campaign!;
          const change =
            kind === 'purchase'
              ? purchaseUnit(
                  campaign,
                  'umo-1',
                  (campaign as ICampaignWithCommand).unitMarket ?? [],
                  false,
                ).campaign!
              : {
                  forces: campaign.forces,
                  ...sellPartsFromCampaign(campaign, 'ppc', 1),
                };
          const refused = await first.campaign
            .getState()
            .commitRosterChange(campaign, (it) => it, change);
          expect(refused.committed).toBe(false);
          expect(onServer().ledger).toEqual([]);
          line.put = (send) => send();
          const sent = saves.length;
          expect((await goods[kind]()).applied).toBe(true);
          expect(saves).toHaveLength(sent + 1);
          expect(onServer().ledger).toHaveLength(1);
          expect(onPage()).toEqual(onServer());
          expect(stock()).toBe(kind === 'purchase' ? 2 : 1);
        });
      },
    );

    it.each(['shared', 'aside'])(
      'leaves a unit due on a page without edits while another window needs the %s copy',
      async (where) => {
        await campaignWithDueUnit(false);
        const { id } = live();
        const { saves } = connect({});
        await besideUnsavedWindow(id, where, async (clean, edited) => {
          const before = onPage(clean);
          const sent = saves.length;
          await deliverDueUnits(clean.campaign.getState);
          expect(saves).toHaveLength(sent);
          expect(onPage(clean)).toEqual(before);
          expect(status(clean).dirty).toBe(false);
          expect(row().body.unitDeliveries).toMatchObject([
            { unitId: 'due-1' },
          ]);
          await reopened(id, async (page) => {
            expect(page.campaign.getState().campaign?.name).toBe('Window one');
            expect(onPage(page)).toEqual(edited);
            expect(status(page).dirty).toBe(true);
          });
        });
      },
    );

    it.each([
      ['saved', 'shared'],
      ['saved', 'aside'],
      ['refused', 'shared'],
      ['undecided', 'shared'],
    ])(
      'charges one order, %s, on a page without edits and keeps the other window’s %s copy',
      async (outcome, where) => {
        await campaignWithDueUnit(false);
        const { id } = live();
        const { line, saves } = connect({});
        await besideUnsavedWindow(id, where, async (clean, edited) => {
          const before = onServer();
          const sent = saves.length;
          if (outcome === 'refused') line.put = badRequest;
          if (outcome === 'undecided') line.put = line.patch = busy;
          const placed = await clean.trade.saveTrade(() =>
            clean.command.addAcquisitionRequest({
              partName: 'Medium Laser',
              quantity: 1,
              availability: AvailabilityRating.C,
              isConsumable: false,
            }),
          );
          expect(saves.length).toBeGreaterThan(sent);
          expect(placed.applied).toBe(outcome === 'saved');
          if (outcome === 'saved') {
            expect(onServer().ledger).toHaveLength(1);
            expect(onServer().orders).toHaveLength(1);
            expect(onPage(clean)).toEqual(onServer());
          } else expect(onServer()).toEqual(before);
          clean.close();
          line.put = line.patch = (send) => send();
          const server = onServer();
          const seen: (ReturnType<typeof onPage> & { name?: string })[] = [];
          for (const _ of [1, 2])
            await reopened(id, async (page) => {
              seen.push({
                name: page.campaign.getState().campaign?.name,
                ...onPage(page),
              });
              if (status(page).dirty && seen.at(-1)?.name !== 'Window one')
                await page.save();
            });
          expect(seen).toContainEqual({ name: 'Window one', ...edited });
          expect(onServer()).toEqual(server);
        });
      },
    );

    it.each([1, 2])(
      'keeps a new edit if an older page saves after %i interrupted deliveries',
      async (attempts) => {
        const { line, saves, id, page: order } = await keptOrder();
        line.put = line.patch = busy;
        for (let i = 0; i < attempts; i++)
          await deliverDueUnits(campaignStore().getState);
        const old = saves.at(-1)!;
        crash();
        await reopened(id, async (second) => {
          await second.campaign
            .getState()
            .updateCampaign({ name: 'Second page work' });
          await deliverDueUnits(second.campaign.getState);
        });
        expect((await old.send()).status).toBe(200);
        expect(onServer()).toEqual({ ...order, units: ['due-1'] });
        await reopened(id, async (third) => {
          expect(third.campaign.getState().campaign?.name).toBe(
            'Second page work',
          );
          expect(status(third).dirty).toBe(true);
          expect(onPage(third)).toEqual(order);
          line.put = line.patch = (send) => send();
          await deliverDueUnits(third.campaign.getState);
          expect(status(third).dirty).toBe(false);
          expect(onServer()).toEqual({ ...order, units: ['due-1'] });
          expect(row().body.name).toBe('Second page work');
        });
      },
    );

    it('keeps the order when an unreadable list of older saves proves nothing', async () => {
      const { line, id, page: order } = await keptOrder();
      const finish = await startDelivery(line);
      crash();
      const copy = JSON.parse(aside(id)!);
      const stored = JSON.parse(copy.campaign);
      stored.state.pendingWrite.earlier = {};
      localStorage.setItem(
        `unsaved-campaign-${id}`,
        JSON.stringify({ ...copy, campaign: JSON.stringify(stored) }),
      );
      await reopened(id, async (page) => {
        expect(onPage(page)).toEqual(order);
        expect(status(page).dirty).toBe(true);
        await expectSavedOnce(page, line, order);
      });
      await finish();
    });

    it('keeps the order through a failed retry and two more page closes', async () => {
      const { line, id, page: order } = await keptOrder();
      crash();
      const ends: (() => Promise<void>)[] = [];
      for (const _ of [1, 2])
        await reopened(id, async (page) => {
          expect(onPage(page)).toEqual(order);
          line.put = busy;
          expect((await page.save()).status).toBe('error');
          expect(onPage(page)).toEqual(order);
          ends.push(await startDelivery(line, () => page.campaign));
        });
      await reopened(id, (page) => expectSavedOnce(page, line, order));
      for (const end of ends) await end();
    });

    it.each([
      ['the order', 0],
      ['the delivery', 1],
    ])(
      'takes no save of its own for another writer when %s lands before the page opens',
      async (_name, which) => {
        const { line, id, saves, page: order } = await keptOrder();
        const finish = await startDelivery(line);
        crash();
        expect((await saves[which]!.send()).status).toBe(200);
        const stored = onServer();
        const { version } = row();
        await reopened(id, async (page) => {
          expect(aside(id)).toBeNull();
          if (which === 1) {
            // This save holds the order and the edit too: nothing is owed.
            expect(stored).toEqual({ ...order, units: ['due-1'] });
            expect(onPage(page)).toEqual(stored);
            expect(page.campaign.getState().campaign?.name).toBe('Edit');
            expect(status(page)).toEqual({
              dirty: false,
              saveState: 'saved',
              baseVersion: version,
            });
            return;
          }
          expect(onPage(page)).toEqual(order);
          expect(status(page)).toMatchObject({
            dirty: true,
            baseVersion: version,
          });
          await expectSavedOnce(page, line, order);
        });
        await finish();
      },
    );

    it.each(['saves', 'delivers', 'crashes'])(
      'has no conflict when the delivery lands after the next page opened, which then %s',
      async (next) => {
        const { line, id, saves, page: order } = await keptOrder();
        const finish = await startDelivery(line);
        crash();
        await reopened(id, async (page) => {
          expect((await saves[1]!.send()).status).toBe(200);
          line.put = line.patch = (send) => send();
          if (next === 'delivers') {
            await deliverDueUnits(page.campaign.getState);
            expect(onPage(page)).toEqual({ ...order, units: ['due-1'] });
            expect(onServer()).toEqual(onPage(page));
            expect(status(page).dirty).toBe(false);
          }
          if (next === 'saves') await expectSavedOnce(page, line, order);
        });
        if (next === 'crashes')
          await reopened(id, async (page) => {
            expect(status(page)).toMatchObject({ dirty: true });
            await expectSavedOnce(page, line, order);
          });
        await finish();
      },
    );

    it('shows a conflict with a newer save of another writer, not only that save', async () => {
      const { line, id, saves, page: order } = await keptOrder();
      const finish = await startDelivery(line);
      crash();
      storeNewerRow();
      const newer = row();
      await reopened(id, async (page) => {
        expect(onPage(page)).toEqual(order);
        expect(status(page)).toMatchObject({
          dirty: true,
          saveState: 'conflict',
        });
        for (const { send } of saves) expect((await send()).status).toBe(409);
        expect((await page.save()).status).toBe('conflict');
        expect(row()).toEqual(newer);
        await page.persistence.getState().resolveConflictTakeServer();
        expect(onPage(page)).toEqual(onServer());
        expect(onServer().orders).toEqual([]);
      });
      await finish();
    });

    it('does not take the delivery for stored on the word of another server', async () => {
      const { line, id, saves, page: order } = await keptOrder();
      const finish = await startDelivery(line);
      crash();
      expect((await saves[1]!.send()).status).toBe(200);
      const answer = jest.mocked(global.fetch).getMockImplementation()!;
      jest
        .mocked(global.fetch)
        .mockImplementation(async (url, init) =>
          init?.method || !String(url).endsWith(id)
            ? answer(url, init)
            : reply(200, { ...row(), instanceId: 'other' }),
        );
      await reopened(id, async (page) => {
        expect(onPage(page)).toEqual(order);
        expect(status(page)).toMatchObject({
          dirty: true,
          saveState: 'conflict',
        });
      });
      await finish();
    });

    it('keeps an order whose own save was refused', async () => {
      await campaignWithDueUnit(false);
      const { id } = live();
      const link = connect({
        put: () => {
          void rename('Edit');
          return badRequest();
        },
      });
      expect((await trades.order()).reason).toMatch(/was kept/);
      const order = onPage();
      expect(order.orders).toHaveLength(1);
      link.line.put = busy;
      const finish = await startDelivery(link.line);
      crash();
      await reopened(id, async (page) => {
        expect(onPage(page)).toEqual(order);
        await expectSavedOnce(page, link.line, order);
      });
      await finish();
    });

    it('takes back only a refused delivery and leaves no second copy', async () => {
      const { line, id, page: order } = await keptOrder();
      line.put = badRequest;
      await deliverDueUnits(campaignStore().getState);
      expect(onPage()).toEqual(order);
      expect(persistence().dirty).toBe(true);
      expect(aside(id)).toBeNull();
      crash();
      await reopened(id, (page) => expectSavedOnce(page, line, order));
    });

    it('leaves no second copy once the delivery is saved or kept', async () => {
      const { line, id, page: order } = await keptOrder();
      await (
        await startDelivery(line)
      )();
      expect(aside(id)).not.toBeNull();
      await rename('Edit');
      expect(aside(id)).toBeNull();
      line.put = line.patch = (send) => send();
      expect((await persistence().saveCampaign()).status).toBe('saved');
      expect(onServer()).toEqual({ ...order, units: ['due-1'] });
      expect(aside(id)).toBeNull();
    });

    it.each([false, true])(
      'keeps the order while another campaign is open; delivery stored: %s',
      async (stored) => {
        const { line, id, saves, page: order } = await keptOrder();
        const finish = await startDelivery(line);
        persistence().reset();
        campaignStore().getState().createCampaign('Other', 'mercenary');
        await finish();
        if (stored) expect((await saves[1]!.send()).status).toBe(200);
        expect(await persistence().loadCampaign(id)).toBe(true);
        expect(onPage()).toEqual({ ...order, units: stored ? ['due-1'] : [] });
        expect(persistence()).toMatchObject({ dirty: !stored });
        expect(aside(id)).toBeNull();
      },
    );

    it('refuses the delivery when the order has no room beside it', async () => {
      const { line, id, saves, page: order } = await keptOrder();
      const full = rejectStorageWrites(`unsaved-campaign-${id}`);
      const sent = saves.length;
      try {
        await deliverDueUnits(campaignStore().getState);
      } finally {
        full.mockRestore();
      }
      expect(saves).toHaveLength(sent);
      expect(onPage()).toEqual(order);
      crash();
      await reopened(id, (page) => expectSavedOnce(page, line, order));
    });

    it('leaves an order that no edit kept to the server, unless its campaign was read again', async () => {
      const prepare = () => campaignWithDueUnit(false);
      const { line, page: order } = await undecidedOrder(false, prepare);
      const { id } = live();
      // The page that delivers has always just read its campaign.
      expect(await persistence().loadCampaign(id)).toBe(true);
      const finish = await startDelivery(line);
      crash();
      await reopened(id, async (page) => {
        expect(onPage(page)).toEqual(order);
      });
      await finish();

      installCampaignPersistenceWiring();
      line.put = line.patch = (send) => send();
      resetCampaignStore();
      persistence().reset();
      localStorage.clear();
      const alone = await undecidedOrder(false, prepare);
      crash();
      expect(alone.page.orders).toHaveLength(1);
      await reopened(live().id, async (page) => {
        expect(onPage(page)).toEqual(onServer());
        expect(onServer().orders).toEqual([]);
        expect(status(page).dirty).toBe(false);
      });
    });
  });

  it('still shows an undecided trade as unsaved after its campaign is read again', async () => {
    const { line, arrive, page } = await undecidedOrder(false);
    expect(await persistence().loadCampaign(live().id)).toBe(true);
    expect(onPage()).toEqual(page);
    expect(persistence().dirty).toBe(true);
    line.patch = (send) => send();
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(new Set(await arrive())).toEqual(new Set([422]));
    expect(onPage().orders).toEqual([]);
    await expectSettled(onServer());
  });

  it('gives way to a newer row, which no save of the trade can replace', async () => {
    const { line, saves, spent, arrive } = await undecidedOrder(false);
    const settled = spent.length;
    storeNewerRow();
    line.patch = () => {
      throw new Error('nothing to settle');
    };
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(live().name).toBe('Elsewhere');
    expect(spent).toHaveLength(settled);
    expect(saves).toHaveLength(2);
    expect(await arrive()).toEqual([409, 409]);
    expect(onServer().ledger).toEqual([]);
    await expectSettled(onServer());
  });

  it('is no concern of the campaign opened next', async () => {
    const { line, spent, arrive } = await undecidedOrder(false);
    const first = live().id;
    const settled = spent.length;
    _resetCampaignHostRegistry();
    resetCampaignStore();
    persistence().reset();
    jest.mocked(global.fetch).mockImplementation(route);
    await savedCampaign(true);
    const before = onServer();
    const next = connect({ put: busy });
    expect(await rename('Edit')).toMatchObject({ committed: false });
    expect(next.spent).toEqual([]);
    expect(spent).toHaveLength(settled);
    expect(live().name).toBe('Trades');
    await expectSettled(before);
    // The first one opens as the server has it, whatever arrived since.
    _resetCampaignHostRegistry();
    line.put = (send) => send();
    expect(await arrive()).toHaveLength(1);
    expect(await persistence().loadCampaign(first)).toBe(true);
    expect(live().id).toBe(first);
    expect(onPage()).toEqual(onServer());
  });

  /** The host's clock left a day without its work, which gives the pilot XP. */
  async function owingDay(host: boolean) {
    await savedCampaign(host);
    campaignStore().setState({
      campaign: { ...live(), owedDayWork: ['3025-01-01T00:00:00.000Z'] },
    });
    roster().addPilot({ pilotId: 'p1', pilotName: 'Ace', xp: 0 } as never);
    getDayPipeline().register({
      id: 'late-trade-xp',
      phase: DayPhase.PERSONNEL,
      displayName: 'XP',
      process(campaign) {
        const { applyPilotPatches, pilots } = roster();
        applyPilotPatches(new Map([['p1', { xp: pilots[0]!.xp + 10 }]]));
        return { campaign, events: [] };
      },
    });
    expect((await persistence().saveCampaign()).status).toBe('saved');
  }

  const dayOnPage = () => ({
    owed: live().owedDayWork?.length ?? 0,
    xp: roster().pilots.map(({ xp }) => xp),
  });
  const dayOnServer = () => ({
    owed: row().body.owedDayWork?.length ?? 0,
    xp: row().body.rosterProjection?.pilots.map(({ xp }) => xp),
  });
  const OWED = { owed: 1, xp: [0] };
  const WORKED = { owed: 0, xp: [10] };
  /** The day's work costs the pilot's salary. */
  const afterDay = (page: ReturnType<typeof onPage>) => ({
    ...page,
    balance: page.balance - 50,
    ledger: [...page.ledger, 'tx-salary-3025-01-01T00:00:00.000Z'],
  });
  // The pilots' own records are not loaded here.
  const advance = async () => campaignStore().getState().advanceDay(true);

  describe('and a day that is owed', () => {
    afterEach(() => getDayPipeline().unregister('late-trade-xp'));

    it.each([
      ['no answer', 'lands late', lost],
      ['no answer', 'never lands', lost],
      ['a 503', 'lands late', busy],
      ['a 503', 'was stored', busy],
      ['a 400', 'lands late', badRequest],
    ])(
      'takes back only the day after %s; the order %s',
      async (_name, order, fail) => {
        const stored = order === 'was stored';
        const { line, saves, page } = await undecidedOrder(stored, owingDay);
        const sent = saves.length;
        line.put = fail;
        expect(await advance()).toBeNull();
        expect(saves).toHaveLength(sent + 1);
        expect(onPage()).toEqual(page);
        expect(dayOnPage()).toEqual(OWED);
        expect(persistence()).toMatchObject({
          dirty: true,
          saveState: 'error',
        });

        line.put = (send) => send();
        if (order === 'lands late')
          expect((await saves[0]!.send()).status).toBe(200);
        // A newer row refuses the first try, and is then what the day is done on.
        if (order !== 'never lands') expect(await advance()).toBeNull();
        expect(onPage()).toEqual(page);
        expect(await advance()).not.toBeNull();
        expect(dayOnPage()).toEqual(WORKED);
        expect(dayOnServer()).toEqual(WORKED);
        await expectSettled(afterDay(page));
      },
    );

    it('rules out the save of the day with those of the order', async () => {
      const { line, saves, spent, arrive } = await undecidedOrder(
        false,
        owingDay,
      );
      expect(await advance()).toBeNull();
      line.patch = (send) => send();
      expect(await rename('Edit')).toMatchObject({ committed: false });
      expect(spent.at(-1)).toEqual(saves.map(({ id }) => id));
      expect(new Set(await arrive())).toEqual(new Set([422]));
      expect(onPage().orders).toEqual([]);
      expect(dayOnPage()).toEqual(OWED);
      await expectSettled(onServer());
    });

    it('takes back an edit made meanwhile, and does not send the day with it', async () => {
      const { line, saves, page } = await undecidedOrder(false, owingDay);
      const sent = saves.length;
      let edit: ReturnType<typeof rename> | undefined;
      line.put = async () => {
        edit = rename('Meanwhile');
        await drainRequests();
        return busy();
      };
      expect(await advance()).toBeNull();
      expect(await edit).toMatchObject({ committed: false });
      expect(saves).toHaveLength(sent + 1);
      expect(live().name).toBe('Trades');
      expect(onPage()).toEqual(page);
      expect(dayOnPage()).toEqual(OWED);
      line.put = (send) => send();
      expect(await advance()).not.toBeNull();
      expect(dayOnServer()).toEqual(WORKED);
      await expectSettled(afterDay(page));
    });

    it('keeps what another writer gave a pilot meanwhile', async () => {
      const { line, page } = await undecidedOrder(false, owingDay);
      line.patch = (send) => send();
      const wounded = [{ ...roster().pilots[0]!, xp: 10, wounds: 1 }];
      line.put = () => {
        roster().replacePilotsForCampaign(live().id, wounded);
        return busy();
      };
      expect(await advance()).toBeNull();
      expect(roster().pilots).toEqual(wounded);
      expect(onPage()).toEqual(page);
    });

    it('is not sent by the retry of an order that is still being checked', async () => {
      await owingDay(true);
      let day: ReturnType<typeof advance> | undefined;
      const { saves, arrive } = connect({
        put: (send) => {
          if (saves.length > 2) return send();
          day ??= advance();
          return lost();
        },
      });
      expect((await trades.order()).applied).toBe(true);
      expect(await day).toBeNull();
      expect(dayOnPage()).toEqual(OWED);
      expect(dayOnServer()).toEqual(OWED);
      expect(await arrive()).toEqual([409, 409, 200]);
      const page = onPage();
      expect(page.ledger).toHaveLength(1);
      expect(await advance()).not.toBeNull();
      expect(dayOnServer()).toEqual(WORKED);
      await expectSettled(afterDay(page));
    });
  });

  it('saves an undecided order before an ordinary day', async () => {
    const { line, saves, page } = await undecidedOrder(false);
    const day = live().currentDate.getTime();
    expect(await advance()).toBeNull();
    expect(onPage()).toEqual(page);
    line.put = (send) => send();
    const sent = saves.length;
    expect(await advance()).not.toBeNull();
    expect(saves).toHaveLength(sent + 2);
    expect(live().currentDate.getTime()).toBeGreaterThan(day);
    expect((await saves[0]!.send()).status).toBe(409);
    expect(onServer().ledger.filter((id) => /order/.test(id))).toHaveLength(1);
    await expectSettled(onServer());
  });

  describe('that was kept for a later edit', () => {
    it.each([
      ['its own save was refused', 1],
      ['its own save was ruled out', 2],
    ])(
      'cannot charge it once the save of that edit is lost: %s',
      async (_name, own) => {
        await savedCampaign(true);
        const before = onServer();
        let edit: ReturnType<typeof rename> | undefined;
        const { saves, spent, arrive } = connect({
          put: () => {
            if (own === 1) edit ??= rename('Edit');
            if (saves.length > own) return lost();
            return saves.length === own ? badRequest() : lost();
          },
          patch: async (send) => {
            const answer = await send();
            edit ??= rename('Edit');
            return answer;
          },
        });
        const placed = await trades.order();
        expect(placed.reason).toMatch(/was kept/);
        expect(await edit).toMatchObject({ committed: false });
        expect(saves).toHaveLength(own + 1);
        expect(spent.at(-1)).toEqual([...new Set(saves.map(({ id }) => id))]);
        expect(new Set(await arrive())).toEqual(new Set([422]));
        await expectSettled(before);
      },
    );

    it('stays on the page while the server does not rule that save out', async () => {
      await savedCampaign(true);
      let edit: ReturnType<typeof rename> | undefined;
      const { line, saves } = connect({
        put: () => {
          edit ??= rename('Edit');
          return saves.length === 1 ? badRequest() : lost();
        },
        patch: busy,
      });
      expect((await trades.order()).reason).toMatch(/was kept/);
      expect(await edit).toMatchObject({ committed: false });
      expect(onPage().orders).toHaveLength(1);
      expect(persistence().dirty).toBe(true);
      expect((await saves[1]!.send()).status).toBe(200);
      expect(onServer().orders).toEqual(onPage().orders);
      line.put = (send) => send();
      expect(await rename('Next')).toMatchObject({ committed: false });
      expect(onServer().ledger).toHaveLength(1);
      await expectSettled(onServer());
    });
  });
});
