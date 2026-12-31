/**
 * Hiring, a part's order and its refund, and a refit, when the answer to the
 * save of the trade is lost: the stores, the save route and SQLite are the real
 * ones. Whatever the player is told, the page and the server must hold the same
 * trade afterwards, paid once, and the campaign must still take saves.
 */
import type { IRefitWork } from '@/lib/campaign/refit/refitWork';
import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { STANDARD_50_TON_CONFIGURATION } from '@/lib/campaign/refit/__tests__/standardConfiguration.test-helpers';
import { orderRefund } from '@/lib/campaign/repair/orderPayment';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository, resetPilotService } from '@/services/pilots';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import {
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import {
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  addAcquisitionRequest,
  removeAcquisitionRequest,
} from '@/stores/campaign/campaignCommandActions';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import {
  cancelCampaignRefitOrder,
  commitRefitOrder,
} from '@/stores/campaign/campaignRefitActions';
import { sellParts } from '@/stores/campaign/partSaleActions';
import { hireFromMarket, saveTrade } from '@/stores/campaign/saveTrade';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { Money } from '@/types/campaign/Money';
import { RefitClass } from '@/types/campaign/Refit';

import atlas from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { send } from './campaignRouteFetch.test-helpers';
import { skipPauses } from './storeApi.test-helpers';

jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));

const START = 5_000_000;
const UNIT = 'roster-atlas';
const persistence = () => useCampaignPersistenceStore.getState();
const roster = () => useCampaignRosterStore.getState();
const live = () => campaignStore().getState().campaign!;
const change = (updates: Partial<ICampaign>) =>
  void campaignStore().getState().updateCampaign(updates);
const originalFetch = global.fetch;

beforeEach(async () => {
  jest.mocked(toast).mockClear();
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  roster().reset();
  localStorage.clear();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
  jest
    .spyOn(customUnitApiService, 'getVersion')
    .mockImplementation(async (id, version) => {
      const saved = getVersionRepository().getVersion(id, version);
      return saved
        ? {
            version: saved.version,
            savedAt: saved.savedAt,
            notes: null,
            revertSource: null,
            data: { ...JSON.parse(saved.data), id },
          }
        : null;
    });
  const id = campaignStore().getState().createCampaign('Trades', 'mercenary');
  roster().initRoster(id);
  roster().addUnit({
    unitId: UNIT,
    unitRef: atlas.id,
    unitSource: 'canonical',
    unitName: 'Atlas AS7-D',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  const forces = campaignStore().getState().getForcesStore()!;
  forces.getState().updateForce(live().rootForceId, { unitIds: [UNIT] });
  persistence().initializeCreatedCampaign(id);
  change({
    forces: new Map(forces.getState().forces),
    finances: { transactions: [], balance: new Money(START) },
    personnelMarket: SAMPLE_CANDIDATES,
  } as Partial<ICampaign>);
  // As in the app: every change of the campaign arms the automatic save.
  installCampaignPersistenceWiring();
  expect((await persistence().saveCampaign()).status).toBe('saved');
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  jest.restoreAllMocks();
  persistence().reset();
  resetCampaignStore();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
  global.fetch = originalFetch;
});

type Answer = 'arrives' | 'is lost, stored' | 'is lost, not stored';

/** Check the first response outside fetch, where the retry cannot swallow a failed assertion. */
async function withAnswer(
  answer: Answer,
  act: () => Promise<ICommandActionResult>,
  meanwhile?: () => void,
): Promise<ICommandActionResult> {
  skipPauses();
  let first = true;
  let status: number | undefined;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT' || !first) return send(url, init);
    first = false;
    const response =
      answer === 'is lost, not stored' ? undefined : await send(url, init);
    status = response?.status;
    meanwhile?.();
    if (answer === 'arrives') return response;
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  const result = await act();
  expect(first).toBe(false);
  expect(status).toBe(answer === 'is lost, not stored' ? undefined : 200);
  return result;
}

async function serverBody(): Promise<SerializedCampaign['body']> {
  const response = await send(`/api/campaigns/${live().id}`);
  return ((await response.json()) as SerializedCampaign).body;
}

type Held = Pick<ICampaign, 'shoppingList' | 'refitOrders'> & {
  readonly finances: { readonly transactions: readonly { id: string }[] };
};

const holdings = (
  { finances, shoppingList, refitOrders = [] }: Held,
  balance: number,
  pilots: readonly { pilotName: string }[] = [],
) => ({
  balance,
  ledger: finances.transactions.map(({ id }) => id),
  orders: (shoppingList?.items ?? []).map(({ id }) => id),
  refits: refitOrders.map(({ status }) => status),
  pilots: pilots.map(({ pilotName }) => pilotName),
});

const onPage = () =>
  holdings(live(), live().finances.balance.amount, roster().pilots);

async function onServer() {
  const body = await serverBody();
  return holdings(body, body.finances.balance, body.rosterProjection?.pilots);
}

const order = (quantity = 1) =>
  saveTrade(() =>
    addAcquisitionRequest({
      partName: 'Medium Laser',
      quantity,
      availability: AvailabilityRating.C,
      isConsumable: false,
    }),
  );

function saveRefitDesign() {
  const { data } = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'AS7-D Refit',
    data: {
      ...atlas,
      id: 'editor-tab',
      armor: {
        ...atlas.armor,
        allocation: { ...atlas.armor.allocation, LEFT_ARM: 30 },
      },
    },
  });
  return {
    unitRef: data!.id,
    sourceVersion: data!.version!,
    chassis: 'Atlas',
    variant: 'AS7-D Refit',
  };
}

