/** Two independent windows share browser storage and use the real SQLite campaign route. */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import { resetDayWorld } from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import {
  channels,
  FakeChannel,
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { sellParts } from '@/stores/campaign/partSaleActions';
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

import { send } from './campaignRouteFetch.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const originalFetch = global.fetch;
const originalChannel = global.BroadcastChannel;
const START = 5_000_000;
const part = {
  partName: 'Medium Laser',
  quantity: 1,
  availability: AvailabilityRating.C,
  isConsumable: false,
};
const order = () => saveTrade(() => addAcquisitionRequest(part));
const current = () => useCampaignStore().getState().campaign!;
const save = () => useCampaignPersistenceStore.getState();

beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  resetDayWorld();
  localStorage.clear();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
});

afterEach(() => {
  resetDayWorld();
  channels.clear();
  jest.clearAllTimers();
  jest.useRealTimers();
  localStorage.clear();
  global.fetch = originalFetch;
  global.BroadcastChannel = originalChannel;
});

async function savedCampaign(role: 'solo' | 'host', broadcast = false) {
  if (broadcast)
    global.BroadcastChannel = FakeChannel as unknown as typeof BroadcastChannel;
  const store = useCampaignStore();
  const id = store.getState().createCampaign('Trade', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  save().initializeCreatedCampaign(id);
  const campaign = {
    ...current(),
    finances: { transactions: [], balance: new Money(START) },
    personnelMarket: SAMPLE_CANDIDATES,
    partsInventory: [
      {
        inventoryId: 'parts-1',
        partId: 'ppc',
        partName: 'PPC',
        quantity: 2,
        source: 'manual' as const,
        acquiredAt: '3025-01-01T00:00:00.000Z',
      },
    ],
    ...(role === 'host' && {
      coopSession: createHostCoopSession('ROOM12', 'match-trade'),
    }),
  };
  store.setState({ campaign });
  installCampaignPersistenceWiring();
  expect((await save().saveCampaign()).status).toBe('saved');
  return id;
}

async function server(id: string) {
  const result = await send(`/api/campaigns/${id}`);
  return ((await result.json()) as SerializedCampaign).body;
}

/** Hold A's first PUT before it returns. No uncommitted data is in SQLite. */
function holdFirstPut(outcome: 'refused' | 'stored') {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writes = 0;
  global.fetch = (async (path: string, init?: RequestInit) => {
    if (init?.method !== 'PUT' || ++writes > 1) return send(path, init);
    const response =
      outcome === 'stored'
        ? await send(path, init)
        : reply(503, { error: 'Unavailable' });
    started.resolve();
    await release.promise;
    return response;
  }) as typeof fetch;
  return {
    started: started.promise,
    release: release.resolve,
    writes: () => writes,
  };
}

describe.each(['solo', 'host'] as const)(
  '%s trade in another window',
  (role) => {
    it('bills only the single retry after the first order is refused', async () => {
      const id = await savedCampaign(role);
      const held = holdFirstPut('refused');
      const first = order();
      await Promise.race([held.started, first]);
      expect(held.writes()).toBe(1);
      const refusedId = current().shoppingList!.items[0]!.id;
      const pricePaid = current().finances.balance.amount;
      const other = openWindow();
      try {
        await other.open(id);
        held.release();
        expect((await first).applied).toBe(false);
        expect((await server(id)).finances.balance).toBe(START);
        const retry = await other.trade.saveTrade(() =>
          other.command.addAcquisitionRequest(part),
        );
        expect(retry.applied).toBe(true);
        const row = await server(id);
        expect(row.finances.balance).toBe(pricePaid);
        expect(row.finances.transactions).toHaveLength(1);
        expect(row.shoppingList?.items).toHaveLength(1);
        expect(row.shoppingList?.items[0]?.id).not.toBe(refusedId);
        expect(held.writes()).toBe(2);
      } finally {
        held.release();
        await first;
        other.close();
      }
    });

    it('cannot submit the refused order during the next automatic save', async () => {
      const id = await savedCampaign(role, true);
      const held = holdFirstPut('refused');
      const first = order();
      await Promise.race([held.started, first]);
      const other = openWindow();
      try {
        await other.open(id);
        const loaded = other.campaign.getState().campaign!;
        const dirty = other.persistence.getState().dirty;
        held.release();
        expect((await first).applied).toBe(false);
        await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS + 1);
        const row = await server(id);
        expect(row.finances.balance).toBe(START);
        expect(row.shoppingList?.items ?? []).toHaveLength(0);
        expect(loaded.finances.balance.amount).toBe(START);
        expect(dirty).toBe(false);
      } finally {
        held.release();
        await first;
        other.close();
      }
    });

    it('reads a committed order exactly once even before the first window gets its answer', async () => {
      const id = await savedCampaign(role);
      const held = holdFirstPut('stored');
      const first = order();
      await Promise.race([held.started, first]);
      const other = openWindow();
      try {
        await other.open(id);
        const loaded = other.campaign.getState().campaign!;
        expect(loaded.shoppingList?.items).toHaveLength(1);
        expect(loaded.finances.balance.amount).toBe(
          current().finances.balance.amount,
        );
        expect(other.persistence.getState().dirty).toBe(false);
        held.release();
        expect((await first).applied).toBe(true);
        await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS + 1);
        expect(held.writes()).toBe(1);
        expect((await server(id)).finances.transactions).toHaveLength(1);
      } finally {
        held.release();
        await first;
        other.close();
      }
    });
  },
);

