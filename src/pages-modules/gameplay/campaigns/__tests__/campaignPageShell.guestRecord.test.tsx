/**
 * The host's GM corrections to repairs, salvage and parts are written to the
 * saved record only. A co-op guest's open campaign page re-reads that record
 * whenever the host's state changes, whichever page it is.
 */
import { act, renderHook } from '@testing-library/react';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  isOpeningAnother,
  noteAskedFor,
} from '@/stores/campaign/campaignVisit';
import {
  deferGuestRecord,
  useGuestRecordDue,
} from '@/stores/campaign/guestRecordDue';
import { openCampaignForBattle } from '@/stores/campaign/openCampaignForBattle';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { useCampaignPageShell } from '../campaignPageShell';

const CAMPAIGN_ID = 'campaign-guest-record';
let mockRouteId = CAMPAIGN_ID;
const { loadCampaign: readFromServer } = useCampaignPersistenceStore.getState();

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

describe('campaign page shell, back on the open campaign while a battle waits', () => {
  const usual = global.fetch;
  const saved = buildPopulatedCampaign();
  const openId = () => useCampaignStore().getState().campaign?.id;
  const persistence = () => useCampaignPersistenceStore.getState();
  const calls: string[] = [];
  /** What the next reads of the open campaign wait for. */
  let ownAnswer: Promise<void> | undefined;
  /** What the server answers a save with. */
  let saveStatus = 200;

  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    persistence().reset();
    useCampaignRosterStore.getState().reset();
    resetCampaignStore();
    localStorage.clear();
    global.fetch = usual;
    mockRouteId = CAMPAIGN_ID;
  });

  const openPageOf = async (id: string) => {
    mockRouteId = id;
    const page = renderHook(() => useCampaignPageShell('Repair Bay'));
    await act(async () => undefined);
    return page;
  };

  /** Leaves the open campaign's page, still being read, for a battle of `second`. */
  async function leaveForBattle(kind: 'guest' | 'reloaded solo') {
    ownAnswer = undefined;
    saveStatus = 200;
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const id = String(url).split('/').at(-1) ?? '';
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${id}`);
      if (id === CAMPAIGN_ID && method === 'GET') await ownAnswer;
      const coopSession =
        kind === 'guest' && id === CAMPAIGN_ID
          ? { mode: 'guest' as const, roomCode: 'ABC234', hostMatchId: 'm' }
          : undefined;
      const status = method === 'PUT' ? saveStatus : 200;
      return {
        ok: status === 200,
        status,
        headers: new Headers(),
        json: async () =>
          buildSerializedCampaign(
            { ...saved, id, coopSession },
            'device',
            // A save is answered with the next version.
            method === 'PUT' ? 5 : 4,
            {
              campaignId: id,
              units: [],
              pilots: [],
              missions: [],
              activeMissionId: null,
              missionCount: 0,
            },
          ),
      } as Response;
    }) as unknown as typeof fetch;
    useCampaignPersistenceStore.setState({ loadCampaign: readFromServer });
    await persistence().loadCampaign(CAMPAIGN_ID);
    if (kind === 'reloaded solo') {
      useCampaignStore().setState({ rehydratedCampaignId: CAMPAIGN_ID });
      useCampaignPersistenceStore.setState({ baseVersion: 0 });
    }
    const own = Promise.withResolvers<void>();
    ownAnswer = own.promise;
    calls.length = 0;
    (await openPageOf(CAMPAIGN_ID)).unmount();
    expect(calls).toEqual([`GET ${CAMPAIGN_ID}`]);
    const battle = openCampaignForBattle('second');
    await act(async () => undefined);
    expect(calls).not.toContain('GET second');
    /**
     * Ends the open campaign's reads and lets everything finish. When the
     * connection was lost, its save fails too.
     */
    const finish = (end = 'answered') =>
      act(async () => {
        if (end === 'answered') own.resolve();
        else {
          saveStatus = 503;
          own.reject(new TypeError('Failed to fetch'));
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    return { battle, finish };
  }

  it.each([
    ['guest', 'answered'],
    ['guest', 'lost'],
    ['reloaded solo', 'answered'],
    ['reloaded solo', 'lost'],
  ] as const)(
    'keeps the %s campaign on its page and does not open the battle, its own read %s',
    async (kind, end) => {
      const { battle, finish } = await leaveForBattle(kind);
      const page = await openPageOf(CAMPAIGN_ID);
      await finish(end);
      expect(await battle).toBe(false);
      expect(calls).not.toContain('GET second');
      expect(openId()).toBe(CAMPAIGN_ID);
      expect(page.result.current.campaign?.id).toBe(CAMPAIGN_ID);
      expect(page.result.current.isLoadingCampaign).toBe(false);
      // The page read the server's record again, as it does on every visit.
      expect(
        calls.filter((call) => call === `GET ${CAMPAIGN_ID}`),
      ).toHaveLength(2);
      if (end === 'answered') expect(persistence().saveState).toBe('saved');
      page.unmount();
    },
  );

  it('opens the battle when the guest does not come back', async () => {
    const { battle, finish } = await leaveForBattle('guest');
    await finish();
    expect(await battle).toBe(true);
    expect(openId()).toBe('second');
  });

  it('opens the battle when the guest goes back and then to it again', async () => {
    const { battle, finish } = await leaveForBattle('guest');
    (await openPageOf(CAMPAIGN_ID)).unmount();
    const again = openCampaignForBattle('second');
    await finish();
    expect(await Promise.all([battle, again])).toEqual([false, true]);
    expect(openId()).toBe('second');
  });
});