const refit = (
  parts: IRefitWork['parts'] = [{ partId: 'ppc', value: 200_000 }],
  design = saveRefitDesign,
) =>
  commitRefitOrder({
    unitId: UNIT,
    work: {
      refitClass: RefitClass.C,
      reasons: [],
      hours: 20,
      parts,
      systems: [],
      toStores: [],
      technology: {},
    },
    targetConfiguration: {
      ...STANDARD_50_TON_CONFIGURATION,
      tonnage: 100,
      engineRating: 300,
      totalArmorPoints: 300,
    },
    saveDesign: async () => design(),
  });

async function hostCampaign() {
  campaignStore().setState({
    campaign: {
      ...live(),
      coopSession: createHostCoopSession('ROOM12', 'match-refit'),
    },
  });
  expect((await persistence().saveCampaign()).status).toBe('saved');
}

it('takes a host order back in full when the first answer is a 400', async () => {
  await hostCampaign();
  const before = onPage();
  const original = await serverBody();
  const refusal = jest.fn(async () => reply(400, { error: 'Bad request.' }));
  global.fetch = refusal as typeof fetch;
  const result = await order();
  expect(result).toMatchObject({
    applied: false,
    reason: expect.stringContaining('400'),
  });
  expect(refusal).toHaveBeenCalledTimes(1);
  expect(onPage()).toEqual(before);
  expect(await serverBody()).toEqual(original);
  global.fetch = send as typeof fetch;
  await campaignStore().getState().updateCampaign({ name: 'After refusal' });
  expect((await serverBody()).name).toBe('After refusal');
  expect(await onServer()).toEqual(before);
});

it('keeps a stored host order if its answer is lost and a later request fails', async () => {
  await hostCampaign();
  skipPauses();
  let storedStatus = 0;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return send(url, init);
    if (storedStatus) return reply(400, { error: 'Bad request.' });
    storedStatus = (await send(url, init)).status;
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  const placed = await order();
  expect(storedStatus).toBe(200);
  expect(placed.reason).toMatch(/may already have stored/i);
  expect((await onServer()).orders).toHaveLength(1);
  expect(onPage()).toEqual(await onServer());
  global.fetch = send as typeof fetch;
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(onPage()).toEqual(await onServer());
});

