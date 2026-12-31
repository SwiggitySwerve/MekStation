/** A source notice is acknowledged only by an intact row applied to this visit. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { CAMPAIGN_CHANGES_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';

import { useCampaignDamageStore } from '../campaignRepair';
import * as maxima from '../campaignUnitMaxStates';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
  type ICampaignRefreshContext,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { fakeServer, reply, rows } from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

jest.mock('../campaignUnitMaxStates', () => {
  const source = jest.requireActual<typeof import('../campaignUnitMaxStates')>(
    '../campaignUnitMaxStates',
  );
  return {
    ...source,
    prepareCampaignUnitMaxStates: jest.fn(source.prepareCampaignUnitMaxStates),
  };
});

const page = () => useCampaignPersistenceStore.getState();
const live = () => useCampaignStore().getState();
const roster = () => useCampaignRosterStore.getState();
let row: SerializedCampaign;
let controller: AbortController;

beforeEach(async () => {
  jest.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  rows.clear();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  roster().reset();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
  const id = live().createCampaign('Original', 'davion');
  roster().initRoster(id);
  expect((await page().saveCampaign()).status).toBe('saved');
  const base = rows.get(id)!;
  row = {
    ...base,
    version: 4,
    body: { ...base.body, name: 'Newer' },
  };
  jest.clearAllMocks();
  controller = new AbortController();
});

afterEach(() => {
  page().reset();
  resetCampaignStore();
  useCampaignDamageStore.setState({ damaged: {} });
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function refresh() {
  const context: ICampaignRefreshContext = {
    isCurrent: () => true,
    signal: controller.signal,
    expected: { instanceId: row.instanceId, minimumVersion: 3 },
  };
  return page().refreshAfterCommittedCommand(
    { kind: 'committed', state: { campaignId: row.campaignId } },
    context,
  );
}

function changed(record: unknown = row) {
  return Object.assign(reply(200, record), {
    headers: new Headers({ [CAMPAIGN_CHANGES_HEADER]: '1' }),
  });
}

function snapshot() {
  return {
    page: page(),
    campaign: live().campaign,
    key: live().cachedCampaignKey,
    roster: roster(),
    damage: useCampaignDamageStore.getState(),
  };
}

it('sends the lifecycle gate and abort signal and applies the actual row beyond a notice', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(changed());
  expect(await refresh()).toBe(true);
  expect(fetch).toHaveBeenCalledWith(
    `/api/campaigns/${row.campaignId}`,
    expect.objectContaining({
      cache: 'no-store',
      signal: controller.signal,
      headers: lifecycleRulesRequestHeaders(),
    }),
  );
  expect(page()).toMatchObject({ baseVersion: 4, dirty: false });
  expect(live().campaign?.name).toBe('Newer');
  expect(live().cachedCampaignKey).toEqual({
    instanceId: row.instanceId,
    revision: 4,
  });
});

it.each([401, 403, 404, 409, 422, 426, 500])(
  'keeps the current campaign and save evidence intact on HTTP %s',
  async (status) => {
    const before = snapshot();
    jest.mocked(fetch).mockResolvedValueOnce(
      reply(status, {
        kind: 'refused',
        code: 'UNSUPPORTED',
        error: 'not available',
      }),
    );
    expect(await refresh()).toBe(false);
    expect(snapshot()).toEqual(before);
    expect(page()).toBe(before.page);
  },
);

it.each([
  ['a different campaign', () => changed({ ...row, campaignId: 'foreign' })],
  [
    'a different body',
    () => changed({ ...row, body: { ...row.body, id: 'other' } }),
  ],
  [
    'a replacement lineage',
    () => changed({ ...row, body: { ...row.body, rootForceId: 'other' } }),
  ],
  ['a different instance', () => changed({ ...row, instanceId: 'other' })],
  [
    'a missing instance',
    () => changed({ ...row, instanceId: undefined, schemaVersion: 1 }),
  ],
  [
    'a missing authority',
    () => changed({ ...row, authority: undefined, schemaVersion: 1 }),
  ],
  ['a replica', () => changed({ ...row, authority: { role: 'replica' } })],
  ['a malformed version', () => changed({ ...row, version: 3.5 })],
  [
    'an unsafe version',
    () => changed({ ...row, version: Number.MAX_SAFE_INTEGER + 1 }),
  ],
  ['a stale version', () => changed({ ...row, version: 2 })],
  [
    'an unusable roster',
    () =>
      changed({
        ...row,
        body: { ...row.body, rosterProjection: { units: [], pilots: null } },
      }),
  ],
  ['an unauthorized read', () => reply(200, row)],
  [
    'a damaged row',
    () => {
      const response = changed();
      response.headers.set(CAMPAIGN_DAMAGED_HEADER, 'history');
      return response;
    },
  ],
  [
    'a truncated response',
    () =>
      Object.assign(changed(), {
        json: async () => {
          throw new SyntaxError('truncated');
        },
      }),
  ],
] as const)(
  'never acknowledges %s or writes over the current copy',
  async (_, answer) => {
    const before = snapshot();
    jest.mocked(fetch).mockResolvedValueOnce(answer());
    expect(await refresh()).toBe(false);
    expect(snapshot()).toEqual(before);
    expect(page()).toBe(before.page);
  },
);

it('does not turn an interrupted background GET into a save error', async () => {
  const before = snapshot();
  jest.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
  expect(await refresh()).toBe(false);
  expect(page()).toBe(before.page);
});

it.each(['read', 'limits'] as const)(
  'keeps the player’s roster edit during the %s wait, before writing anything',
  async (step) => {
    const before = snapshot();
    const edit = () => useCampaignRosterStore.setState({ missionCount: 9 });
    const prepare = jest.mocked(maxima.prepareCampaignUnitMaxStates);
    if (step === 'limits')
      prepare.mockImplementationOnce(async (_, existing) => {
        edit();
        return existing;
      });
    const response = changed();
    if (step === 'read')
      response.json = async () => {
        edit();
        return row;
      };
    jest.mocked(fetch).mockResolvedValueOnce(response);
    expect(await refresh()).toBe(false);
    if (step === 'read') expect(prepare).not.toHaveBeenCalled();
    expect(page()).toBe(before.page);
    expect(live().campaign).toBe(before.campaign);
    expect(roster().missionCount).toBe(9);
  },
);

it('releases the save queue on abort even when an assigned-design read never answers', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prepare = jest
    .mocked(maxima.prepareCampaignUnitMaxStates)
    .mockImplementationOnce(async (_, existing) => {
      await held;
      return existing;
    });
  jest.mocked(fetch).mockResolvedValueOnce(changed());
  const read = refresh();
  await jest.advanceTimersByTimeAsync(0);
  expect(prepare).toHaveBeenCalled();
  controller.abort();
  const write = page().saveCampaign();
  await jest.advanceTimersByTimeAsync(0);
  expect(rows.get(row.campaignId)?.version).toBe(2);
  release();
  expect(await read).toBe(false);
  expect((await write).status).toBe('saved');
  expect(page().baseVersion).toBe(2);
  expect(live().campaign?.name).toBe('Original');
});

it('does not start a cancelled refresh', async () => {
  controller.abort();
  expect(await refresh()).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['fetch', 'body'] as const)(
  'ignores a guest read whose %s completes after abort and a campaign switch',
  async (step) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const response = changed();
    jest.mocked(fetch).mockImplementationOnce(async () => {
      if (step === 'fetch') await held;
      else
        response.json = async () => {
          await held;
          return row;
        };
      return response;
    });
    const before = snapshot();
    const load = page().loadCampaign(row.campaignId, controller.signal);
    await jest.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(jest.mocked(fetch).mock.calls[0][1]?.signal).toBe(controller.signal);
    controller.abort();
    const own = { ...live().campaign!, id: 'own', name: 'My campaign' };
    useCampaignStore().setState({ campaign: own });
    release();
    expect(await load).toBe(false);
    await jest.advanceTimersByTimeAsync(0);
    expect(live().campaign).toBe(own);
    expect(page()).toEqual(before.page);
    expect(live().cachedCampaignKey).toEqual(before.key);
    expect(roster()).toBe(before.roster);
    expect(useCampaignDamageStore.getState()).toBe(before.damage);
  },
);

it('releases a cancelled load for a waiting save while the fetch ignores abort', async () => {
  let release!: (response: Response) => void;
  jest.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  const load = page().loadCampaign(row.campaignId, controller.signal);
  const save = page().saveCampaign();
  await jest.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(1);
  controller.abort();
  await jest.advanceTimersByTimeAsync(0);
  const persisted = rows.get(row.campaignId)?.version;
  release(changed());
  expect(persisted).toBe(2);
  expect(await load).toBe(false);
  expect((await save).status).toBe('saved');
  await jest.advanceTimersByTimeAsync(0);
  expect(page()).toMatchObject({
    baseVersion: 2,
    saveState: 'saved',
    dirty: false,
  });
  expect(live().campaign?.name).toBe('Original');
});

it('does not start an already cancelled load or change the save status', async () => {
  const before = page();
  controller.abort();
  expect(await page().loadCampaign(row.campaignId, controller.signal)).toBe(
    false,
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(page()).toBe(before);
});

it('keeps the existing copy while a cancelled guest read is staging assigned designs', async () => {
  const before = snapshot();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prepare = jest
    .mocked(maxima.prepareCampaignUnitMaxStates)
    .mockImplementationOnce(async (_, existing) => {
      await held;
      return existing;
    });
  jest.mocked(fetch).mockResolvedValueOnce(changed());
  const read = page().loadCampaign(row.campaignId, controller.signal);
  await jest.advanceTimersByTimeAsync(0);
  controller.abort();
  release();
  expect(prepare).toHaveBeenCalled();
  expect(await read).toBe(false);
  await jest.advanceTimersByTimeAsync(0);
  expect(snapshot()).toEqual(before);
});
