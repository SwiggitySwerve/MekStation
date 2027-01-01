/**
 * A solo launch waits for the server while the player goes on in the same
 * campaign, or another window saves it. It adds its own battle to the campaign
 * as it is by then, or, when the battle no longer fits, nothing at all.
 */
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { CampaignGoneBack } from '@/types/campaign/BattleCorrection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract, IMission } from '@/types/campaign/Mission';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { ALREADY_FOUGHT } from '@/lib/campaign/contracts/contractBattles';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  launchMissionFromPage,
  syncLaunchedMission,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { CAMPAIGN_LEFT, whileStaying } from '@/stores/campaign/campaignVisit';
import {
  saveHostChoice,
  declineContractBattle,
} from '@/stores/campaign/contractBattleActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    materializeCampaignMissionEncounter: jest.fn(),
  }),
);
jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(async () => ({
    kind: 'no-authoritative-stream',
  })),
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
const CHANGED = expect.stringContaining('This mission changed while');
const contractOf = (
  id: string,
  change: Partial<IContract> = {},
): IContract => ({
  ...createContract({
    id,
    name: id,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  }),
  ...change,
});
const battleOf = (id: string): IContractBattle => ({
  id,
  forceId: 'lance',
  role: CombatRole.FRONTLINE,
  enemy: 'liao',
  scenarioType: 'probe',
  conditions: {
    light: 'daylight',
    weather: 'clear',
    wind: 'none',
    gravity: 1,
    temperature: 20,
    atmosphere: 'standard',
  },
  strengthPercent: 100,
  offeredOn: '3025-06-12',
  dueOn: '3025-06-19',
});

let store: ReturnType<typeof useCampaignStore>;
let saved: { id: string; missions: Record<string, IMission> }[] = [];
const withdraw = jest.fn(async () => undefined);
const live = () => store.getState().campaign!;
const mission = (id = 'war') => live().missions.get(id) as IContract;
/** As every action of the player changes a mission. */
const put = (id: string, change: Partial<IContract>) =>
  void saveHostChoice(({ missions }) => ({
    missions: new Map(missions).set(id, { ...mission(id), ...change }),
  }));
/** What another window saved: the campaign is read again, in the same visit. */
const readAgain = (missions: readonly IMission[], rest = {}) =>
  store.getState().switchCampaign(
    {
      ...live(),
      ...rest,
      missions: new Map(missions.map((one) => [one.id, one])),
    },
    'server',
  );

/** A campaign whose contract `war` offers these battles; none, an own fight. */
function open(battles?: readonly IContractBattle[], rest = {}) {
  const missions = [
    contractOf('war', battles && { battles }),
    contractOf('other', { battles: [battleOf('other-1')] }),
  ];
  const campaign: ICampaign = {
    ...createCampaign('A', 'mercenary'),
    id: 'A',
    missions: new Map(missions.map((one) => [one.id, one])),
    ...rest,
  };
  store.getState().switchCampaign(campaign);
}