it.each(['place', 'cancel'])(
  'keeps a co-op host and server in agreement after a lost refit reply (%s)',
  async (action) => {
    await hostCampaign();
    if (action === 'cancel') expect((await refit()).applied).toBe(true);
    const before = await onServer();

    const result = await withAnswer('is lost, stored', () =>
      action === 'place'
        ? refit()
        : cancelCampaignRefitOrder(live().id, live().refitOrders![0].id),
    );
    const stored = await onServer();
    expect(stored.refits).toHaveLength(1);
    expect(stored.ledger).toHaveLength(action === 'place' ? 1 : 2);
    if (action === 'cancel') {
      expect(stored.refits).toEqual(['cancelled']);
      expect(stored.balance).toBeGreaterThan(before.balance);
    } else expect(stored.balance).toBeLessThan(before.balance);
    expect({ page: onPage(), applied: result.applied }).toEqual({
      page: stored,
      applied: true,
    });
    await campaignStore().getState().updateCampaign({ name: 'After refit' });
    expect((await serverBody()).name).toBe('After refit');
    expect(await onServer()).toEqual(stored);
  },
);

it.each(['a solo campaign', 'a co-op host'])(
  'pays back all four of an order, one a cancelled refit, on one day (%s)',
  async (who) => {
    if (who === 'a co-op host') await hostCampaign();
    expect((await order(4)).applied).toBe(true);
    const items = () => live().shoppingList!.items;
    const [bought] = items();
    expect(onPage().balance).toBe(START - bought.price!);
    // What the search of a day does to the order.
    change({
      shoppingList: {
        items: [
          {
            ...bought,
            status: 'in_transit',
            deliveryDate: '3199-01-01T00:00:00.000Z',
          },
        ],
      },
    });
    const design = saveRefitDesign();
    const { partId, partName: name } = bought;
    const laser = { partId, value: 1, stock: { partId, name, quantity: 1 } };
    for (const left of [3, 2, 1, 0]) {
      expect(await refit([laser], () => design)).toMatchObject({
        applied: true,
      });
      const { id: refitId } = live().refitOrders!.at(-1)!;
      const held = items().find(({ refitOrderId }) => refitOrderId)!;
      expect(held).toMatchObject({ refitOrderId: refitId, quantity: 1 });
      expect(await cancelCampaignRefitOrder(live().id, refitId)).toMatchObject({
        applied: true,
      });
      expect(await saveTrade(() => removeAcquisitionRequest(held.id))).toEqual({
        applied: true,
      });
      const sum = (of: 'quantity' | 'price') =>
        items().reduce((total, one) => total + one[of]!, 0);
      expect(sum('quantity')).toBe(left);
      // The campaign's share of what the cancelled ones cost.
      const paidBack = orderRefund(live(), bought.price! - sum('price'));
      expect(onPage().balance).toBe(START - bought.price! + paidBack);
      expect(await onServer()).toEqual(onPage());
    }
    expect(onPage().orders).toEqual([]);
    // The payment and four refunds.
    expect(new Set(onPage().ledger).size).toBe(5);
  },
);

const nothing = async (): Promise<void> => undefined;

/** Each trade with what has to be there first, and its entry in the ledger. */
const trades: [
  string,
  { ready: () => Promise<void>; trade: () => Promise<ICommandActionResult> },
  string,
][] = [
  [
    'a hire',
    { ready: nothing, trade: () => hireFromMarket(SAMPLE_CANDIDATES[0].id) },
    'tx-hire-',
  ],
  ['a part order', { ready: nothing, trade: () => order() }, 'tx-order-req-'],
  [
    'a cancelled part order',
    {
      ready: async () => {
        expect((await order()).applied).toBe(true);
      },
      trade: () => {
        const [{ id }] = live().shoppingList!.items;
        return saveTrade(() => removeAcquisitionRequest(id));
      },
    },
    'tx-refund-req-',
  ],
  ['a refit', { ready: nothing, trade: () => refit() }, 'tx-order-refit-'],
];

