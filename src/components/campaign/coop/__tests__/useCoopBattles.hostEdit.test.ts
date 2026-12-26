/** A host's page reads the campaign again after a battle, with the real save store. */
import { act, renderHook } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { useCoopBattles } from '../useCoopBattles';

const usual = global.fetch;
const campaign: ICampaign = {
  ...buildPopulatedCampaign(),
  name: 'Before',
  coopSession: createHostCoopSession('ABC234', 'session'),
};
const response = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

afterEach(() => {
  global.fetch = usual;
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it.each([
  ['takes the saved campaign', false, 'After the Battle'],
  ['keeps an edit made during the read', true, 'Edited'],
])('%s', async (_what, edits, name) => {
  useCampaignStore().setState({ campaign });
  useCampaignPersistenceStore.setState({
    campaignId: campaign.id,
    baseVersion: 1,
    dirty: false,
    saveState: 'saved',
  });
  storeCoopCampaignToken({
    matchId: 'session',
    playerId: 'host',
    wireToken: 'wire',
    displayName: 'Host',
  });
  let answer: (row: Response) => void = () => undefined;
  const row = new Promise<Response>((resolve) => (answer = resolve));
  global.fetch = jest.fn(async (url: RequestInfo | URL) =>
    String(url).includes('/battles') ? response({ battles: [] }) : row,
  ) as unknown as typeof fetch;

  renderHook(() => useCoopBattles(campaign.id, campaign.coopSession));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  await act(async () => {
    if (edits) {
      useCampaignStore().setState({
        campaign: { ...campaign, name: 'Edited' },
      });
      useCampaignPersistenceStore.getState().markDirty();
    }
    answer(
      response(
        buildSerializedCampaign(
          { ...campaign, name: 'After the Battle' },
          'server',
          2,
        ),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  expect(useCampaignStore().getState().campaign?.name).toBe(name);
  expect(useCampaignPersistenceStore.getState().dirty).toBe(edits);
});
