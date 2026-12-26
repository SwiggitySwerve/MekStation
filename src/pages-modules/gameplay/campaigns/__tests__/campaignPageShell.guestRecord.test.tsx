/**
 * The host's GM corrections to repairs, salvage and parts are written to the
 * saved record only. A co-op guest's open campaign page re-reads that record
 * whenever the host's state changes, whichever page it is.
 */
import { act, renderHook } from '@testing-library/react';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { useCampaignPageShell } from '../campaignPageShell';

const CAMPAIGN_ID = 'campaign-guest-record';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'campaign-guest-record' },
    asPath: '/gameplay/campaigns/campaign-guest-record/repair-bay',
  }),
}));

/** Opens a campaign page as `mode` and returns the record reads it makes. */
function openPage(mode: 'guest' | 'host'): jest.Mock {
  const loadCampaign = jest.fn(async () => true);
  useCampaignPersistenceStore.setState({ loadCampaign } as never);
  useCampaignStore().setState({
    campaign: {
      ...createCampaign('Guest Record Co.', 'mercenary'),
      id: CAMPAIGN_ID,
      coopSession: { mode, roomCode: 'ABC234', matchId: 'match-record' },
    },
  });
  renderHook(() => useCampaignPageShell('Repair Bay'));
  return loadCampaign;
}

/** The mirror takes a new state from the host. */
async function hostStateChanges(): Promise<void> {
  await act(async () => {
    useCampaignMirrorStore.setState({
      campaign: createEmptyCampaignState(CAMPAIGN_ID),
    });
  });
}

describe('campaign page shell, co-op guest record', () => {
  afterEach(() => useCampaignMirrorStore.getState().reset());

  it("re-reads the saved record on each change of the host's state", async () => {
    const loadCampaign = openPage('guest');
    await hostStateChanges();
    const before = loadCampaign.mock.calls.length;

    await hostStateChanges();

    expect(loadCampaign.mock.calls.length).toBe(before + 1);
    expect(loadCampaign).toHaveBeenLastCalledWith(
      CAMPAIGN_ID,
      expect.any(AbortSignal),
    );
  });

  it("leaves the host's record alone", async () => {
    const loadCampaign = openPage('host');
    await hostStateChanges();
    const before = loadCampaign.mock.calls.length;

    await hostStateChanges();

    expect(loadCampaign.mock.calls.length).toBe(before);
  });
});