describe.each(trades)('%s', (_name, { ready, trade }, entry) => {
  const made = ({ ledger }: { ledger: string[] }) =>
    ledger.filter((id) => id.startsWith(entry)).length;

  it.each<Answer>(['arrives', 'is lost, not stored', 'is lost, stored'])(
    'leaves page and server with the same trade when the answer %s',
    async (answer) => {
      await ready();
      const { applied } = await withAnswer(answer, trade);
      // The next thing the player does has to be saved too.
      change({ name: 'Later Work' });
      const later = await persistence().saveCampaign();

      const server = await onServer();
      expect({ later: later.status, page: onPage() }).toEqual({
        later: 'saved',
        page: server,
      });
      expect((await serverBody()).name).toBe('Later Work');
      expect(applied).toBe(true);
      expect(made(server)).toBe(1);
    },
  );

  it.each<Answer>(['arrives', 'is lost, stored'])(
    'can be saved by the next page when the answer %s',
    async (answer) => {
      await ready();
      expect((await withAnswer(answer, trade)).applied).toBe(true);
      const { id } = live();
      uninstallCampaignPersistenceWiring();

      const page = openWindow();
      try {
        await page.open(id);
        page.rename('Later Work');
        expect(await page.save()).toMatchObject({ status: 'saved' });
        expect(page.campaign.getState().campaign!.finances.balance.amount).toBe(
          (await onServer()).balance,
        );
      } finally {
        page.close();
      }
    },
  );
});

it.each<Answer>(['arrives', 'is lost, stored', 'is lost, not stored'])(
  'does not call an order failed that the page keeps and pays: the answer %s',
  async (answer) => {
    // Something else changes before the answer is there or known to be lost.
    const { applied, reason } = await withAnswer(answer, order, () =>
      change({ name: 'Meanwhile' }),
    );
    expect((await persistence().saveCampaign()).status).toBe('saved');

    const { orders, balance } = await onServer();
    expect(orders).toHaveLength(1);
    expect(balance).toBeLessThan(START);
    // Told "Failed to fetch", the player orders again and pays twice.
    expect({ applied, reason }).toEqual({ applied: true });
  },
);

it('gives a hire back whole or not at all when a pilot changed meanwhile', async () => {
  const result = await withAnswer(
    'is lost, not stored',
    () => hireFromMarket(SAMPLE_CANDIDATES[0].id),
    () =>
      useCampaignRosterStore.setState({
        pilots: roster().pilots.map((pilot) => ({ ...pilot, xp: 1 })),
      }),
  );

  expect(result.applied).toBe(true);
  expect((await persistence().saveCampaign()).status).toBe('saved');

  const { ledger, pilots } = await onServer();
  expect(pilots).toHaveLength(1);
  expect(ledger).toHaveLength(1);
});

const refusedSave = () =>
  reply(403, {
    kind: 'refused',
    code: 'FORBIDDEN',
    error: 'Refused.',
  });

it.each(['lost reply', 'refusal'])(
  'does not confirm a lost order by saving the other window’s copy (%s)',
  async (answer) => {
    skipPauses();
    const url = `/api/campaigns/${live().id}`;
    const base = (await (await send(url)).json()) as SerializedCampaign;
    const sent = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let puts = 0;
    global.fetch = (async (path: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && ++puts === 1) {
        sent.resolve();
        await release.promise;
        if (answer === 'refusal') return refusedSave();
        throw new TypeError('Failed to fetch');
      }
      return send(path, init);
    }) as typeof fetch;

    const placed = order();
    await Promise.race([sent.promise, placed]);
    try {
      expect(puts).toBe(1);
      expect(onPage().orders).toHaveLength(1);
      const other = {
        ...base,
        version: base.version + 1,
        originDeviceId: 'another-device',
        body: { ...base.body, name: 'Different window' },
      };
      const response = await send(url, {
        method: 'PUT',
        body: JSON.stringify({ baseVersion: base.version, envelope: other }),
      });
      expect(response.status).toBe(200);
      expect(await persistence().loadCampaign(live().id)).toBe(false);
      expect(persistence().saveState).toBe('conflict');
      expect(await persistence().resolveConflictTakeServer()).toBe(true);
    } finally {
      release.resolve();
      await placed;
    }

    expect((await placed).applied).toBe(false);
    expect(puts).toBe(1);
    expect(persistence()).toMatchObject({
      baseVersion: base.version + 1,
      saveState: 'saved',
      dirty: false,
    });
    expect(live().name).toBe('Different window');
    expect(onPage()).toEqual(await onServer());
    expect(onPage().orders).toEqual([]);
    expect(onPage().ledger).toEqual([]);
    expect(onPage().balance).toBe(START);
  },
);

