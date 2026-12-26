/** A battle's own address opens the battle's campaign, whichever was open. */
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';

import { uninstallCampaignPersistenceWiring } from '../campaignPersistenceWiring';
import { openCampaignForBattle } from '../openCampaignForBattle';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

const usual = global.fetch;
const calls: string[] = [];
let saveStatus = 200;

const record = (id: string) =>
  buildSerializedCampaign({ ...buildPopulatedCampaign(), id }, 'device', 4, {
    campaignId: id,
    units: [],
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });

beforeEach(async () => {
  saveStatus = 200;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const id = String(url).split('/').at(-1) ?? '';
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${id}`);
    const status = method === 'PUT' ? saveStatus : 200;
    return {
      ok: status === 200,
      status,
      headers: new Headers(),
      json: async () => record(id),
    } as Response;
  }) as unknown as typeof fetch;
  await useCampaignPersistenceStore.getState().loadCampaign('first');
  calls.length = 0;
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  resetCampaignStore();
  localStorage.clear();
  global.fetch = usual;
});

const openId = () => useCampaignStore().getState().campaign?.id;

it('reads nothing for the campaign that is open', async () => {
  expect(await openCampaignForBattle('first')).toBe(true);
  expect(calls).toEqual([]);
});

it('reads another campaign once for everybody who asks', async () => {
  const answers = await Promise.all([
    openCampaignForBattle('second'),
    openCampaignForBattle('second'),
  ]);
  expect(answers).toEqual([true, true]);
  expect(calls.filter((call) => call === 'GET second')).toHaveLength(1);
  expect(openId()).toBe('second');
  expect(useCampaignRosterStore.getState().campaignId).toBe('second');
});

it.each([200, 422])(
  'sends the unsaved work of the open campaign first (answer %i)',
  async (status) => {
    saveStatus = status;
    useCampaignPersistenceStore.getState().markDirty();
    expect(await openCampaignForBattle('second')).toBe(true);
    const read = calls.indexOf('GET second');
    expect(calls.indexOf('PUT first')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('PUT first')).toBeLessThan(read);
    expect(calls).not.toContain('PUT second');
    expect(openId()).toBe('second');
  },
);
