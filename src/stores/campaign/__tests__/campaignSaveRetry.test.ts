/**
 * A failed auto-save that could succeed later is tried again by itself:
 * after 2, 5, 15 and then every 60 seconds, and at once when the browser
 * comes back online. Anything a retry cannot fix is left alone.
 */

import type { StoreApi } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { toast } from '@/components/shared/Toast';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import {
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { isValidUUID } from '@/utils/uuid';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import {
  __resetCampaignPersistenceCoordinationForTests,
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  jsonResponse,
  registerStubCampaignStore,
  type StubCampaignStore,
} from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const persistence = () => useCampaignPersistenceStore.getState();

/** Move fake time on and let the request it started finish. */
async function pass(ms: number): Promise<void> {
  await jest.advanceTimersByTimeAsync(ms);
}

describe('retry of a failed campaign save', () => {
  let campaign: ICampaign;
  let live: StoreApi<StubCampaignStore>;
  let fetchMock: jest.SpyInstance;

  const saved = (version = 1): Response =>
    jsonResponse(200, buildSerializedCampaign(campaign, 'device-a', version));

  /** An edit and its ordinary debounced save. */
  async function editAndAutoSave(): Promise<void> {
    persistence().markDirty();
    await pass(2000);
  }

  /** The first save has no previous record to advertise support. Only a
   * lost answer calls for a separate read proving the submitted write. */
  function expectAttempt(start: number, lost: boolean): void {
    const calls = jest.mocked(fetch).mock.calls.slice(start);
    expect(calls.map(([, init]) => init?.method ?? 'GET')).toEqual(
      lost ? ['PUT', 'GET'] : ['PUT'],
    );
    if (!lost) return;
    const [[url, put], [checked, get]] = calls;
    const id = new Headers(put?.headers).get(CAMPAIGN_WRITE_ID_HEADER)!;
    expect(isValidUUID(id)).toBe(true);
    expect(checked).toBe(url);
    expect(get?.cache).toBe('no-store');
    expect(get?.body).toBeUndefined();
    const headers = new Headers(get?.headers);
    expect(headers.get(CAMPAIGN_WRITE_ID_HEADER)).toBe(id);
    expect(headers.get(CAMPAIGN_WRITE_DIGEST_HEADER)).toBe(
      campaignWriteDigest(String(put?.body)),
    );
    for (const [name, value] of Object.entries(lifecycleRulesRequestHeaders()))
      expect(headers.get(name)).toBe(value);
  }

  /** Each wait sends nothing until its last millisecond, then one PUT. */
  async function expectAttemptsAfter(
    waits: number[],
    lost = false,
  ): Promise<void> {
    for (const wait of waits) {
      const before = fetchMock.mock.calls.length;
      await pass(wait - 1);
      expect(fetchMock).toHaveBeenCalledTimes(before);
      await pass(1);
      expectAttempt(before, lost);
    }
  }

  /** Nothing is sent however long the player waits. */
  async function expectNoMoreAttempts(): Promise<void> {
    const before = fetchMock.mock.calls.length;
    window.dispatchEvent(new Event('online'));
    await pass(10 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(before);
  }

  beforeEach(() => {
    jest.useFakeTimers();
    campaign = buildPopulatedCampaign();
    live = registerStubCampaignStore(campaign);
    useCampaignRosterStore.setState({ campaignId: null });
    __resetCampaignPersistenceCoordinationForTests();
    persistence().reset();
    persistence().initializeCreatedCampaign(campaign.id);
    jest.mocked(toast).mockClear();
    fetchMock = jest.spyOn(global, 'fetch');
    installCampaignPersistenceWiring();
  });

  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    persistence().reset();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('tries again after 2, 5, 15 and then every 60 seconds until a save works', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await editAndAutoSave();
    expect(persistence().retriesFailedSave).toBe(true);
    expect(hasUnsettledCampaignPersistence()).toBe(true);

    expectAttempt(0, true);
    await expectAttemptsAfter([2000, 5000, 15_000, 60_000, 60_000], true);
    expect(toast).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(saved());
    await expectAttemptsAfter([60_000]);
    expect(persistence()).toMatchObject({ saveState: 'saved', dirty: false });
    expect(persistence().retriesFailedSave).toBe(false);
    await expectNoMoreAttempts();
  });

  it.each([500, 503, 429, 408])(
    'tries again after HTTP %i with the same version token',
    async (status) => {
      fetchMock.mockResolvedValue(jsonResponse(status));
      await editAndAutoSave();
      await expectAttemptsAfter([2000]);
      const tokens = fetchMock.mock.calls.map(
        ([, init]) => JSON.parse(String(init.body)).baseVersion,
      );
      expect(tokens).toEqual([0, 0]);
    },
  );

  it('shows the message again for a failure after a save that worked', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    fetchMock.mockResolvedValue(saved());
    await pass(2000);
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 404, 413, 422])(
    'does not try again after HTTP %i',
    async (status) => {
      fetchMock.mockResolvedValue(jsonResponse(status, { error: 'no' }));
      await editAndAutoSave();
      expect(persistence().saveState).toBe('error');
      expect(persistence().retriesFailedSave).toBe(false);
      await expectNoMoreAttempts();
      expect(toast).not.toHaveBeenCalled();
    },
  );

  it('does not try again after a typed refusal', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(403, {
        kind: 'refused',
        code: 'no-session',
        error: 'Sign in',
      }),
    );
    await editAndAutoSave();
    expect(persistence().saveRefusal?.code).toBe('no-session');
    await expectNoMoreAttempts();
  });

  it('does not try again after a version conflict', async () => {
    const current: SerializedCampaign = buildSerializedCampaign(
      { ...campaign, description: 'Saved elsewhere' },
      'device-b',
      4,
    );
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    fetchMock.mockResolvedValue(jsonResponse(409, current));
    await expectAttemptsAfter([2000]);
    expect(persistence().saveState).toBe('conflict');
    await expectNoMoreAttempts();
  });

  it('does not try again for a legacy copy the server has not adopted', async () => {
    useCampaignPersistenceStore.setState({ legacyUnadopted: true });
    await editAndAutoSave();
    await expectNoMoreAttempts();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing for a co-op guest', async () => {
    live.setState({
      campaign: {
        ...campaign,
        coopSession: createGuestCoopSession('match-1', 'ROOM42'),
      },
    });
    persistence().markDirty();
    expect(await persistence().saveCampaign()).toMatchObject({
      status: 'error',
      errorMessage: 'Only the host can change this campaign.',
    });
    await expectNoMoreAttempts();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts the waits over after a new edit', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    await expectAttemptsAfter([2000, 5000]);
    persistence().markDirty();
    await expectAttemptsAfter([2000, 2000, 5000]);
  });

  it('starts the waits over after a manual save', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    await expectAttemptsAfter([2000, 5000]);
    await persistence().saveCampaign();
    await expectAttemptsAfter([2000, 5000]);
  });

  it('drops the waiting retry on reset', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    persistence().reset();
    await expectNoMoreAttempts();
  });

  it('does not arm a retry for a save that was reset while in flight', async () => {
    let answer: (value: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    await editAndAutoSave();
    persistence().reset();
    answer(jsonResponse(503));
    await pass(0);
    await expectNoMoreAttempts();
  });

  it('drops the waiting retry when a load starts', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    await persistence().loadCampaign('another-campaign');
    await expectNoMoreAttempts();
  });

  it('never writes another campaign with a waiting retry', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503));
    await editAndAutoSave();
    uninstallCampaignPersistenceWiring();
    live.setState({ campaign: { ...campaign, id: 'another-campaign' } });
    await expectNoMoreAttempts();
  });

  it('tries at once when the browser comes back online', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await editAndAutoSave();
    expectAttempt(0, true);
    await expectAttemptsAfter([2000, 5000], true);
    const before = fetchMock.mock.calls.length;
    fetchMock.mockResolvedValue(saved());
    window.dispatchEvent(new Event('online'));
    await pass(0);
    expectAttempt(before, false);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init.method === 'PUT'),
    ).toHaveLength(4);
    expect(persistence().saveState).toBe('saved');
    await expectNoMoreAttempts();
  });

  it('leaves an ordinary debounce alone when the browser comes back online', async () => {
    fetchMock.mockResolvedValue(saved());
    persistence().markDirty();
    window.dispatchEvent(new Event('online'));
    await pass(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
