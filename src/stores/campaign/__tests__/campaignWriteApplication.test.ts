/** Test the real store and save queue with transport, server and page held independently. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';

import { campaignChangesSupported } from '../campaignChanges';
import { useCampaignDamageStore } from '../campaignRepair';
import { checkPendingCampaignWrite } from '../campaignWriteReceipt';
import {
  __resetCampaignPersistenceCoordinationForTests,
  tradeConfirmation,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { fakeServer, reply, rows } from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const page = () => useCampaignPersistenceStore.getState();
const live = () => useCampaignStore().getState();
const tick = () => jest.advanceTimersByTimeAsync(0);
const puts = () =>
  jest.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PUT');
let id: string;

function receipt(row: SerializedCampaign, writeId: string, version: number) {
  return Object.assign(reply(200, row), {
    headers: new Headers({
      [CAMPAIGN_CHANGES_HEADER]: '1',
      [CAMPAIGN_WRITE_ID_HEADER]: writeId,
      [CAMPAIGN_WRITE_VERSION_HEADER]: String(version),
    }),
  });
}

async function edit(name: string) {
  await live().updateCampaign({ name });
  page().markDirty();
}

beforeEach(async () => {
  jest.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  rows.clear();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  useCampaignRosterStore.getState().reset();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
  id = live().createCampaign('Original', 'davion');
  useCampaignRosterStore.getState().initRoster(id);
  expect((await page().saveCampaign()).status).toBe('saved');
  jest.clearAllMocks();
});

afterEach(() => {
  page().reset();
  resetCampaignStore();
  useCampaignDamageStore.setState({ damaged: {} });
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([
  ['another campaign', { campaignId: 'foreign' }],
  ['another instance', { instanceId: 'elsewhere' }],
  ['the old row', { version: 1 }],
  ['a later row', { version: 3 }],
  ['a replica', { authority: { role: 'replica' } }],
  ['another edit', { name: 'Unrelated' }],
  ['another company', { rootForceId: 'another' }],
] as const)(
  'never settles a trade with a 200 for %s, including from an old server',
  async (_, change) => {
    await edit('Paid once');
    const base = rows.get(id)!;
    const before = live().cachedCampaignKey;
    const confirmTrade = tradeConfirmation(
      () => true,
      () => true,
    );
    jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
      const { envelope } = JSON.parse(String(init?.body)) as {
        envelope: SerializedCampaign;
      };
      return reply(200, {
        ...envelope,
        instanceId: base.instanceId,
        ...('name' in change || 'rootForceId' in change
          ? { body: { ...envelope.body, ...change } }
          : change),
      });
    });
    try {
      const result = await page().saveCampaign({ confirmTrade });
      expect(result).toMatchObject({
        status: 'error',
        temporary: 'unanswered',
      });
      expect(page()).toMatchObject({
        campaignId: id,
        baseVersion: 1,
        dirty: true,
      });
      expect(live().cachedCampaignKey).toEqual(before);
      expect(rows.get(id)).toEqual(base);
    } finally {
      confirmTrade.finish();
    }
  },
);

it.each(['foreign', 'mismatched version', 'stale', 'exact'] as const)(
  'a 409 with %s evidence only confirms the same campaign and change',
  async (how) => {
    await edit('Paid once');
    const before = live().cachedCampaignKey;
    const confirmTrade = tradeConfirmation(
      () => true,
      () => true,
    );
    jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
      const { envelope } = JSON.parse(String(init?.body)) as {
        envelope: SerializedCampaign;
      };
      const current = {
        ...envelope,
        instanceId: rows.get(id)!.instanceId,
        campaignId: how === 'foreign' ? 'other' : id,
        version: how === 'stale' ? 1 : 2,
      };
      return reply(409, {
        kind: 'conflict',
        reason: 'base-state-unavailable',
        recoveryAction: 'resync-to-active-head',
        currentVersion: how === 'mismatched version' ? 3 : current.version,
        current,
      });
    });
    try {
      const result = await page().saveCampaign({ confirmTrade });
      if (how === 'exact') {
        expect(result.status).toBe('saved');
        expect(page()).toMatchObject({
          campaignId: id,
          baseVersion: 2,
          dirty: false,
        });
      } else {
        expect(result.status).not.toBe('saved');
        expect(page()).toMatchObject({
          campaignId: id,
          baseVersion: 1,
          dirty: true,
        });
        expect(live().cachedCampaignKey).toEqual(before);
      }
    } finally {
      confirmTrade.finish();
    }
  },
);

it.each(['id', 'version'] as const)(
  'rejects an HTTP success with the wrong receipt %s',
  async (part) => {
    await edit('Sent');
    jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
      const { envelope } = JSON.parse(String(init?.body)) as {
        envelope: SerializedCampaign;
      };
      const writeId = new Headers(init?.headers).get(CAMPAIGN_WRITE_ID_HEADER)!;
      return receipt(
        { ...envelope, instanceId: 'host-a' },
        part === 'id' ? 'foreign' : writeId,
        part === 'id' ? 2 : 1,
      );
    });
    expect(await page().saveCampaign()).toMatchObject({
      status: 'error',
      temporary: 'unanswered',
    });
    expect(page()).toMatchObject({ baseVersion: 1, dirty: true });
  },
);

it.each(['stale', 'wrong instance'] as const)(
  'does not accept a %s successful PUT from a legacy server',
  async (kind) => {
    await edit('Still pending');
    const row = rows.get(id)!;
    jest.mocked(fetch).mockResolvedValueOnce(
      reply(
        200,
        kind === 'stale'
          ? row
          : {
              ...row,
              instanceId: 'other-host',
              version: 2,
              body: { ...row.body, name: 'Still pending' },
            },
      ),
    );
    expect(await page().saveCampaign()).toMatchObject({
      status: 'error',
      temporary: 'unanswered',
    });
    expect(page()).toMatchObject({ baseVersion: 1, dirty: true });
  },
);

it.each([
  'wrong campaign',
  'invalid body',
  'invalid body with receipt',
] as const)('never offers a 409 with %s for adoption', async (kind) => {
  await edit('Still pending');
  const row = rows.get(id)!;
  const current = {
    ...row,
    version: 3,
    ...(kind === 'wrong campaign'
      ? { campaignId: 'foreign', body: { ...row.body, id: 'foreign' } }
      : { body: { id, rootForceId: row.body.rootForceId } }),
  };
  jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
    const response = reply(409, {
      kind: 'conflict',
      reason: 'base-state-unavailable',
      recoveryAction: 'resync-to-active-head',
      currentVersion: current.version,
      current,
    });
    if (kind !== 'invalid body with receipt') return response;
    const writeId = new Headers(init?.headers).get(CAMPAIGN_WRITE_ID_HEADER)!;
    return Object.assign(response, {
      headers: receipt(row, writeId, 2).headers,
    });
  });
  expect(await page().saveCampaign()).toMatchObject({
    status: 'error',
    temporary: 'unanswered',
  });
  expect(page()).toMatchObject({
    baseVersion: 1,
    dirty: true,
    conflictServerRecord: null,
  });
  expect(live().campaign?.name).toBe('Still pending');
});

async function interrupted(advance: boolean) {
  let writeId: string | null = null;
  let sent = '';
  let fetched: Headers | undefined;
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  jest.mocked(fetch).mockImplementationOnce(async (url, init) => {
    await fakeServer(url, init);
    writeId = new Headers(init?.headers).get(CAMPAIGN_WRITE_ID_HEADER);
    sent = String(init?.body);
    return pending;
  });
  await edit('Stored');
  const save = page().saveCampaign();
  await tick();
  const written = rows.get(id)!;
  expect(written.version).toBe(2);
  if (advance)
    rows.set(id, {
      ...written,
      version: 3,
      body: { ...written.body, name: 'Other window' },
    });
  return {
    save,
    async confirm() {
      jest.mocked(fetch).mockImplementationOnce(async (_, init) => {
        fetched = new Headers(init?.headers);
        return receipt(rows.get(id)!, writeId!, 2);
      });
      checkPendingCampaignWrite(id, written.instanceId, rows.get(id)!.version);
      await tick();
      expect(fetched?.get(CAMPAIGN_WRITE_ID_HEADER)).toBeTruthy();
      expect(fetched?.get(CAMPAIGN_WRITE_ID_HEADER)).toBe(writeId);
      expect(fetched?.get(CAMPAIGN_WRITE_DIGEST_HEADER)).toBe(
        campaignWriteDigest(sent),
      );
      expect((await save).status).toBe('saved');
      expect(campaignChangesSupported(id, written.instanceId)).toBe(true);
    },
    async late() {
      const settled = page();
      respond(
        reply(409, { kind: 'blocked', reason: 'history', error: 'late' }),
      );
      await tick();
      expect(page()).toBe(settled);
      expect(useCampaignDamageStore.getState().damaged[id]).toBeFalsy();
    },
  };
}

it('settles once on a verified GET while the PUT is unanswered and retains a later edit', async () => {
  const pending = await interrupted(false);
  await edit('Newer local edit');
  await pending.confirm();
  expect(page()).toMatchObject({
    baseVersion: 2,
    dirty: true,
    lastPersistedCampaign: { name: 'Stored' },
  });
  expect(live().campaign?.name).toBe('Newer local edit');
  await pending.late();
  expect((await page().saveCampaign()).status).toBe('saved');
  expect(rows.get(id)).toMatchObject({
    version: 3,
    body: { name: 'Newer local edit' },
  });
  expect(puts()).toHaveLength(2);
});

it('keeps a roster edit made after the confirmed write dirty until a later save includes it', async () => {
  const pending = await interrupted(false);
  useCampaignRosterStore.setState({ missionCount: 5 });
  await pending.confirm();
  expect(page()).toMatchObject({ baseVersion: 2, dirty: true });
  expect(rows.get(id)!.body.rosterProjection?.missionCount).toBe(0);
  await pending.late();
  expect((await page().saveCampaign()).status).toBe('saved');
  expect(rows.get(id)!.body.rosterProjection?.missionCount).toBe(5);
  expect(puts()).toHaveLength(2);
});

it('releases a save already queued behind the unanswered PUT with the confirmed base', async () => {
  const pending = await interrupted(false);
  await edit('Queued change');
  jest.mocked(fetch).mockImplementation(async (url, init) => {
    const saved = await fakeServer(url, init);
    return Object.assign(saved, {
      headers: new Headers({ [CAMPAIGN_CHANGES_HEADER]: '1' }),
    });
  });
  const queued = page().saveCampaign();
  await tick();
  expect(puts()).toHaveLength(1);
  await pending.confirm();
  expect((await queued).status).toBe('saved');
  expect(puts()).toHaveLength(2);
  expect(rows.get(id)).toMatchObject({
    version: 3,
    body: { name: 'Queued change' },
  });
  expect(page()).toMatchObject({ baseVersion: 3, dirty: false });
  await pending.late();
});

it('installs the newer authoritative head when a lost write has already been superseded', async () => {
  const pending = await interrupted(true);
  await pending.confirm();
  expect(page()).toMatchObject({
    baseVersion: 3,
    dirty: false,
    lastPersistedCampaign: { name: 'Other window' },
  });
  expect(live().campaign?.name).toBe('Other window');
  expect(live().cachedCampaignKey).toEqual({
    instanceId: 'host-a',
    revision: 3,
  });
  await pending.late();
  expect(puts()).toHaveLength(1);
});

it.each(['campaign', 'roster'] as const)(
  'retains a later %s edit, not applying a competing head as our own',
  async (editKind) => {
    const pending = await interrupted(true);
    if (editKind === 'campaign') await edit('Another local edit');
    else useCampaignRosterStore.setState({ missionCount: 5 });
    await pending.confirm();
    expect(page()).toMatchObject({
      saveState: 'conflict',
      dirty: true,
      baseVersion: 1,
      conflictServerRecord: { version: 3, body: { name: 'Other window' } },
    });
    expect(live().campaign?.name).toBe(
      editKind === 'campaign' ? 'Another local edit' : 'Stored',
    );
    expect(useCampaignRosterStore.getState().missionCount).toBe(
      editKind === 'roster' ? 5 : 0,
    );
    expect((await page().saveCampaign()).status).toBe('conflict');
    expect(puts()).toHaveLength(1);
    await pending.late();
  },
);

it('keeps the accepted server copy when proof arrives after taking its newer revision', async () => {
  const pending = await interrupted(true);
  expect(await page().loadCampaign(id)).toBe(false);
  expect(page().saveState).toBe('conflict');
  expect(await page().resolveConflictTakeServer()).toBe(true);
  expect(page()).toMatchObject({ baseVersion: 3, dirty: false });
  await edit('After adopting');
  const local = live().campaign;
  await pending.confirm();
  expect(page()).toMatchObject({
    baseVersion: 3,
    saveState: 'idle',
    dirty: true,
    conflictServerRecord: null,
  });
  expect(live().campaign).toBe(local);
  await pending.late();
});
