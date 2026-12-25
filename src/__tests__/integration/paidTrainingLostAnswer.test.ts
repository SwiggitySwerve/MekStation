/**
 * Training paid with C-bills, when the answer to its save is lost: the stores,
 * the save route and SQLite are the real ones.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import campaignHandler from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { trainForMoney } from '@/stores/campaign/campaignTrainingActions';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { Money } from '@/types/campaign/Money';
import { PilotType } from '@/types/pilot';

import { skipPauses } from './storeApi.test-helpers';

const START = 5_000_000;
const PRICE = 2_000_000;
const persistence = () => useCampaignPersistenceStore.getState();
const live = () => campaignStore().getState().campaign!;
const originalFetch = global.fetch;

async function send(url: string, init?: RequestInit): Promise<Response> {
  const [, id] = /^\/api\/campaigns\/([^/]+)$/.exec(url) ?? [];
  if (!id)
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(id) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await campaignHandler(req, res);
  const status = res._getStatusCode();
  const body = res._getJSONData() as unknown;
  return { ok: status < 300, status, json: async () => body } as Response;
}

let pilotId: string;
const pilot = () => getPilotRepository().getById(pilotId)!;

beforeEach(async () => {
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  useCampaignRosterStore.getState().reset();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
  pilotId = getPilotRepository().create({
    identity: { name: 'Mara Voss' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
    startingXp: 1000,
  }).id!;
  const id = campaignStore().getState().createCampaign('Training', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  persistence().initializeCreatedCampaign(id);
  campaignStore()
    .getState()
    .updateCampaign({
      finances: { transactions: [], balance: new Money(START) },
      options: { ...live().options, trainingCostsMoney: true },
    });
  expect((await persistence().saveCampaign()).status).toBe('saved');
});

afterEach(() => {
  jest.restoreAllMocks();
  persistence().reset();
  resetCampaignStore();
  resetSQLiteService();
  global.fetch = originalFetch;
});

it.each([
  ['was stored', true],
  ['never arrived', false],
])('takes one price for one step when the save %s', async (_what, stored) => {
  skipPauses();
  let cuts = 2;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (cuts === 0) return send(url, init);
    if (cuts-- === 2 && stored) await send(url, init);
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  expect(await trainForMoney(pilot(), 'gunnery')).toEqual({ applied: true });

  expect(pilot().skills.gunnery).toBe(3);
  expect(live().finances.balance.amount).toBe(START - PRICE);
  expect(live().finances.transactions).toHaveLength(1);
  // The page and the server agree, so the campaign can still be saved.
  const xp = pilot().career?.xp;
  expect(xp).toBeLessThan(1000);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  expect(pilot()).toMatchObject({ skills: { gunnery: 3 }, career: { xp } });
});

it('gives the money back when the server refuses the step', async () => {
  getPilotRepository().update(pilotId, { skills: { gunnery: 3, piloting: 5 } });
  const known = { ...pilot(), skills: { gunnery: 4, piloting: 5 } };

  expect((await trainForMoney(known, 'gunnery')).applied).toBe(false);
  expect(live().finances.balance.amount).toBe(START);
  expect(pilot().skills.gunnery).toBe(3);
});
