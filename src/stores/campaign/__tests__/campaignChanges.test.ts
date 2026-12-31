/** One open page, real campaign and save stores, a server we can hold at each answer. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { campaignChangesSupported } from '../campaignChanges';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import { hearCampaignSave } from '../campaignSaveAnnouncements';
import { installServerCampaign } from '../campaignStoreAccessor';
import * as receipts from '../campaignWriteReceipt';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { fakeServer, reply, rows } from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('../campaignWriteReceipt', () => {
  const real = jest.requireActual<typeof import('../campaignWriteReceipt')>(
    '../campaignWriteReceipt',
  );
  return {
    ...real,
    checkPendingCampaignWrite: jest.fn(real.checkPendingCampaignWrite),
  };
});

const page = () => useCampaignPersistenceStore.getState();
const live = () => useCampaignStore().getState();
const settle = () => jest.advanceTimersByTimeAsync(0);
const requests: {
  url: string;
  init: RequestInit;
  answer: (value: Response) => void;
}[] = [];
let supported = true;

function withSupport(response: Response): Response {
  return supported
    ? Object.assign(response, {
        headers: new Headers({ 'x-mekstation-campaign-changes': '1' }),
      })
    : response;
}

async function serve(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const url = String(input);
  if (url.includes('/changes?')) {
    return new Promise((answer) => requests.push({ url, init, answer }));
  }
  if (url.endsWith('/adopt')) {
    const { envelope } = JSON.parse(String(init.body)) as {
      envelope: SerializedCampaign;
    };
    const body = JSON.stringify({ envelope, baseVersion: 0 });
    return withSupport(
      await fakeServer(url.replace(/\/adopt$/, ''), { method: 'PUT', body }),
    );
  }
  return withSupport(await fakeServer(input, init));
}

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  rows.clear();
  requests.length = 0;
  supported = true;
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  useCampaignRosterStore.getState().reset();
  jest.spyOn(globalThis, 'fetch').mockImplementation(serve);
  installCampaignPersistenceWiring();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  page().reset();
  resetCampaignStore();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function create() {
  const id = live().createCampaign('Original', 'davion');
  useCampaignRosterStore.getState().initRoster(id);
  expect((await page().saveCampaign()).status).toBe('saved');
  await settle();
  return rows.get(id)!;
}

function change(row: SerializedCampaign, version: number) {
  rows.set(row.campaignId, {
    ...row,
    version,
    body: { ...row.body, name: 'From another page' },
  });
  return { campaignId: row.campaignId, instanceId: row.instanceId, version };
}

it('waits for an authorized record that advertises support and subscribes once', async () => {
  supported = false;
  const row = await create();
  expect(requests).toHaveLength(0);
  expect(campaignChangesSupported(row.campaignId, row.instanceId)).toBe(false);
  supported = true;
  await page().loadCampaign(row.campaignId);
  installCampaignPersistenceWiring();
  await settle();
  expect(requests).toHaveLength(1);
  expect(requests[0].url).toBe(
    `/api/campaigns/${encodeURIComponent(row.campaignId)}/changes?after=1&instance=host-a`,
  );
  expect(requests[0].init.cache).toBe('no-store');
  expect(requests[0].init.headers).toEqual(lifecycleRulesRequestHeaders());
  expect(campaignChangesSupported(row.campaignId, row.instanceId)).toBe(true);
  expect(campaignChangesSupported(row.campaignId, 'other')).toBe(false);
  expect(campaignChangesSupported(row.campaignId, null)).toBe(false);
  supported = false;
  await page().loadCampaign(row.campaignId);
  expect(requests[0].init.signal?.aborted).toBe(true);
  expect(campaignChangesSupported(row.campaignId, row.instanceId)).toBe(false);
});

it('acknowledges the version actually read, even if it is ahead of the notice', async () => {
  const row = await create();
  expect(requests).toHaveLength(1);
  requests[0].answer(reply(200, change(row, 2)));
  change(row, 3);
  await settle();
  expect(live().campaign?.name).toBe('From another page');
  expect(page()).toMatchObject({ baseVersion: 3, dirty: false });
  expect(requests).toHaveLength(2);
  expect(requests[1].url).toContain('/changes?after=3&');
});

function recordReads() {
  return jest
    .mocked(fetch)
    .mock.calls.filter(
      ([url, init]) =>
        !String(url).includes('/changes?') && (init?.method ?? 'GET') === 'GET',
    );
}

it('rechecks an unacknowledged write while dirty without issuing a save or reading over it', async () => {
  const check = jest.mocked(receipts.checkPendingCampaignWrite).mockClear();
  const row = await create();
  await live().updateCampaign({ name: 'Not saved yet' });
  requests[0].answer(reply(200, change(row, 2)));
  await settle();
  expect(check).toHaveBeenCalledWith(row.campaignId, row.instanceId, 2);
  expect(fetch).toHaveBeenCalledTimes(2); // the first save and its long poll
  expect(page()).toMatchObject({ baseVersion: 1, dirty: true });
  expect(live().campaign?.name).toBe('Not saved yet');
});

it('coalesces a day, peer hints and the server notice into one guarded read', async () => {
  const row = await create();
  useCampaignStore().setState({ dayAdvanceInFlight: true });
  const notice = change(row, 2);
  requests[0].answer(reply(200, notice));
  hearCampaignSave(notice);
  hearCampaignSave(notice);
  await settle();
  expect(recordReads()).toHaveLength(0);
  expect(requests).toHaveLength(1);
  useCampaignStore().setState({ dayAdvanceInFlight: false });
  await settle();
  expect(recordReads()).toHaveLength(1);
  expect(page().baseVersion).toBe(2);
  expect(requests[1].url).toContain('/changes?after=2&');
});

it('waits out an independent roster edit without reloading it away', async () => {
  const row = await create();
  useCampaignRosterStore.setState({ missionCount: 9 });
  requests[0].answer(reply(200, change(row, 2)));
  await settle();
  expect(recordReads()).toHaveLength(0);
  expect(useCampaignRosterStore.getState().missionCount).toBe(9);
  expect(page().baseVersion).toBe(1);
});

it.each(['campaign', 'roster'] as const)(
  'preserves a later %s edit made during the row read',
  async (edit) => {
    const row = await create();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.mocked(fetch).mockImplementationOnce(async (input, init) => {
      await held;
      return serve(input, init);
    });
    requests[0].answer(reply(200, change(row, 2)));
    await settle();
    expect(recordReads()).toHaveLength(1);
    if (edit === 'campaign') await live().updateCampaign({ name: 'Keep this' });
    else useCampaignRosterStore.setState({ missionCount: 9 });
    release();
    await settle();
    expect(live().campaign?.name).toBe(
      edit === 'campaign' ? 'Keep this' : 'Original',
    );
    expect(useCampaignRosterStore.getState().missionCount).toBe(
      edit === 'roster' ? 9 : 0,
    );
    expect(page().baseVersion).toBe(1);
    expect(requests).toHaveLength(1);
  },
);

it.each([
  ['another campaign', { campaignId: 'foreign' }],
  ['another server', { instanceId: 'foreign' }],
  ['a duplicate', { version: 1 }],
  ['an old notice', { version: 0 }],
  ['a fractional version', { version: 2.5 }],
  ['a non-numeric version', { version: '2' }],
])('ignores %s without advancing the cursor or spinning', async (_, wrong) => {
  const row = await create();
  requests[0].answer(reply(200, { ...change(row, 2), ...wrong }));
  await settle();
  expect(recordReads()).toHaveLength(0);
  expect(requests).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(requests).toHaveLength(2);
  expect(requests[1].url).toBe(requests[0].url);
});

it.each(['stale', 'foreign', 'mismatched id'] as const)(
  'rejects a %s record, then reads again without acknowledging a hint',
  async (fault) => {
    const row = await create();
    const notice = change(row, 3);
    const invalid = {
      ...rows.get(row.campaignId)!,
      ...(fault === 'stale'
        ? { version: 2 }
        : fault === 'foreign'
          ? { instanceId: 'other' }
          : { body: { ...row.body, id: 'other' } }),
    };
    jest.mocked(fetch).mockResolvedValueOnce(withSupport(reply(200, invalid)));
    requests[0].answer(reply(200, notice));
    await settle();
    expect(page().baseVersion).toBe(1);
    expect(live().campaign?.name).toBe('Original');
    expect(live().campaign?.id).toBe(row.campaignId);
    expect(requests).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1000);
    expect(requests[1].url).toBe(requests[0].url);
    requests[1].answer(reply(200, notice));
    await settle();
    expect(page().baseVersion).toBe(3);
    expect(requests[2].url).toContain('/changes?after=3&');
  },
);

it('resumes after a dropped answer or acknowledgement with only the installed cursor', async () => {
  const row = await create();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(requests[0].init.signal?.aborted).toBe(true);
  expect(requests).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(requests[1].url).toBe(requests[0].url);
  requests[1].answer(reply(200, change(row, 2)));
  await settle();
  expect(requests[2].url).toContain('/changes?after=2&');
  requests[2].answer(reply(503, {}));
  await settle();
  await jest.advanceTimersByTimeAsync(1000);
  expect(requests[3].url).toBe(requests[2].url);
  requests[0].answer(reply(200, change(row, 4)));
  await settle();
  expect(recordReads()).toHaveLength(1);
  expect(page().baseVersion).toBe(2);
});

it('aborts on hide, offline or close, resumes once and ignores old answers', async () => {
  const row = await create();
  const visibility = jest.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(requests[0].init.signal?.aborted).toBe(true);
  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('offline'));
  expect(requests[1].init.signal?.aborted).toBe(true);
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('online'));
  expect(requests).toHaveLength(3);
  window.dispatchEvent(new Event('pagehide'));
  expect(requests[2].init.signal?.aborted).toBe(true);
  window.dispatchEvent(new Event('pageshow'));
  uninstallCampaignPersistenceWiring();
  expect(requests[3].init.signal?.aborted).toBe(true);
  for (const request of requests) request.answer(reply(200, change(row, 2)));
  window.dispatchEvent(new Event('online'));
  await jest.advanceTimersByTimeAsync(60_000);
  expect(recordReads()).toHaveLength(0);
  expect(requests).toHaveLength(4);
});

function hostIdentity() {
  const matchId = 'match-1';
  const playerId = 'pid_abcdefghijkmnopqrstuvwx';
  const wireToken = Buffer.from(
    JSON.stringify({
      playerId,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      publicKey: 'key',
      signature: 'signature',
    }),
  ).toString('base64');
  return { matchId, playerId, wireToken, displayName: 'Host' };
}

it('joins a host session only once this tab holds that host’s live sign-in', async () => {
  const row = await create();
  const { matchId, playerId, wireToken } = hostIdentity();
  const session = createHostCoopSession('ABC234', matchId);
  await live().updateCampaign({ coopSession: session });
  await page().saveCampaign();
  await settle();
  expect(requests[0].init.signal?.aborted).toBe(true);
  storeCoopCampaignToken({ matchId, playerId, wireToken, displayName: 'Host' });
  rememberHostedCoopMatch(matchId, 'another-player');
  await jest.advanceTimersByTimeAsync(5000);
  expect(requests).toHaveLength(1);
  rememberHostedCoopMatch(matchId, playerId);
  await jest.advanceTimersByTimeAsync(5000);
  expect(requests).toHaveLength(2);
  expect(requests[1].init.headers).toMatchObject({
    Authorization: `Bearer ${wireToken}`,
  });
  const host = rows.get(row.campaignId)!;
  expect(host.body.coopSession?.mode).toBe('host');
  expect(requests[1].url).toContain(`/changes?after=${host.version}&`);
  requests[1].answer(reply(200, change(host, host.version + 1)));
  await settle();
  expect(page().baseVersion).toBe(host.version + 1);
  expect(recordReads()[0][1]?.headers).toMatchObject({
    Authorization: `Bearer ${wireToken}`,
  });
  installServerCampaign({
    ...live().campaign!,
    coopSession: createGuestCoopSession(matchId, 'ABC234'),
  });
  expect(live().campaign?.coopSession?.mode).toBe('guest');
  await settle();
  expect(requests[2].init.signal?.aborted).toBe(true);
  await jest.advanceTimersByTimeAsync(30_000);
  expect(requests).toHaveLength(3);
});

it('resubscribes after a heartbeat without a synchronous retry loop', async () => {
  await create();
  requests[0].answer(reply(204, null));
  await settle();
  expect(requests).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(requests[1].url).toBe(requests[0].url);
  expect(recordReads()).toHaveLength(0);
});

it.each([401, 403, 404, 409, 426])(
  'stops the subscription on %i until the source is verified again',
  async (status) => {
    const row = await create();
    requests[0].answer(reply(status, null));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(requests).toHaveLength(1);
    expect(recordReads()).toHaveLength(0);
    await page().loadCampaign(row.campaignId);
    await settle();
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toBe(requests[0].url);
  },
);

it('discards an answer for the previous visit even when this campaign is reopened', async () => {
  const row = await create();
  const campaign = live().campaign!;
  useCampaignStore().setState({ campaign: null });
  installServerCampaign(campaign);
  await settle();
  expect(requests[0].init.signal?.aborted).toBe(true);
  expect(requests).toHaveLength(2);
  requests[0].answer(reply(200, change(row, 2)));
  await settle();
  expect(recordReads()).toHaveLength(0);
  expect(page().baseVersion).toBe(1);
  requests[1].answer(reply(200, change(row, 2)));
  await settle();
  expect(page().baseVersion).toBe(2);
});

it('holds a conflict and resumes only after taking the server copy', async () => {
  const row = await create();
  await live().updateCampaign({ name: 'My edit' });
  const other = change(row, 2);
  expect((await page().saveCampaign()).status).toBe('conflict');
  expect(requests[0].init.signal?.aborted).toBe(true);
  requests[0].answer(reply(200, other));
  await jest.advanceTimersByTimeAsync(30_000);
  expect(requests).toHaveLength(1);
  expect(live().campaign?.name).toBe('My edit');
  expect(page().baseVersion).toBe(1);
  expect(recordReads()).toHaveLength(0);
  expect(await page().resolveConflictTakeServer()).toBe(true);
  await settle();
  expect(requests[1].url).toContain('/changes?after=2&');
});

it.each(['withdrawn offer', 'damage', '404', 'replica'] as const)(
  'keeps the playable row when a background GET returns %s',
  async (answer) => {
    supported = false;
    const row = await create();
    supported = true;
    expect(await page().loadCampaign(row.campaignId)).toBe(true);
    expect(requests).toHaveLength(1);
    const notice = change(row, 2);
    const next = rows.get(row.campaignId)!;
    const read = reply(
      answer === '404' ? 404 : 200,
      answer === 'replica'
        ? {
            ...next,
            authority: {
              role: 'replica',
              sourceInstanceId: 'other',
              grantId: 'shared',
              scopes: [],
            },
          }
        : next,
    );
    if (answer !== 'withdrawn offer') withSupport(read);
    if (answer === 'damage')
      read.headers.set(CAMPAIGN_DAMAGED_HEADER, 'record');
    jest.mocked(fetch).mockResolvedValueOnce(read);
    requests[0].answer(reply(200, notice));
    await settle();
    expect(recordReads()).toHaveLength(2);
    expect(live().campaign?.name).toBe('Original');
    expect(page()).toMatchObject({
      saveState: 'saved',
      baseVersion: 1,
      dirty: false,
    });
    await jest.advanceTimersByTimeAsync(1000);
    expect(requests[1].url).toBe(requests[0].url);
  },
);

it.each(['supported', 'older server', 'lost reply'] as const)(
  'checks once when the host signs in after opening the row (%s)',
  async (outcome) => {
    supported = false;
    const row = await create();
    const token = hostIdentity();
    await live().updateCampaign({
      coopSession: createHostCoopSession('ABC234', token.matchId),
    });
    await page().saveCampaign();
    await page().loadCampaign(row.campaignId);
    const host = rows.get(row.campaignId)!;
    expect(host.body.coopSession?.mode).toBe('host');
    const notice = change(host, host.version + 1);
    supported = outcome === 'supported';
    rememberHostedCoopMatch(token.matchId, token.playerId);
    await jest.advanceTimersByTimeAsync(5000);
    expect(recordReads()).toHaveLength(1);
    expect(requests).toHaveLength(0);
    if (outcome === 'lost reply')
      jest.mocked(fetch).mockRejectedValueOnce(new TypeError('No response'));
    storeCoopCampaignToken(token);
    await jest.advanceTimersByTimeAsync(5000);
    expect(recordReads()).toHaveLength(2);
    expect(recordReads()[1][1]?.headers).toMatchObject({
      Authorization: `Bearer ${token.wireToken}`,
    });
    // Discovery cannot install or acknowledge the newer body it happened to see.
    expect(page().baseVersion).toBe(host.version);
    expect(live().campaign?.name).toBe('Original');
    if (supported) {
      expect(requests[0].url).toContain(`/changes?after=${host.version}&`);
      requests[0].answer(reply(200, notice));
      await settle();
      expect(page().baseVersion).toBe(notice.version);
      expect(live().campaign?.name).toBe('From another page');
    } else {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pageshow'));
      await jest.advanceTimersByTimeAsync(30_000);
      expect(recordReads()).toHaveLength(2);
      expect(requests).toHaveLength(0);
    }
  },
);

it('does not let a simultaneous peer hint bypass rejection of a changed server', async () => {
  const row = await create();
  useCampaignStore().setState({ dayAdvanceInFlight: true });
  const notice = change(row, 2);
  rows.set(row.campaignId, {
    ...rows.get(row.campaignId)!,
    instanceId: 'other',
  });
  requests[0].answer(reply(200, notice));
  hearCampaignSave(notice);
  await settle();
  useCampaignStore().setState({ dayAdvanceInFlight: false });
  await settle();
  expect(live().campaign?.name).toBe('Original');
  expect(page().metadata.instanceId).toBe(row.instanceId);
  expect(page().baseVersion).toBe(1);
  expect(recordReads()).toHaveLength(1);
});

it('uses one guarded read when a browser hint arrives before the server notice', async () => {
  const row = await create();
  const notice = change(row, 2);
  hearCampaignSave(notice);
  hearCampaignSave(notice);
  expect(requests[0].init.signal?.aborted).toBe(true);
  requests[0].answer(reply(200, notice));
  await settle();
  expect(recordReads()).toHaveLength(1);
  expect(page().baseVersion).toBe(2);
  expect(requests[1].url).toContain('/changes?after=2&');
});

describe('an old copy that only this browser had', () => {
  /** Opens it. The server has no record of it yet. */
  async function openOldCopy(): Promise<string> {
    const id = live().createCampaign('Original', 'davion');
    useCampaignRosterStore.getState().initRoster(id);
    useCampaignStore().setState({ rehydratedCampaignId: id });
    await page().loadCampaign(id);
    expect(page().legacyUnadopted).toBe(true);
    jest.mocked(fetch).mockClear();
    return id;
  }

  /** Sends the adoption. Its answer waits for the returned function. */
  function adoptHeld(): () => Promise<boolean> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.mocked(fetch).mockImplementationOnce(async (input, init) => {
      const answer = await serve(input, init);
      await held;
      return answer;
    });
    const adopted = page().adoptLegacyCampaign();
    return async () => {
      release();
      const result = await adopted;
      await settle();
      return result;
    };
  }

  it('follows the server once it is adopted, until another campaign is opened', async () => {
    const id = await openOldCopy();
    expect(requests).toHaveLength(0);
    expect(await page().adoptLegacyCampaign()).toBe(true);
    await settle();
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain(`/${id}/changes?after=1&instance=host-a`);
    requests[0].answer(reply(200, change(rows.get(id)!, 2)));
    await settle();
    expect(live().campaign?.name).toBe('From another page');
    expect(page()).toMatchObject({ baseVersion: 2, dirty: false });
    expect(requests[1].url).toContain('/changes?after=2&');

    live().createCampaign('Another', 'davion');
    await settle();
    expect(requests[1].init.signal?.aborted).toBe(true);
    requests[1].answer(reply(200, change(rows.get(id)!, 3)));
    await settle();
    expect(live().campaign?.name).toBe('Another');
    expect(recordReads()).toHaveLength(1);
    expect(requests).toHaveLength(2);
  });

  it('does not ask an older server that offers nothing', async () => {
    await openOldCopy();
    supported = false;
    expect(await page().adoptLegacyCampaign()).toBe(true);
    await settle();
    expect(requests).toHaveLength(0);
  });

  it('leaves the open campaign alone when the adoption of the one before is answered', async () => {
    const open = await create();
    const id = await openOldCopy();
    const answer = adoptHeld();
    await settle();
    await page().loadCampaign(open.campaignId);
    await settle();
    const current = requests.at(-1)!;
    expect(current.url).toContain(`/${open.campaignId}/changes?after=1&`);
    const asked = requests.length;
    await answer();
    expect(current.init.signal?.aborted).toBe(false);
    expect(requests).toHaveLength(asked);
    expect(campaignChangesSupported(id, 'host-a')).toBe(false);
    expect(campaignChangesSupported(open.campaignId, 'host-a')).toBe(true);
  });

  describe.each(['campaign', 'roster'] as const)(
    'with a %s change made during the adoption',
    (edit) => {
      async function editWhileAdopting(): Promise<string> {
        const id = await openOldCopy();
        const answer = adoptHeld();
        await settle();
        if (edit === 'campaign')
          await live().updateCampaign({ name: 'Keep this' });
        else useCampaignRosterStore.setState({ missionCount: 9 });
        expect(await answer()).toBe(true);
        expect(page()).toMatchObject({ baseVersion: 1, dirty: true });
        return id;
      }

      it('saves the change', async () => {
        const id = await editWhileAdopting();
        await jest.advanceTimersByTimeAsync(5000);
        expect(page()).toMatchObject({ baseVersion: 2, dirty: false });
        const { name, rosterProjection } = rows.get(id)!.body;
        expect(name).toBe(edit === 'campaign' ? 'Keep this' : 'Original');
        expect(rosterProjection?.missionCount).toBe(edit === 'roster' ? 9 : 0);
      });

      it('never reads another save over the change, and asks the player', async () => {
        const id = await editWhileAdopting();
        requests[0].answer(reply(200, change(rows.get(id)!, 2)));
        await jest.advanceTimersByTimeAsync(5000);
        expect(page().saveState).toBe('conflict');
        expect(live().campaign?.name).toBe(
          edit === 'campaign' ? 'Keep this' : 'Original',
        );
        expect(useCampaignRosterStore.getState().missionCount).toBe(
          edit === 'roster' ? 9 : 0,
        );
        expect(rows.get(id)!.version).toBe(2);
      });
    },
  );

  it('waits for the sign-in of the host when it names a co-op room', async () => {
    const token = hostIdentity();
    const id = await openOldCopy();
    await live().updateCampaign({
      coopSession: createHostCoopSession('ABC234', token.matchId),
    });
    expect(await page().adoptLegacyCampaign()).toBe(true);
    await settle();
    expect(requests).toHaveLength(0);
    storeCoopCampaignToken(token);
    rememberHostedCoopMatch(token.matchId, token.playerId);
    await jest.advanceTimersByTimeAsync(5000);
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain(`/${id}/changes?after=1&`);
    expect(requests[0].init.headers).toMatchObject({
      Authorization: `Bearer ${token.wireToken}`,
    });
  });
});
