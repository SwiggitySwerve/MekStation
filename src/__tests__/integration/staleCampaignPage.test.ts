/**
 * An open page while another device saves the same campaign. A page that heard
 * of the save reads it and goes on from there. One that did not may neither
 * save over it nor launch from its old copy. Real stores, the real campaign,
 * adoption, change, head and launch routes, and SQLite.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { act, renderHook, waitFor } from '@testing-library/react';
import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { useCampaignLaunchHead } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.hooks';
import { resolveDashboardLaunchForces } from '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.launch';
import { syncLaunchedMission } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.checkpoint';
import campaignRoute from '@/pages/api/campaigns/[id]';
import adoptRoute from '@/pages/api/campaigns/[id]/adopt';
import changesRoute from '@/pages/api/campaigns/[id]/changes';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createMission } from '@/types/campaign/Mission';

import { resetWorld } from './fastForwardTestSupport';

const originalFetch = global.fetch;
const saves = () => useCampaignPersistenceStore.getState();
const campaigns = () => useCampaignStore().getState();
const notes = () => campaigns().campaign?.description;

/** What does not reach the page. */
const lost = { news: false, row: false };
/** Holds the page's own saves or head reads back until it is opened. */
let holdPut: Promise<void> | undefined;
let holdHead: Promise<void> | undefined;
const puts: { baseVersion: number; status: number }[] = [];
let newsAsked = 0;
let newsHeard = 0;
let rowsRead = 0;
let rowsRefused = 0;

/** One request to a real route. An aborted one closes, as a socket does. */
async function ask(
  route: NextApiHandler,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>(
    {
      method: (init.method ?? 'GET') as RequestMethod,
      query: {
        ...Object.fromEntries(searchParams),
        id: decodeURIComponent(pathname.split('/')[3]),
      },
      headers: Object.fromEntries(new Headers(init.headers)),
      body: init.body ? (JSON.parse(String(init.body)) as Body) : undefined,
    },
    { eventEmitter: EventEmitter },
  );
  const aborted = new Promise<never>((_resolve, reject) =>
    init.signal?.addEventListener('abort', () => {
      res.emit('close');
      reject(new DOMException('Aborted', 'AbortError'));
    }),
  );
  await Promise.race([route(req, res), aborted]);
  const status = res._getStatusCode();
  const text = String(res._getData());
  return {
    ok: status < 300,
    status,
    headers: new Headers(res._getHeaders() as Record<string, string>),
    json: async () => JSON.parse(text) as unknown,
  } as Response;
}

const failed = () => Promise.reject(new TypeError('Failed to fetch'));

function pageFetch(api: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/changes?')) {
      newsAsked += 1;
      if (lost.news) return failed();
      const answer = await ask(changesRoute, url, init);
      if (answer.status === 200) newsHeard += 1;
      return answer;
    }
    if (url.endsWith('/adopt')) return ask(adoptRoute, url, init);
    if (url.endsWith('/head')) await holdHead;
    if (!/^\/api\/campaigns\/[^/]+$/.test(url)) return api(input, init);
    if (init?.method !== 'PUT') {
      if (lost.row) {
        rowsRefused += 1;
        return failed();
      }
      rowsRead += 1;
      return ask(campaignRoute, url, init);
    }
    await holdPut;
    const answer = await ask(campaignRoute, url, init);
    const { baseVersion } = JSON.parse(String(init.body)) as {
      baseVersion: number;
    };
    puts.push({ baseVersion, status: answer.status });
    return answer;
  }) as typeof fetch;
}

beforeEach(() => {
  resetWorld();
  localStorage.clear();
  saves().reset();
  Object.assign(lost, { news: false, row: false });
  holdPut = holdHead = undefined;
  puts.length = 0;
  newsAsked = newsHeard = rowsRead = rowsRefused = 0;
  initializeInProcessApiDatabase();
  global.fetch = pageFetch(createInProcessApiFetch());
  installCampaignPersistenceWiring();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  saves().reset();
  resetWorld();
  global.fetch = originalFetch;
});

