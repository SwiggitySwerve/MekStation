/**
 * A campaign that a later version saved, opened and saved again by this one:
 * what this version does not know stays in the save, for the day the player
 * goes back to the later version. The stores, the route and SQLite are real.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import campaignHandler from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

const persistence = () => useCampaignPersistenceStore.getState();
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

const later = { 'Gunnery/Later': 6 };

beforeEach(() => {
  resetSQLiteService();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  persistence().reset();
  useCampaignRosterStore.getState().reset();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = send as typeof fetch;
});

afterEach(() => {
  persistence().reset();
  resetCampaignStore();
  resetSQLiteService();
  global.fetch = originalFetch;
});

it('keeps a person’s field and an option it does not know', async () => {
  const id = campaignStore().getState().createCampaign('Later', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  persistence().initializeCreatedCampaign(id);
  const live = () => campaignStore().getState().campaign!;
  const person: ICampaignRosterEntry = {
    pilotId: 'mara',
    pilotName: 'Mara Voss',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
  };
  useCampaignRosterStore.setState({
    pilots: [{ ...person, laterField: later } as ICampaignRosterEntry],
  });
  campaignStore()
    .getState()
    .updateCampaign({
      options: { ...live().options, ...{ laterOption: true } },
    });
  expect((await persistence().saveCampaign()).status).toBe('saved');

  persistence().reset();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  expect(await persistence().loadCampaign(id)).toBe(true);
  useCampaignRosterStore
    .getState()
    .applyPilotPatches(new Map([['mara', { xp: 5 }]]));
  persistence().markDirty();
  expect((await persistence().saveCampaign()).status).toBe('saved');

  const { body } = (await (await send(`/api/campaigns/${id}`)).json()) as {
    body: { options: object; rosterProjection: { pilots: object[] } };
  };
  expect(body.options).toMatchObject({ laterOption: true });
  expect(body.rosterProjection.pilots).toEqual([
    expect.objectContaining({ xp: 5, laterField: later }),
  ]);
});