it('keeps one payment and reports uncertainty until the server answers', async () => {
  skipPauses();
  const checking = Promise.withResolvers<void>();
  const reconnect = Promise.withResolvers<void>();
  let puts = 0;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts++;
      if (puts === 1) {
        await send(url, init);
        throw new TypeError('Failed to fetch');
      }
      if (puts === 2) return reply(503, {});
      checking.resolve();
      await reconnect.promise;
    }
    return send(url, init);
  }) as typeof fetch;
  const placed = order();
  await Promise.race([checking.promise, placed]);
  try {
    expect(onPage().orders).toHaveLength(1);
    expect(onPage().ledger).toHaveLength(1);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'warning',
        message: expect.stringMatching(/checking|confirm/i),
      }),
    );
  } finally {
    reconnect.resolve();
    await placed;
  }
  expect((await placed).applied).toBe(true);
  expect(onPage()).toEqual(await onServer());
  expect(onPage().ledger).toHaveLength(1);
});

it.each([true, false])(
  'only undoes an unanswered order when a later refusal and a read prove it missing (readable: %s)',
  async (readable) => {
    skipPauses();
    let first = true;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        if (first) {
          first = false;
          throw new TypeError('Failed to fetch');
        }
        return refusedSave();
      }
      if (!readable) throw new TypeError('Failed to fetch');
      return send(url, init);
    }) as typeof fetch;
    const result = await order();
    expect(result.applied).toBe(false);
    if (readable) {
      expect(result.reason).toBe('Refused.');
      expect(onPage()).toEqual(await onServer());
    } else {
      expect(result.reason).toMatch(/may already have stored/i);
      expect(persistence().dirty).toBe(true);
      expect(onPage().orders).toHaveLength(1);
      expect(onPage().ledger).toHaveLength(1);
    }
  },
);

it('keeps a changed recruit and the payment together even after an explicit refusal', async () => {
  global.fetch = (async () => {
    useCampaignRosterStore.setState({
      pilots: roster().pilots.map((pilot) => ({ ...pilot, xp: 1 })),
    });
    return refusedSave();
  }) as typeof fetch;
  const result = await hireFromMarket(SAMPLE_CANDIDATES[0].id);
  expect(result.applied).toBe(false);
  expect(result.reason).toMatch(/was kept/);
  expect(roster().pilots[0].xp).toBe(1);
  expect(onPage().ledger).toHaveLength(1);
  expect(persistence().dirty).toBe(true);
});