beforeEach(() => {
  store = useCampaignStore();
  saved = [];
  withdraw.mockClear();
  materialize.mockReset().mockResolvedValue({
    encounterId: 'enc-new',
    reused: false,
    missionScenarioIds: [],
    withdraw,
  });
  useCampaignPersistenceStore.setState({
    saveCampaign: jest.fn(async () => {
      const { id, missions } = live();
      saved.push({ id, missions: Object.fromEntries(missions) });
      return { status: 'saved' as const, record: {} as never };
    }),
  });
});
afterEach(() => {
  store.setState({ dayAdvanceInFlight: false, pendingBattleOutcomes: [] });
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

/** Launches `war`; `meanwhile` happens while the server prepares the battle. */
async function launch(
  meanwhile: () => void = () => undefined,
  hosted: { readonly matchId?: string; readonly contributions?: [] } = {},
) {
  materialize.mockImplementationOnce(async () => {
    meanwhile();
    return {
      encounterId: 'enc-new',
      reused: false,
      missionScenarioIds: [],
      withdraw,
    };
  });
  const router = { push: jest.fn(async () => true) };
  const setLaunchError = jest.fn();
  await launchMissionFromPage({
    campaign: live(),
    campaignKey: 'A',
    missionKey: 'war',
    battleKey: 'war-1',
    matchId: null,
    ...hosted,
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
    left: new AbortController().signal,
  });
  return { router, setLaunchError };
}

const WEEKLY = [battleOf('war-1'), battleOf('war-2')];

const UNSUPPORTED = expect.stringContaining(
  'cannot read the rules of this contract',
);

it.each([LIFECYCLE_RULES_READER_MAX + 1, 0])(
  'does not launch an engagement in place of a contract with rules version %s',
  async (lifecycleRulesVersion) => {
    open(WEEKLY);
    readAgain([{ ...mission(), lifecycleRulesVersion } as IContract]);
    const before = live();
    const { router, setLaunchError } = await launch();
    expect(live()).toBe(before);
    expect(materialize).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(UNSUPPORTED);
  },
);

it('keeps a personal engagement separate from a replaced weekly encounter', async () => {
  const weekly = {
    ...battleOf('weekly'),
    encounterId: 'week-1',
    refusedOn: '3025-06-20',
  };
  open([weekly]);
  put('war', { scenarioIds: ['week-1'] });
  const linked = {
    ...weekly,
    encounterId: 'week-2',
    replacedEncounterIds: ['week-1'],
  };
  const { router, setLaunchError } = await launch(() => {
    put('war', { scenarioIds: ['week-2', 'week-1'], battles: [linked] });
  });
  expect(setLaunchError).toHaveBeenLastCalledWith(null);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(mission().scenarioIds).toEqual(['enc-new', 'week-2', 'week-1']);
  expect(mission().battles).toEqual([linked]);
  expect(withdraw).not.toHaveBeenCalled();
});

describe('what changed while the battle was prepared stays', () => {
  it.each<[string, readonly IContractBattle[] | undefined, () => void]>([
    [
      'another battle declined and another contract renamed',
      WEEKLY,
      () => {
        expect(declineContractBattle('war', 'war-2')).toMatchObject({
          applied: true,
        });
        put('other', { name: 'Renamed' });
      },
    ],
    [
      'the contract itself renamed, and a new one signed',
      undefined,
      () => {
        put('war', { name: 'Renamed' });
        put('new', contractOf('new'));
      },
    ],
    [
      'a copy another window saved, without the other contract',
      WEEKLY,
      () =>
        readAgain([
          { ...mission(), name: 'Renamed', battles: [WEEKLY[0]] } as IContract,
          contractOf('new'),
        ]),
    ],
  ])('%s', async (_what, battles, meanwhile) => {
    open(battles);
    let there: Record<string, IMission> = {};
    const { router, setLaunchError } = await launch(() => {
      meanwhile();
      there = Object.fromEntries(live().missions);
    });
    expect(setLaunchError).toHaveBeenLastCalledWith(null);
    const { war, ...others } = Object.fromEntries(live().missions);
    const { war: before, ...othersBefore } = there;
    expect(others).toEqual(othersBefore);
    expect(war).toEqual({
      ...before,
      scenarioIds: ['enc-new'],
      updatedAt: expect.any(String),
      ...(battles && {
        battles: (before as IContract).battles!.map((one) =>
          one.id === 'war-1' ? { ...one, encounterId: 'enc-new' } : one,
        ),
      }),
    });
    expect(saved).toEqual([{ id: 'A', missions: { war, ...others } }]);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(withdraw).not.toHaveBeenCalled();
  });
});

describe('a battle that no longer fits is taken back', () => {
  const result = { matchId: 'match-1', result: 'victory' } as never;
  const counted = {
    termDays: 90,
    results: [result],
    installments: { paidThrough: 0, creditedCents: 0 },
  };
  const replace = (change: Partial<IContractBattle>) =>
    put('war', {
      battles: mission().battles!.map((one) =>
        one.id === 'war-1' ? { ...one, ...change } : one,
      ),
    });
  it.each<
    [string, readonly IContractBattle[] | undefined, () => void, unknown?]
  >([
    [
      'declined',
      WEEKLY,
      () =>
        expect(declineContractBattle('war', 'war-1')).toMatchObject({
          applied: true,
        }),
    ],
    [
      'settled',
      WEEKLY,
      () => {
        replace({ matchId: 'match-1' });
        put('war', { lifecycle: counted });
      },
    ],
    [
      'fought, with a result that waits',
      WEEKLY,
      () =>
        store.setState({
          pendingBattleOutcomes: [
            { matchId: 'match-1', scenarioId: 'war-1' } as ICombatOutcome,
          ],
        }),
      expect.stringContaining(ALREADY_FOUGHT),
    ],
    ['sent to another force', WEEKLY, () => replace({ forceId: 'far' })],
    [
      'launched in another window',
      WEEKLY,
      () => replace({ encounterId: 'enc-theirs' }),
    ],
    [
      'of an own engagement launched in another window',
      undefined,
      () => put('war', { scenarioIds: ['enc-theirs'] }),
    ],
    [
      'of an own engagement that was fought',
      undefined,
      () => put('war', { lifecycle: counted }),
    ],
    [
      'of an own engagement whose last result was taken back',
      undefined,
      () =>
        void saveHostChoice(() => ({
          battleCorrections: [
            { lost: { battleIds: ['match-0'] } } as unknown as CampaignGoneBack,
          ],
        })),
    ],
    [
      'of a contract that ended',
      undefined,
      () => put('war', { status: MissionStatus.SUCCESS }),
    ],
    ['of a contract that is gone', WEEKLY, () => readAgain([mission('other')])],
    [
      'of a contract that now requires a newer reader',
      WEEKLY,
      () =>
        readAgain([
          {
            ...mission(),
            lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1,
          } as IContract,
        ]),
      UNSUPPORTED,
    ],
    [
      'of an engagement whose contract is now unreadable',
      undefined,
      () =>
        readAgain([{ ...mission(), lifecycleRulesVersion: 0 } as IContract]),
      UNSUPPORTED,
    ],
    [
      'prepared while a day is being advanced',
      WEEKLY,
      () => store.setState({ dayAdvanceInFlight: true }),
      expect.stringContaining('Wait for the campaign clock'),
    ],
    [
      'prepared before its campaign was hosted',
      WEEKLY,
      () =>
        readAgain(Array.from(live().missions.values()), {
          coopSession: createHostCoopSession('ROOM1', 'm-1'),
        }),
      expect.stringContaining('The co-op session of this campaign changed'),
    ],
  ])('%s', async (_what, battles, meanwhile, words = CHANGED) => {
    open(battles);
    let there: ICampaign | undefined;
    const { router, setLaunchError } = await launch(() => {
      meanwhile();
      there = live();
    });
    expect(live()).toBe(there);
    expect(saved).toEqual([]);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(words);
  });
});

describe('a listener that acts on the first write', () => {
  /** Runs once, inside the write that links the encounter. */
  const onLink = (act: () => void) => {
    const stop = store.subscribe(({ campaign }) => {
      if (!campaign?.missions.get('war')?.scenarioIds.includes('enc-new'))
        return;
      stop();
      act();
    });
  };
  const COOP = { coopSession: createHostCoopSession('ROOM1', 'm-1') };
  const openB = (rest = {}) =>
    store.getState().switchCampaign({
      ...createCampaign('B', 'mercenary'),
      ...rest,
      id: 'B',
      missions: new Map([['own', contractOf('own')]]),
    });

  it.each(['solo', 'co-op'])(
    'and opens another campaign gets nothing of a %s one',
    async (kind) => {
      open(WEEKLY);
      let error: unknown;
      if (kind === 'solo') {
        onLink(() => openB());
        const { router, setLaunchError } = await launch();
        expect(router.push).not.toHaveBeenCalled();
        [error] = setLaunchError.mock.lastCall!;
      } else {
        open(WEEKLY, COOP);
        saved = [];
        const changeRoster = jest.fn();
        onLink(() => openB());
        error = await syncLaunchedMission({
          store,
          isHere: whileStaying('A'),
          change: () => ({ ...mission(), scenarioIds: ['enc-new'] }),
          changeRoster,
        }).catch(({ message }) => message);
        expect(changeRoster).not.toHaveBeenCalled();
      }
      expect(error).toBe(CAMPAIGN_LEFT);
      expect(Array.from(live().missions.keys())).toEqual(['own']);
      expect(
        store
          .getState()
          .getMissionsStore()!
          .getState()
          .getAllMissions()
          .map(({ id }) => id),
      ).toEqual(['own']);
      expect(saved).toEqual([]);
      // The mission has its encounter by now, so that is not taken back.
      expect(withdraw).not.toHaveBeenCalled();
    },
  );

  it('and opens another campaign on the roster change saves nothing there', async () => {
    open(WEEKLY);
    const change = () => ({ ...mission(), scenarioIds: ['enc-new'] });
    await expect(
      syncLaunchedMission({
        store,
        isHere: whileStaying('A'),
        change,
        changeRoster: () => openB(COOP),
      }),
    ).rejects.toThrow(CAMPAIGN_LEFT);
    expect(saved).toEqual([]);
  });

  it('and changes the mission again keeps that change', async () => {
    open(WEEKLY);
    onLink(() => put('war', { name: 'Renamed' }));
    await launch();
    expect(saved).toHaveLength(1);
    expect(saved[0].missions.war).toMatchObject({
      name: 'Renamed',
      scenarioIds: ['enc-new'],
    });
    expect(mission().name).toBe('Renamed');
  });
});

it('launches no hosted battle whose result waits to be applied', async () => {
  open(WEEKLY, { coopSession: createHostCoopSession('ROOM1', 'match-1') });
  store.setState({
    pendingBattleOutcomes: [
      { matchId: 'alone', scenarioId: 'war-1' } as ICombatOutcome,
    ],
  });
  const { router, setLaunchError } = await launch(undefined, {
    matchId: 'match-1',
    contributions: [],
  });
  expect(setLaunchError).toHaveBeenLastCalledWith(
    expect.stringContaining(ALREADY_FOUGHT),
  );
  expect(router.push).not.toHaveBeenCalled();
});