it('does not attach a provisional hire to another window’s next edit', async () => {
  const id = await savedCampaign('solo');
  const held = holdFirstPut('refused');
  const first = hireFromMarket(SAMPLE_CANDIDATES[0].id);
  await Promise.race([held.started, first]);
  expect(held.writes()).toBe(1);
  expect(useCampaignRosterStore.getState().pilots).toHaveLength(1);
  const other = openWindow();
  try {
    expect(other.roster.getState().pilots).toHaveLength(0);
    await other.open(id);
    held.release();
    expect((await first).applied).toBe(false);
    other.rename('Next edit');
    expect((await other.save()).status).toBe('saved');
    const row = await server(id);
    expect(row.name).toBe('Next edit');
    expect(row.rosterProjection?.pilots ?? []).toHaveLength(0);
    expect(row.finances.balance).toBe(START);
  } finally {
    held.release();
    await first;
    other.close();
  }
});

it('keeps a refused sale out of the other window’s inventory and balance', async () => {
  const id = await savedCampaign('solo');
  const held = holdFirstPut('refused');
  const first = sellParts('ppc', 1);
  await Promise.race([held.started, first]);
  expect(held.writes()).toBe(1);
  expect(current().partsInventory?.[0]?.quantity).toBe(1);
  const other = openWindow();
  try {
    await other.open(id);
    held.release();
    expect((await first).applied).toBe(false);
    other.rename('Next edit');
    expect((await other.save()).status).toBe('saved');
    const row = await server(id);
    expect(row.name).toBe('Next edit');
    expect(row.partsInventory?.[0]?.quantity).toBe(2);
    expect(row.finances.balance).toBe(START);
  } finally {
    held.release();
    await first;
    other.close();
  }
});

it.each(['campaign', 'roster'])(
  'keeps a genuine later %s edit with its payment across a reload',
  async (where) => {
    const id = await savedCampaign('solo');
    const held = holdFirstPut('refused');
    const first = hireFromMarket(SAMPLE_CANDIDATES[0].id);
    await Promise.race([held.started, first]);
    expect(held.writes()).toBe(1);
    if (where === 'campaign') {
      void useCampaignStore().getState().updateCampaign({ name: 'Later work' });
    } else {
      useCampaignRosterStore.setState(({ pilots }) => ({
        pilots: pilots.map((pilot) => ({ ...pilot, xp: 1 })),
      }));
    }
    const during = openWindow();
    try {
      await during.open(id);
      expect(during.campaign.getState().campaign?.finances.balance.amount).toBe(
        START,
      );
      expect(during.roster.getState().pilots).toHaveLength(0);
    } finally {
      during.close();
      held.release();
      await first;
    }
    expect(await first).toMatchObject({
      applied: false,
      reason: expect.stringMatching(/kept/),
    });
    expect((await server(id)).finances.balance).toBe(START);
    const other = openWindow();
    try {
      await other.open(id);
      expect(other.persistence.getState().dirty).toBe(true);
      expect(
        other.campaign.getState().campaign?.finances.transactions,
      ).toHaveLength(1);
      expect(other.roster.getState().pilots).toHaveLength(1);
      if (where === 'campaign')
        expect(other.campaign.getState().campaign?.name).toBe('Later work');
      else expect(other.roster.getState().pilots[0]?.xp).toBe(1);
    } finally {
      other.close();
    }
  },
);
