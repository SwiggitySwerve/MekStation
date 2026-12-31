/**
 * The host's GM corrections to repairs, salvage and parts are written to the
 * saved record only. A co-op guest's open campaign page re-reads that record
 * whenever the host's state changes, whichever page it is.
 */
import { act, renderHook } from '@testing-library/react';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import {
  isOpeningAnother,
  noteAskedFor,
} from '@/stores/campaign/campaignVisit';
import {
  deferGuestRecord,
  useGuestRecordDue,
} from '@/stores/campaign/guestRecordDue';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { useCampaignPageShell } from '../campaignPageShell';

const CAMPAIGN_ID = 'campaign-guest-record';
let mockRouteId = CAMPAIGN_ID;

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: mockRouteId },
    asPath: '/gameplay/campaigns/' + mockRouteId + '/repair-bay',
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
  afterEach(() => {
    mockRouteId = CAMPAIGN_ID;
    useGuestRecordDue.setState(null, true);
    useCampaignMirrorStore.getState().reset();
  });

  it('waits for the saved record when a hidden guest mirror changed, including another change during that read', async () => {
    const first = Promise.withResolvers<boolean>();
    const second = Promise.withResolvers<boolean>();
    const read = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    useCampaignStore().setState({
      campaign: {
        ...createCampaign('Guest', 'mercenary'),
        id: CAMPAIGN_ID,
        coopSession: {
          mode: 'guest',
          roomCode: 'ABC234',
          hostMatchId: 'match-record',
        },
      },
    });
    deferGuestRecord(CAMPAIGN_ID, 'match-record');
    const { result } = renderHook(() => useCampaignPageShell('Repair Bay'));
    expect(result.current.campaign).toBeNull();
    expect(result.current.isLoadingCampaign).toBe(true);
    await act(async () => {
      deferGuestRecord(CAMPAIGN_ID, 'match-record');
      first.resolve(true);
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.campaign).toBeNull();
    await act(async () => second.resolve(true));
    expect(result.current.campaign?.id).toBe(CAMPAIGN_ID);
    expect(useGuestRecordDue.getState()).toBeNull();
  });

  it('refreshes when the same mounted page returns from an already loaded solo campaign', async () => {
    const read = jest.fn().mockResolvedValue(true);
    useCampaignPersistenceStore.setState({ loadCampaign: read });
    const guest = {
      ...createCampaign('Guest', 'mercenary'),
      id: CAMPAIGN_ID,
      coopSession: {
        mode: 'guest' as const,
        roomCode: 'ABC234',
        hostMatchId: 'match-record',
      },
    };
    useCampaignStore().setState({ campaign: guest });
    const { result } = renderHook(() => useCampaignPageShell('Repair Bay'));
    await act(async () => undefined);
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => {
      mockRouteId = 'solo';
      useCampaignStore().setState({
        campaign: { ...createCampaign('Solo', 'mercenary'), id: 'solo' },
      });
      deferGuestRecord(CAMPAIGN_ID, 'match-record');
    });
    expect(result.current.campaign?.id).toBe('solo');
    await act(async () => {
      mockRouteId = CAMPAIGN_ID;
      useCampaignStore().setState({ campaign: guest });
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.campaign?.id).toBe(CAMPAIGN_ID);
    expect(useGuestRecordDue.getState()).toBeNull();
  });

  it('does not refresh the foreground guest because another campaign mirror changed', async () => {
    const read = openPage('guest');
    await act(async () => undefined);
    const before = read.mock.calls.length;
    await act(async () => {
      useCampaignMirrorStore.setState({
        campaign: createEmptyCampaignState('elsewhere'),
      });
    });
    expect(read).toHaveBeenCalledTimes(before);
  });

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

  it('stops the read of another campaign when the player is back on the open one', async () => {
    noteAskedFor('elsewhere', CAMPAIGN_ID);
    const loadCampaign = openPage('host');
    await act(async () => undefined);
    expect(isOpeningAnother(CAMPAIGN_ID)).toBe(false);
    expect(loadCampaign).not.toHaveBeenCalled();
  });
});
