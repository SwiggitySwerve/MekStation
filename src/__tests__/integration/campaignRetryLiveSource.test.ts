/**
 * The automatic retry of a trade whose answer was lost, against the real save
 * route and SQLite: the server must know the retry as the save it already has.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { CAMPAIGN_WRITE_ID_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import { savedRefitCheck } from '@/lib/campaign/refit/savedRefitCheck';
import campaignHandler from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { addAcquisitionRequest } from '@/stores/campaign/campaignCommandActions';
import { saveTrade } from '@/stores/campaign/saveTrade';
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
import { Money } from '@/types/campaign/Money';

import { skipPauses } from './storeApi.test-helpers';

jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));
jest.mock('@/lib/campaign/refit/savedRefitCheck', () => ({
  savedRefitCheck: jest.fn(),
}));

const START = 5_000_000;
const decide = jest.mocked(savedRefitCheck);
const page = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
const originalFetch = global.fetch;

/** The route's own answer with its headers, which carry the proof of a save. */
async function route(url: string, init?: RequestInit): Promise<Response> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(url.split('/').pop()!) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await campaignHandler(req, res);
  const status = res._getStatusCode();
  const body = res._getJSONData() as unknown;
  return {
    ok: status < 300,
    status,
    headers: new Headers(res._getHeaders() as Record<string, string>),
    json: async () => body,
  } as Response;
}

const row = async () =>
  (await (
    await route(`/api/campaigns/${live().id}`)
  ).json()) as SerializedCampaign;

const order = () =>
  saveTrade(() =>
    addAcquisitionRequest({
      partName: 'Medium Laser',
      quantity: 1,
      availability: AvailabilityRating.C,
      isConsumable: false,
    }),
  );

/** Every PUT that left the page; `answer` decides what comes back. */
function watch(
  answer: (nth: number, send: () => Promise<Response>) => Promise<Response>,
) {
  skipPauses();
  const puts: { id: string | null; json: string }[] = [];
  let connected = false;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') {
      // The proof read of the first save is lost along with its answer.
      if (!connected && puts.length === 1) throw new TypeError('lost');
      return route(url, init);
    }
    puts.push({
      id: new Headers(init.headers).get(CAMPAIGN_WRITE_ID_HEADER),
      json: String(init.body),
    });
    connected = puts.length > 1;
    return answer(puts.length, () => route(url, init));
  }) as typeof fetch;
  return puts;
}

function expectPaidOnce({ body }: SerializedCampaign): void {
  const paid = body.finances.transactions;
  expect(paid).toHaveLength(1);
  expect(body.finances.balance).toBeLessThan(START);
  expect(body.shoppingList?.items).toHaveLength(1);
  expect(live().finances.balance.amount).toBe(body.finances.balance);
  expect(live().shoppingList?.items).toHaveLength(1);
  expect(page()).toMatchObject({ saveState: 'saved', dirty: false });
}

beforeEach(async () => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  useCampaignRosterStore.getState().reset();
  localStorage.clear();
  decide.mockReset().mockResolvedValue(undefined);
  global.fetch = route as typeof fetch;
  const id = campaignStore().getState().createCampaign('Trades', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  page().initializeCreatedCampaign(id);
  void campaignStore()
    .getState()
    .updateCampaign({
      finances: { transactions: [], balance: new Money(START) },
    } as Partial<ICampaign>);
  expect((await page().saveCampaign()).status).toBe('saved');
  decide.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  page().reset();
  resetCampaignStore();
  resetSQLiteService();
  global.fetch = originalFetch;
});

it('shares the decision the first save is still waiting for', async () => {
  const held = Promise.withResolvers<undefined>();
  decide.mockReturnValueOnce(held.promise);
  let first!: Promise<Response>;
  const puts = watch(async (nth, send) => {
    if (nth > 1) {
      const answer = send();
      // Let the copy reach the server before the first save is decided.
      setTimeout(() => held.resolve(undefined), 50);
      return answer;
    }
    first = send();
    throw new TypeError('Failed to fetch');
  });
  const { version } = await row();
  expect((await order()).applied).toBe(true);
  expect((await first).status).toBe(200);
  expect(puts).toHaveLength(2);
  expect(puts[1]).toEqual(puts[0]);
  expect(decide).toHaveBeenCalledTimes(1);
  const stored = await row();
  expect(stored.version).toBe(version + 1);
  expectPaidOnce(stored);
});

it('knows its own trade when another change follows it before the retry', async () => {
  const puts = watch(async (nth, send) => {
    const answer = await send();
    if (nth > 1) return answer;
    const stored = (await answer.json()) as SerializedCampaign;
    const later = {
      envelope: {
        ...stored,
        version: stored.version + 1,
        body: { ...stored.body, name: 'Changed elsewhere' },
      },
      baseVersion: stored.version,
    };
    const other = await route(`/api/campaigns/${stored.campaignId}`, {
      method: 'PUT',
      body: JSON.stringify(later),
    });
    expect(other.status).toBe(200);
    throw new TypeError('Failed to fetch');
  });
  const { version } = await row();
  expect(await order()).toMatchObject({ applied: true });
  expect(puts).toHaveLength(2);
  const stored = await row();
  expect(stored.version).toBe(version + 2);
  expect(live().name).toBe('Changed elsewhere');
  expectPaidOnce(stored);
});