async function createOtherCampaign() {
  const other = createCampaign('Other', 'mercenary');
  const created = await send(`/api/campaigns/${other.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      envelope: buildSerializedCampaign(other, 'another-device', 1),
      baseVersion: 0,
    }),
  });
  expect(created.status).toBe(200);
  return other;
}

it.each(['refusal', 'follow-up read'])(
  'leaves a second campaign alone when the first trade is still awaiting a %s',
  async (waitFor) => {
    skipPauses();
    const other = await createOtherCampaign();
    const original = live().id;
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const writes: string[] = [];
    let reads = 0;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        writes.push(url);
        if (writes.length === 1) throw new TypeError('Failed to fetch');
        if (waitFor === 'refusal') {
          held.resolve();
          await release.promise;
        }
        return refusedSave();
      }
      if (url === `/api/campaigns/${original}`) {
        reads++;
        held.resolve();
        await release.promise;
      }
      return send(url, init);
    }) as typeof fetch;

    const placed = order();
    await Promise.race([held.promise, placed]);
    try {
      await persistence().loadCampaign(other.id);
      expect(live().id).toBe(other.id);
      change({ name: 'Second campaign' });
    } finally {
      release.resolve();
      await placed;
    }
    expect((await placed).reason).toMatch(/campaign you left/i);
    expect(writes).toEqual(Array(2).fill(`/api/campaigns/${original}`));
    expect(reads).toBe(waitFor === 'refusal' ? 0 : 1);
    expect(live().name).toBe('Second campaign');
    expect(onPage().orders).toEqual([]);
    expect(onPage().ledger).toEqual([]);
    expect(persistence().dirty).toBe(true);
    global.fetch = send as typeof fetch;
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect((await serverBody()).name).toBe('Second campaign');
  },
);

it('logs a confirmed late hire only on the original campaign', async () => {
  const original = live().id;
  const other = await createOtherCampaign();
  const sent = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  global.fetch = (async (url: string, init?: RequestInit) => {
    const response = await send(url, init);
    if (init?.method === 'PUT') {
      sent.resolve();
      await release.promise;
    }
    return response;
  }) as typeof fetch;
  const hired = hireFromMarket(SAMPLE_CANDIDATES[0].id);
  await sent.promise;
  try {
    await persistence().loadCampaign(other.id);
  } finally {
    release.resolve();
    await hired;
  }
  expect((await hired).applied).toBe(true);
  expect(live().id).toBe(other.id);
  expect(
    campaignStore()
      .getState()
      .activityLog.filter((entry) => entry.category === 'personnel'),
  ).toMatchObject([{ campaignId: original, payload: { event: 'hired' } }]);
  expect(onPage().pilots).toEqual([]);
});

/** These hold already; a repair must leave them so. */
describe('beside the fault', () => {
  it('sells a part once when the answer is lost: that step asks on', async () => {
    change({
      partsInventory: [{ partId: 'ppc', name: 'PPC', quantity: 2 }],
    } as unknown as Partial<ICampaign>);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(
      await withAnswer('is lost, stored', () => sellParts('ppc', 1)),
    ).toEqual({ applied: true });
    change({ name: 'Later Work' });

    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(onPage()).toEqual(await onServer());
    expect(onPage().ledger).toHaveLength(1);
  });

  it('orders nothing when the save before the order loses its answer', async () => {
    change({ name: 'Edited First' });
    expect((await withAnswer('is lost, stored', order)).applied).toBe(false);

    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect((await serverBody()).name).toBe('Edited First');
    expect(onPage()).toEqual(await onServer());
    expect(onPage().orders).toEqual([]);
  });
});

it.each([false, true])(
  'starts only one of two orders in the same turn (unsaved edit: %s)',
  async (edited) => {
    if (edited) change({ name: 'Edited first' });
    const replies = await Promise.all([order(), order()]);
    expect(replies.filter(({ applied }) => applied)).toHaveLength(1);
    expect(onPage().orders).toHaveLength(1);
    expect(onPage()).toEqual(await onServer());
    if (edited) expect((await serverBody()).name).toBe('Edited first');
  },
);

it('keeps a refused order out of a host save that only refreshes the time', async () => {
  await hostCampaign();
  const before = onPage();
  const { saveCampaign } = campaignStore().getState();
  let queued: ReturnType<typeof saveCampaign> | undefined;
  let writes = 0;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && ++writes === 1) {
      queued = saveCampaign();
      return reply(400, { error: 'Bad request.' });
    }
    return send(url, init);
  }) as typeof fetch;
  expect((await order()).applied).toBe(false);
  expect(await queued).toMatchObject({ committed: true });
  expect(onPage()).toEqual(before);
  expect(await onServer()).toEqual(before);
});

it('leaves another campaign alone when a refused rename checks the first campaign’s order', async () => {
  await hostCampaign();
  skipPauses();
  const original = live().id;
  const other = await createOtherCampaign();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const { updateCampaign } = campaignStore().getState();
  let edit: ReturnType<typeof updateCampaign> | undefined;
  let writes = 0;
  let reading = false;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      if (++writes === 1) {
        await send(url, init);
        edit = updateCampaign({ name: 'Later edit' });
        throw new TypeError('Failed to fetch');
      }
      if (writes === 2) return reply(400, { error: 'Bad request.' });
    }
    if (url === '/api/campaigns/' + original) {
      reading = true;
      held.resolve();
      await release.promise;
    }
    return send(url, init);
  }) as typeof fetch;
  const first = order();
  await Promise.race([held.promise, first]);
  try {
    expect(reading).toBe(true);
    expect(writes).toBe(2);
    await persistence().loadCampaign(other.id);
    expect(live().id).toBe(other.id);
    change({ name: 'Second campaign' });
  } finally {
    release.resolve();
    await first;
    await edit;
  }
  expect(live().id).toBe(other.id);
  expect(live().name).toBe('Second campaign');
  expect(onPage().orders).toEqual([]);
  expect(onPage().ledger).toEqual([]);
  expect(persistence().dirty).toBe(true);
});

it('never runs a deferred save on a campaign opened in the meantime', async () => {
  const other = await createOtherCampaign();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let saves = 0;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && ++saves === 1) {
      held.resolve();
      await release.promise;
      return reply(400, { error: 'Bad request.' });
    }
    return send(url, init);
  }) as typeof fetch;
  const first = order();
  await Promise.race([held.promise, first]);
  const deferred = persistence().saveCampaign();
  try {
    expect(saves).toBe(1);
    await persistence().loadCampaign(other.id);
    change({ name: 'Other only' });
  } finally {
    release.resolve();
    await first;
  }
  expect((await deferred).status).toBe('error');
  expect(saves).toBe(1);
  expect(live().name).toBe('Other only');
  expect(persistence().dirty).toBe(true);
});

describe('while a trade is waiting for its save', () => {
  async function expectNoTrade(before: ReturnType<typeof onPage>) {
    expect(onPage()).toEqual(before);
    expect(await onServer()).toEqual(before);
    expect((await persistence().saveCampaign()).status).toBe('saved');
    expect(await onServer()).toEqual(before);
  }

  it.each(['solo', 'host'])(
    'keeps a refused order out of the queued %s save',
    async (role) => {
      if (role === 'host') await hostCampaign();
      const before = onPage();
      const { saveCampaign } = persistence();
      let queued: ReturnType<typeof saveCampaign> | undefined;
      let writes = 0;
      global.fetch = (async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT' && ++writes === 1) {
          queued = saveCampaign();
          return reply(400, { error: 'Bad request.' });
        }
        return send(url, init);
      }) as typeof fetch;
      const placed = await order();
      const saved = await queued;
      expect(placed.applied).toBe(false);
      expect(saved?.status).toBe('saved');
      await expectNoTrade(before);
    },
  );

  it.each([false, true])(
    'a hire cannot save a refused order (lost first reply: %s)',
    async (lost) => {
      skipPauses();
      const before = onPage();
      let hiring: ReturnType<typeof hireFromMarket> | undefined;
      let writes = 0;
      global.fetch = (async (url: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          writes++;
          if (lost && writes === 1) throw new TypeError('Failed to fetch');
          if (writes === (lost ? 2 : 1)) {
            hiring = hireFromMarket(SAMPLE_CANDIDATES[0].id);
            return reply(400, { error: 'Bad request.' });
          }
        }
        return send(url, init);
      }) as typeof fetch;
      const placed = await order();
      const hired = await hiring;
      expect(placed.applied).toBe(false);
      expect(hired?.applied).toBe(false);
      await expectNoTrade(before);
    },
  );

  it('does not submit a refused order from a second order after rollback', async () => {
    skipPauses();
    const before = onPage();
    const release = Promise.withResolvers<void>();
    let second: ReturnType<typeof order> | undefined;
    let writes = 0;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        writes++;
        if (writes === 1) throw new TypeError('Failed to fetch');
        if (writes === 2) {
          second = order();
          return reply(400, { error: 'Bad request.' });
        }
        // An unsafe pre-save might already have packed the first order.
        if (writes === 3) await release.promise;
      }
      return send(url, init);
    }) as typeof fetch;
    const first = await order().finally(release.resolve);
    const other = await second;
    expect(first.applied).toBe(false);
    expect(other?.applied).toBe(false);
    await expectNoTrade(before);
  });
});
