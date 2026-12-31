/**
 * A solo launch belongs to the visit it was started in. Answered after the
 * player opened another campaign, or came back to this one, it changes no
 * campaign, saves none and opens no battle.
 */
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICampaign } from '@/types/campaign/Campaign';

import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { CampaignOwnedForceStaleError } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.ownedForces';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import { withLaunchedEncounter } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.helpers';
import {
  launchMissionFromPage,
  syncLaunchedMission,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import {
  CAMPAIGN_LEFT,
  noteAskedFor,
  whileStaying,
} from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    materializeCampaignMissionEncounter: jest.fn(),
  }),
);
jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(),
}));
jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => ({
  ...jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission'),
  fetchCanonicalCatalogSnapshot: jest.fn(async () => ({ status: 'loading' })),
}));
jest.mock('@/stores/campaign/campaignPilotRecords', () => ({
  syncCampaignPilotRecords: jest.fn(async () => true),
}));

const materialize = jest.mocked(materializeCampaignMissionEncounter);
let store: ReturnType<typeof useCampaignStore>;
const persistence = () => useCampaignPersistenceStore.getState();

const campaign = (id: string, note = ''): ICampaign => {
  const mission = createContract({
    id: `mission-${id}`,
    name: `Mission ${id}${note}`,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
  return {
    ...createCampaign(id, 'mercenary'),
    id,
    missions: new Map([[mission.id, mission]]),
  };
};
const open = (next: ICampaign) => store.getState().switchCampaign(next);
/** Every mission of the open campaign, with the encounters linked to it. */
const missions = () =>
  Array.from(store.getState().campaign!.missions.values(), (mission) => [
    mission.name,
    mission.scenarioIds,
  ]);

const goesTo = {
  'opened another campaign': () => open(campaign('B')),
  'left and returned': () => {
    open(campaign('B'));
    open(campaign('A', ' as saved later'));
  },
  'asked for another campaign that could not be read': () => {
    noteAskedFor('B', 'A');
    noteAskedFor(null);
  },
} as const;
type Went = keyof typeof goesTo;
const WAYS = Object.keys(goesTo) as Went[];

/** The campaigns the server was asked to save, with their missions. */
let saved: unknown[] = [];
let whileSaving: () => void = () => undefined;
const withdraw = jest.fn(async () => undefined);

beforeEach(() => {
  store = useCampaignStore();
  saved = [];
  whileSaving = () => undefined;
  withdraw.mockClear();
  jest
    .mocked(readCampaignLaunchHead)
    .mockReset()
    .mockResolvedValue({ kind: 'no-authoritative-stream' } as never);
  materialize.mockReset().mockResolvedValue({
    encounterId: 'enc-A',
    reused: true,
    missionScenarioIds: [],
  });
  open(campaign('A'));
  useCampaignPersistenceStore.setState({
    launchConflict: null,
    saveCampaign: jest.fn(async () => {
      saved.push([store.getState().campaign!.id, missions()]);
      whileSaving();
      return { status: 'saved' as const, record: {} as never };
    }),
  });
});
afterEach(() => {
  noteAskedFor(null);
  persistence().reset();
  resetCampaignStore();
});

async function launch(page = new AbortController()) {
  const router = { push: jest.fn(async () => true) };
  const setLaunchError = jest.fn();
  await launchMissionFromPage({
    campaign: store.getState().campaign,
    campaignKey: 'A',
    missionKey: 'mission-A',
    matchId: null,
    localChoice: 'deploy',
    readinessProjection: {
      canLaunch: true,
      units: [],
      selectedUnits: [],
      selectedRosterUnitIds: [],
      unresolvedBlockers: [],
    } as unknown as IMissionReadinessProjection,
    router,
    store,
    setLaunchError,
    setIsLaunching: jest.fn(),
    left: page.signal,
  });
  return { router, setLaunchError };
}

it('links the encounter, saves it and opens the battle for a player who stays', async () => {
  const { router, setLaunchError } = await launch();
  expect(saved).toEqual([['A', [['Mission A', ['enc-A']]]]]);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(setLaunchError).toHaveBeenLastCalledWith(null);
});

it('records the battle in the campaign that is still open once its page was left', async () => {
  const page = new AbortController();
  materialize.mockImplementationOnce(async () => {
    page.abort();
    return { encounterId: 'enc-A', reused: true, missionScenarioIds: [] };
  });
  const { router } = await launch(page);
  expect(saved).toEqual([['A', [['Mission A', ['enc-A']]]]]);
  expect(router.push).not.toHaveBeenCalled();
});

it('links no encounter it has taken back, even if the other campaign then fails to open', async () => {
  noteAskedFor('B', 'A');
  const isHere = whileStaying('A');
  expect(isHere()).toBe(false);
  noteAskedFor(null);
  expect(isHere()).toBe(true);
  // The same swing, inside a launch: B is read again while A stays wanted.
  materialize.mockImplementationOnce(async () => {
    noteAskedFor('B', 'B');
    return {
      encounterId: 'enc-A',
      reused: false,
      missionScenarioIds: [],
      withdraw,
    };
  });
  withdraw.mockImplementationOnce(async () => {
    noteAskedFor(null);
  });
  const { router } = await launch();
  expect(withdraw).toHaveBeenCalledTimes(1);
  expect(missions()).toEqual([['Mission A', []]]);
  expect(saved).toEqual([]);
  expect(router.push).not.toHaveBeenCalled();
});

describe.each(WAYS)('a player who %s', (went) => {
  it('gets nothing written by an encounter answered later', async () => {
    let there: unknown;
    materialize.mockImplementationOnce(async () => {
      goesTo[went]();
      there = missions();
      return {
        encounterId: 'enc-A',
        reused: false,
        missionScenarioIds: [],
        withdraw,
      };
    });
    const { router, setLaunchError } = await launch();
    expect(missions()).toEqual(there);
    expect(saved).toEqual([]);
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
    // What was created for the launch is not left behind on the server.
    expect(withdraw).toHaveBeenCalledTimes(1);
  });

  it('prepares no encounter, and keeps the conflict shown since', async () => {
    const conflict = { code: 'STALE_REVISION' } as never;
    jest.mocked(readCampaignLaunchHead).mockImplementationOnce(async () => {
      goesTo[went]();
      return { kind: 'no-authoritative-stream' } as never;
    });
    await launch();
    expect(materialize).not.toHaveBeenCalled();

    open(campaign('A'));
    const { syncCampaignPilotRecords } = jest.requireMock<{
      syncCampaignPilotRecords: jest.Mock;
    }>('@/stores/campaign/campaignPilotRecords');
    syncCampaignPilotRecords.mockImplementationOnce(async () => {
      goesTo[went]();
      persistence().reportLaunchConflict(conflict);
      return true;
    });
    await launch();
    expect(persistence().launchConflict).toBe(conflict);
  });

  it('opens no battle when the save is answered later', async () => {
    whileSaving = goesTo[went];
    const { router, setLaunchError } = await launch();
    expect(saved).toEqual([['A', [['Mission A', ['enc-A']]]]]);
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
  });

  it('sees no stale-launch conflict of the campaign they left', async () => {
    materialize.mockImplementationOnce(async () => {
      goesTo[went]();
      throw new CampaignOwnedForceStaleError(
        'STALE_REVISION' as never,
        'moved on',
        {
          branchId: 'root',
          revision: 9,
          effectiveGeneration: 1,
        } as never,
      );
    });
    const { setLaunchError } = await launch();
    expect(persistence().launchConflict).toBeNull();
    expect(setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
  });

  it.each(['before the first write', 'between the two saves'])(
    'has nothing saved to the server when it was %s',
    async (when) => {
      const linked = withLaunchedEncounter(
        store.getState().campaign!.missions.get('mission-A')!,
        'enc-A',
      );
      const isHere = whileStaying('A');
      let there: unknown;
      if (when === 'before the first write') {
        goesTo[went]();
        there = missions();
      } else {
        const { saveCampaign } = store.getState();
        jest
          .spyOn(store.getState(), 'saveCampaign')
          .mockImplementationOnce(async () => {
            const kept = await saveCampaign();
            goesTo[went]();
            there = missions();
            return kept;
          });
      }
      await expect(
        syncLaunchedMission({ store, isHere, change: () => linked }),
      ).rejects.toThrow(CAMPAIGN_LEFT);
      expect(saved).toEqual([]);
      expect(missions()).toEqual(there);
      jest.restoreAllMocks();
    },
  );

  it('gets nothing written by a co-op launch either', async () => {
    const a = {
      ...store.getState().campaign!,
      coopSession: createHostCoopSession('ROOM1', 'match-1'),
    };
    open(a);
    const linked = withLaunchedEncounter(a.missions.get('mission-A')!, 'enc-A');
    const isHere = whileStaying('A');
    goesTo[went]();
    const there = store.getState().campaign;
    await expect(
      syncLaunchedMission({ store, isHere, change: () => linked }),
    ).rejects.toThrow(CAMPAIGN_LEFT);
    expect(store.getState().campaign).toBe(there);
  });
});
