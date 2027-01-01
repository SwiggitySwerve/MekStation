/**
 * Which launches the dashboard may ask for: those of the campaign the page
 * holds. Real stores, the real campaign, head and launch routes, and SQLite.
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { useCampaignLaunchHead } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.hooks';
import { resolveDashboardLaunchForces } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.launch';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { send } from './campaignRouteFetch.test-helpers';
import { resetWorld } from './fastForwardTestSupport';

const originalFetch = global.fetch;
const persistence = () => useCampaignPersistenceStore.getState();
const campaigns = () => useCampaignStore().getState();

beforeEach(() => {
  resetWorld();
  localStorage.clear();
  persistence().reset();
  initializeInProcessApiDatabase();
  const api = createInProcessApiFetch();
  global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    /^\/api\/campaigns\/[^/]+$/.test(String(input))
      ? send(String(input), init)
      : api(input, init)) as typeof fetch;
});

afterEach(() => {
  persistence().reset();
  resetWorld();
  global.fetch = originalFetch;
});

/** A saved campaign on an open dashboard that has read its head. */
async function openDashboard() {
  const id = campaigns().createCampaign('Launch Head', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  expect((await persistence().saveCampaign()).status).toBe('saved');
  const { result } = renderHook(() => useCampaignLaunchHead(id));
  await waitFor(() => expect(result.current?.kind).toBe('head'));
  const launch = () =>
    resolveDashboardLaunchForces({
      campaignId: id,
      missionId: 'mission-1',
      launchHead: result.current,
    });
  expect(await launch()).toBeUndefined();
  return { id, launch };
}

/** Another device saves the campaign; nothing tells this page. */
async function saveElsewhere(id: string) {
  const url = `/api/campaigns/${id}`;
  const row = (await (await send(url)).json()) as SerializedCampaign;
  const answer = await send(url, {
    method: 'PUT',
    headers: { 'X-MekStation-Lifecycle-Rules': '3' },
    body: JSON.stringify({
      baseVersion: row.version,
      envelope: {
        ...row,
        version: row.version + 1,
        body: { ...row.body, description: 'By another device' },
      },
    }),
  });
  expect(answer.status).toBe(200);
}

it('launches after the page saved a change of its own', async () => {
  const { launch } = await openDashboard();
  await act(async () => {
    void campaigns().updateCampaign({ description: 'By this page' });
    expect((await persistence().saveCampaign()).status).toBe('saved');
  });
  await waitFor(async () => expect(await launch()).toBeUndefined());
});

it('refuses while another device has saved, until the page has that save', async () => {
  const { id, launch } = await openDashboard();
  await act(() => saveElsewhere(id));
  expect(await launch()).toMatchObject({
    kind: 'refused',
    code: 'STALE_REVISION',
  });
  await act(async () => {
    expect(await persistence().resyncToServer()).toBe(true);
  });
  expect(campaigns().campaign?.description).toBe('By another device');
  await waitFor(async () => expect(await launch()).toBeUndefined());
});
