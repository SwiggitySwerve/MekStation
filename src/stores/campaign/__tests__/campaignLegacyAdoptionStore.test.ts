/**
 * A browser copy the server never held is not saved until it is adopted.
 * A campaign created this session is not legacy and keeps its ordinary create.
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';

import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import {
  jsonResponse,
  registerStubCampaignStore,
} from './stubCampaignStore.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

describe('legacy campaign adoption', () => {
  let campaign: ICampaign;

  /** Registers the campaign-store seam with the given rehydration mark. */
  function seedBrowserCopy(rehydratedCampaignId: string | null): void {
    registerStubCampaignStore(campaign, { rehydratedCampaignId });
  }

  beforeEach(() => {
    campaign = buildPopulatedCampaign();
    useCampaignPersistenceStore.getState().reset();
    useCampaignRosterStore.getState().reset();
    jest.restoreAllMocks();
  });

  it('offers adoption for a rehydrated copy the server does not hold', async () => {
    seedBrowserCopy(campaign.id);
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(404, {}));

    const loaded = await useCampaignPersistenceStore
      .getState()
      .loadCampaign(campaign.id);

    expect(loaded).toBe(false);
    const state = useCampaignPersistenceStore.getState();
    expect(state.legacyUnadopted).toBe(true);
    // An offer is not a failure: surfacing "campaign not found" over a
    // campaign the player can still see and play is simply untrue.
    expect(state.errorMessage).toBeNull();
    expect(state.saveState).toBe('idle');
  });

  it('still reports a genuine miss for a campaign created this session', async () => {
    seedBrowserCopy(null);
    jest.spyOn(global, 'fetch').mockResolvedValue(jsonResponse(404, {}));

    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);

    const state = useCampaignPersistenceStore.getState();
    expect(state.legacyUnadopted).toBe(false);
    expect(state.errorMessage).toBe('campaign not found');
  });

  it('does not let an unadopted copy become a server source by saving', async () => {
    seedBrowserCopy(campaign.id);
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(jsonResponse(404, {}));
    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);
    fetchMock.mockClear();

    const result = await useCampaignPersistenceStore.getState().saveCampaign();

    // The whole point: no PUT at all. A create here would stamp a
    // journal-native marker over a campaign with history elsewhere.
    expect(result.status).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('demotes the browser copy to a cache once adopted', async () => {
    seedBrowserCopy(campaign.id);
    const adopted = buildSerializedCampaign(campaign, 'device-legacy', 1);
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(404, {}))
      .mockResolvedValueOnce(jsonResponse(201, adopted));
    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);

    const ok = await useCampaignPersistenceStore
      .getState()
      .adoptLegacyCampaign();

    expect(ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`/api/campaigns/${campaign.id}/adopt`);
    expect(init.method).toBe('POST');
    const state = useCampaignPersistenceStore.getState();
    expect(state.legacyUnadopted).toBe(false);
    // Now a normal server-backed campaign: version tracked, saves allowed.
    expect(state.baseVersion).toBe(adopted.version);
    expect(state.saveState).toBe('saved');
  });

  it('keeps the copy labelled legacy when adoption fails', async () => {
    seedBrowserCopy(campaign.id);
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(404, {}))
      .mockResolvedValueOnce(jsonResponse(409, { error: 'already held' }));
    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);

    const ok = await useCampaignPersistenceStore
      .getState()
      .adoptLegacyCampaign();

    expect(ok).toBe(false);
    const state = useCampaignPersistenceStore.getState();
    // Still legacy, still unshareable, still not silently saving.
    expect(state.legacyUnadopted).toBe(true);
    expect(state.saveState).toBe('error');
    expect(state.errorMessage).toBe('already held');
  });

  it.each([
    [
      'session still running',
      { error: 'End the live co-op session first.' },
      'End the live co-op session first.',
    ],
    ['no explanation', {}, 'MekStation answered with error 409'],
    [
      'a blank explanation',
      { error: '   ' },
      'MekStation answered with error 409',
    ],
    [
      'an invalid explanation',
      { error: { reason: 'other' } },
      'MekStation answered with error 409',
    ],
  ])(
    'shows the adoption refusal safely for %s',
    async (_name, body, message) => {
      seedBrowserCopy(campaign.id);
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse(404, {}))
        .mockResolvedValueOnce(jsonResponse(409, body));

      await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);
      expect(
        await useCampaignPersistenceStore.getState().adoptLegacyCampaign(),
      ).toBe(false);
      expect(useCampaignPersistenceStore.getState()).toMatchObject({
        legacyUnadopted: true,
        saveState: 'error',
        errorMessage: message,
      });
    },
  );

  it.each(['request', 'connection while reading', 'end of the reply'])(
    'says that MekStation did not answer an adoption when the %s is lost',
    async (lost) => {
      seedBrowserCopy(campaign.id);
      const request = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse(404, {}));
      if (lost === 'request')
        request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      else {
        const answer = jsonResponse(201);
        jest
          .spyOn(answer, 'json')
          .mockRejectedValue(
            lost === 'end of the reply'
              ? new SyntaxError('Unexpected end of JSON input')
              : new TypeError('network error'),
          );
        request.mockResolvedValueOnce(answer);
      }
      await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);

      expect(
        await useCampaignPersistenceStore.getState().adoptLegacyCampaign(),
      ).toBe(false);
      expect(useCampaignPersistenceStore.getState()).toMatchObject({
        legacyUnadopted: true,
        errorMessage: 'MekStation did not answer',
      });
    },
  );

  it('clears the legacy label once the server does hold the campaign', async () => {
    seedBrowserCopy(campaign.id);
    const stored = buildSerializedCampaign(campaign, 'device-legacy', 3);
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(404, {}))
      .mockResolvedValueOnce(jsonResponse(200, stored));
    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);
    expect(useCampaignPersistenceStore.getState().legacyUnadopted).toBe(true);

    await useCampaignPersistenceStore.getState().loadCampaign(campaign.id);

    expect(useCampaignPersistenceStore.getState().legacyUnadopted).toBe(false);
  });
});