/** Seeds a campaign as the browser specs do: created here, then adopted. */
async function openAdopted(): Promise<string> {
  const id = campaigns().createCampaign('Two Devices', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  useCampaignStore().setState({ rehydratedCampaignId: id });
  // The server does not have it.
  expect(await saves().loadCampaign(id)).toBe(false);
  expect(saves().legacyUnadopted).toBe(true);
  expect(await saves().adoptLegacyCampaign()).toBe(true);
  await waitFor(() => expect(newsAsked).toBeGreaterThan(0));
  expect(saves()).toMatchObject({ baseVersion: 1, dirty: false });
  puts.length = 0;
  return id;
}

const headers = lifecycleRulesRequestHeaders();

async function row(id: string): Promise<SerializedCampaign> {
  const answer = await ask(campaignRoute, `/api/campaigns/${id}`, { headers });
  return (await answer.json()) as SerializedCampaign;
}

/** Another device saves. Its request does not pass through this page. */
async function saveElsewhere(id: string): Promise<SerializedCampaign> {
  const before = await row(id);
  const answer = await ask(campaignRoute, `/api/campaigns/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      baseVersion: before.version,
      envelope: {
        ...before,
        version: before.version + 1,
        body: { ...before.body, description: 'By another device' },
      },
    }),
  });
  expect(answer.status).toBe(200);
  return row(id);
}

const rename = () => void campaigns().updateCampaign({ name: 'By this page' });

/** The news has come, and the page had time to act on it. */
async function heard(): Promise<void> {
  await waitFor(() => expect(newsHeard).toBe(1));
  await new Promise((resolve) => setTimeout(resolve, 100));
}

function gate() {
  let open = (): void => undefined;
  const closed = new Promise<void>((resolve) => (open = resolve));
  return { closed, open: () => open() };
}

describe('a save after another device saved', () => {
  it('goes on top of it once this page has read it', async () => {
    const id = await openAdopted();
    const theirs = await saveElsewhere(id);
    await waitFor(() => expect(notes()).toBe('By another device'));
    expect(puts).toEqual([]);
    rename();
    expect((await saves().saveCampaign()).status).toBe('saved');
    expect(puts).toEqual([{ baseVersion: theirs.version, status: 200 }]);
    expect(await row(id)).toMatchObject({
      version: theirs.version + 1,
      body: { name: 'By this page', description: 'By another device' },
    });
  });

  it('is refused when the news was lost, and changes nothing there', async () => {
    lost.news = true;
    const id = await openAdopted();
    const theirs = await saveElsewhere(id);
    rename();
    expect((await saves().saveCampaign()).status).toBe('conflict');
    expect(puts).toEqual([{ baseVersion: 1, status: 409 }]);
    expect(await row(id)).toEqual(theirs);
    expect(campaigns().campaign).toMatchObject({ name: 'By this page' });
    expect(saves()).toMatchObject({ saveState: 'conflict', dirty: true });
  });

  it('is refused when its own edit came first, and the news reads nothing over it', async () => {
    const id = await openAdopted();
    const held = gate();
    holdPut = held.closed;
    rename();
    const saving = saves().saveCampaign();
    const theirs = await saveElsewhere(id);
    await heard();
    expect(campaigns().campaign).toMatchObject({ name: 'By this page' });
    expect(notes()).not.toBe('By another device');
    held.open();
    expect((await saving).status).toBe('conflict');
    expect(puts).toEqual([{ baseVersion: 1, status: 409 }]);
    expect(await row(id)).toEqual(theirs);
  });

  it('does not read it over an edit that waits to be saved', async () => {
    const id = await openAdopted();
    rename();
    rowsRead = 0;
    const theirs = await saveElsewhere(id);
    await heard();
    expect(rowsRead).toBe(0);
    expect(campaigns().campaign).toMatchObject({ name: 'By this page' });
    expect(saves()).toMatchObject({ baseVersion: 1, dirty: true });
    expect((await saves().saveCampaign()).status).toBe('conflict');
    expect(await row(id)).toEqual(theirs);
  });
});

describe('a launch after another device saved', () => {
  async function dashboard() {
    const id = await openAdopted();
    const { result } = renderHook(() => useCampaignLaunchHead(id));
    await waitFor(() => expect(result.current?.kind).toBe('head'));
    const ask = () =>
      resolveDashboardLaunchForces({
        campaignId: id,
        missionId: 'mission-1',
        launchHead: result.current,
      });
    expect(await ask()).toBeUndefined();
    return { id, ask, head: () => result.current };
  }

  it('is allowed once this page has read the save', async () => {
    const { id, ask } = await dashboard();
    await act(() => saveElsewhere(id).then(() => undefined));
    await waitFor(() => expect(notes()).toBe('By another device'));
    await waitFor(async () => expect(await ask()).toBeUndefined());
  });

  it('is refused while this page heard of the save but cannot read it', async () => {
    const { id, ask } = await dashboard();
    lost.row = true;
    await act(() => saveElsewhere(id).then(() => undefined));
    await waitFor(() => expect(rowsRefused).toBeGreaterThan(0));
    expect(await ask()).toMatchObject({
      kind: 'refused',
      code: 'STALE_REVISION',
    });
    // The failed read leaves the page as it was, and so does a failed resync.
    expect(saves()).toMatchObject({ saveState: 'saved', baseVersion: 1 });
    await act(async () => {
      expect(await saves().resyncToServer()).toBe(false);
    });
    expect(notes()).not.toBe('By another device');
    expect(await ask()).toMatchObject({ kind: 'refused' });
    lost.row = false;
    await act(async () => {
      expect(await saves().resyncToServer()).toBe(true);
    });
    expect(notes()).toBe('By another device');
    await waitFor(async () => expect(await ask()).toBeUndefined());
  });

  it('saves nothing over it when the head was read after that save, but the campaign before', async () => {
    lost.news = true;
    const { id, ask, head } = await dashboard();
    const old = head();
    const held = gate();
    holdHead = held.closed;
    // This page's own save makes it read the head again: that answer is late.
    await act(async () => {
      rename();
      expect((await saves().saveCampaign()).status).toBe('saved');
    });
    const theirs = await saveElsewhere(id);
    await act(async () => held.open());
    await waitFor(() => expect(head()).not.toEqual(old));
    // The head is theirs and the campaign is not, so this check lets it pass.
    expect(await ask()).toBeUndefined();
    expect(notes()).not.toBe('By another device');
    puts.length = 0;
    const mission = createMission({
      id: 'mission-1',
      name: 'Mission 1',
      description: 'From an old copy',
    });
    await expect(
      syncLaunchedMission({
        store: useCampaignStore(),
        isHere: () => true,
        change: () => mission,
      }),
    ).rejects.toThrow('Campaign changed on another client.');
    expect(puts).toEqual([{ baseVersion: theirs.version - 1, status: 409 }]);
    expect(await row(id)).toEqual(theirs);
  });
});
