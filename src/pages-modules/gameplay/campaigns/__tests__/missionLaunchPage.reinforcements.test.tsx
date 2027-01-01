/**
 * A solo launch that sends a force from elsewhere: it rolls and saves first,
 * waits for the player, and then opens the battle by the saved result.
 */
import { fireEvent, render, renderHook, screen } from '@testing-library/react';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  IContractBattle,
  IReinforcementResult,
} from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  openBattles,
  refusedBattles,
} from '@/lib/campaign/contracts/contractBattles';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  type ReinforcementRoll,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';
import { readyCanonicalCatalog } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  buildMissionReadinessProjection,
  type IMissionReadinessProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { commandRoster } from '@/stores/campaign/campaignForceActions';
import { CAMPAIGN_LEFT, noteAskedFor } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, isContract } from '@/types/campaign/Mission';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';

import {
  type CampaignPageStore,
  launchMissionFromPage,
} from '../missionLaunchPage.launch';
import { ReinforcementResults } from '../ReinforcementResults';
import { useReinforcementTerms } from '../useReinforcementTerms';

jest.mock('@/stores/campaign/campaignPilotRecords', () => ({
  syncCampaignPilotRecords: jest.fn(async () => true),
}));
jest.mock('@/lib/campaign/readiness/assignedDesignAdmission', () => ({
  readLaunchAssignedDesigns: jest.fn(async () => undefined),
}));
jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => ({
  ...jest.requireActual<object>(
    '@/lib/campaign/readiness/canonicalCatalogAdmission',
  ),
  fetchCanonicalCatalogSnapshot: jest.fn(async () => ({ status: 'ready' })),
}));
jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(async () => ({})),
}));
jest.mock('@/lib/campaign/encounter/requestLaunchAuthority', () => ({
  ...jest.requireActual<object>(
    '@/lib/campaign/encounter/requestLaunchAuthority',
  ),
  resolveLaunchForces: jest.fn(async () => undefined),
}));
jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({ materializeCampaignMissionEncounter: jest.fn() }),
);
// How fast the designs are is not what these tests are about.
jest.mock('@/lib/campaign/encounter/missionArrivals', () => ({
  ...jest.requireActual<object>('@/lib/campaign/encounter/missionArrivals'),
  readArrivalSpeeds: jest.fn(async () => new Map()),
}));
const materialize = jest.mocked(materializeCampaignMissionEncounter);

const lance = (id: string, name: string): IForce => ({
  id,
  name,
  subForceIds: [],
  unitIds: [`${id}-1`],
  forceType: ForceRole.STANDARD,
  formationLevel: FormationLevel.LANCE,
  createdAt: '3025-01-01T00:00:00.000Z',
  updatedAt: '3025-01-01T00:00:00.000Z',
});

/** A campaign in a store that keeps what a launch saves. */
function openCampaign(
  battleId = 'scn-1',
  options: Partial<ICampaign['options']> = {},
  offered: Partial<IContractBattle> = {},
) {
  let campaign: ICampaign = {
    ...createCampaign('Gray Dawn', 'mercenary', {
      reinforcementsArriveLater: true,
      ...options,
    }),
    id: 'campaign-1',
    rngSeed: 7,
    forces: new Map([
      ['near', lance('near', 'Near Lance')],
      ['far', lance('far', 'Far Lance')],
    ]),
    missions: new Map([
      [
        'contract-1',
        {
          ...createContract({
            id: 'contract-1',
            name: 'Border Raid',
            employerId: 'davion',
            targetId: 'liao',
            status: MissionStatus.ACTIVE,
          }),
          battles: [
            {
              id: battleId,
              forceId: 'near',
              dueOn: '3025-02-01',
              ...offered,
            } as IContractBattle,
          ],
        },
      ],
    ]),
  };
  const saves: string[] = [];
  let onUpdate = () => undefined as void;
  const store = {
    getState: () => ({
      campaign,
      pendingBattleOutcomes: [],
      updateCampaign: (change: Partial<ICampaign>) => {
        campaign = { ...campaign, ...change };
        onUpdate();
      },
      getMissionsStore: () => undefined,
      saveCampaign: async () => ({ committed: true }),
    }),
  } as unknown as CampaignPageStore;
  useCampaignPersistenceStore.setState({
    saveCampaign: jest.fn(async () => {
      saves.push('saved');
      return { status: 'saved' as const, record: {} as never };
    }),
  });
  const contract = () => {
    const mission = campaign.missions.get('contract-1')!;
    if (!isContract(mission)) throw new Error('not a contract');
    return mission;
  };
  const battle = () => contract().battles![0];
  const router = { push: jest.fn(async () => true) };
  const onReinforcementsRolled = jest.fn();
  const setLaunchError = jest.fn();
  const launch = (sent: readonly string[], blocked: readonly string[] = []) =>
    launchMissionFromPage({
      campaign,
      campaignKey: campaign.id,
      missionKey: 'contract-1',
      battleKey: battleId,
      matchId: null,
      localChoice: 'deploy',
      readinessProjection: {
        canLaunch: true,
        selectedRosterUnitIds: sent,
        selectedUnits: sent.map((unitId) => ({
          unit: useCampaignRosterStore
            .getState()
            .units.find((unit) => unit.unitId === unitId),
        })),
        units: ['near-1', 'far-1'].map((unitId) => ({
          unit: { unitId },
          status: blocked.includes(unitId) ? 'blocked' : 'eligible',
        })),
      } as unknown as IMissionReadinessProjection,
      router,
      store,
      setLaunchError,
      setIsLaunching: jest.fn(),
      left: new AbortController().signal,
      onReinforcementsRolled,
    });
  /** The units the page still sends of those chosen, and whether they can go. */
  const page = (chosen: readonly string[]) => {
    const roster = useCampaignRosterStore.getState();
    const units =
      roster.units.length > 0
        ? roster.units
        : ['near-1', 'far-1'].map(
            (unitId) =>
              ({
                unitId,
                unitRef: 'atlas-as7-d',
                readiness: 'Ready',
              }) as IRosterUnitProjection,
          );
    const { result } = renderHook(() =>
      useReinforcementTerms(campaign, 'contract-1', battle(), units),
    );
    return buildMissionReadinessProjection({
      campaignId: campaign.id,
      mission: contract(),
      units,
      pilots: roster.pilots,
      catalog: readyCanonicalCatalog(['atlas-as7-d']),
      selectedRosterUnitIds: chosen,
      unreachable: result.current.unreachable,
      committed: result.current.committed,
    });
  };
  return {
    page,
    campaign: () => campaign,
    contract,
    battle,
    launch,
    onReinforcementsRolled,
    router,
    saves,
    setLaunchError,
    onUpdate: (act: () => void) => {
      onUpdate = act;
    },
  };
}

beforeEach(() => {
  useCampaignRosterStore.setState({
    units: ['near', 'far'].map(
      (id) =>
        ({
          unitId: `${id}-1`,
          unitName: `${id} 'Mech`,
          unitRef: 'atlas-as7-d',
          pilotId: `${id}-pilot`,
          readiness: 'Ready',
        }) as IRosterUnitProjection,
    ),
    pilots: ['near', 'far'].map(
      (id) =>
        ({
          pilotId: `${id}-pilot`,
          pilotName: id,
          rankIndex: 0,
          status: CampaignPilotStatus.Active,
          wounds: 0,
          recoveryTime: 0,
        }) as ICampaignRosterEntry,
    ),
  });
  materialize.mockReset();
  materialize.mockResolvedValue({
    encounterId: 'encounter-1',
    reused: false,
    missionScenarioIds: ['encounter-1'],
  });
});

afterEach(() => useCampaignRosterStore.setState({ units: [], pilots: [] }));

it('saves the roll and waits before it opens the battle', async () => {
  const page = openCampaign();
  await page.launch(['near-1', 'far-1']);
  expect(page.setLaunchError).toHaveBeenLastCalledWith(null);
  expect(page.onReinforcementsRolled).toHaveBeenCalledWith(['far']);
  expect(materialize).not.toHaveBeenCalled();
  expect(page.router.push).not.toHaveBeenCalled();
  expect(page.saves).toHaveLength(1);
  const rolled = page.battle()!.reinforcements!;
  expect(rolled).toEqual({
    far: expect.objectContaining({ unitIds: ['far-1'] }),
  });

  await page.launch(['near-1', 'far-1']);
  // The next launch rolls nothing and opens the battle.
  expect(page.onReinforcementsRolled).toHaveBeenCalledTimes(1);
  expect(page.router.push).toHaveBeenCalledTimes(1);
  expect(page.battle()).toMatchObject({
    encounterId: 'encounter-1',
    reinforcements: rolled,
  });
});

it('opens the battle at once when nobody comes from elsewhere', async () => {
  const page = openCampaign();
  await page.launch(['near-1']);
  expect(page.onReinforcementsRolled).not.toHaveBeenCalled();
  expect(page.router.push).toHaveBeenCalledTimes(1);
  expect(page.saves).toHaveLength(1);
  // A force added to a later launch still rolls.
  expect(page.battle()!.reinforcements).toEqual({});
  await page.launch(['near-1', 'far-1']);
  expect(page.onReinforcementsRolled).toHaveBeenCalledWith(['far']);
});

/** A battle for which the dice give the far lance such a roll. */
function battleWhere(wanted: (roll: ReinforcementRoll) => boolean): string {
  for (let index = 1; ; index += 1) {
    const id = `scn-${index}`;
    const one = openCampaign(id);
    const terms = reinforcementTerms(
      one.campaign(),
      'contract-1',
      one.battle(),
      commandRoster(),
    )!;
    if (wanted(terms.roll('far'))) return id;
  }
}

describe('a force the enemy caught', () => {
  const fatigueOf = (pilotId: string) =>
    useCampaignRosterStore
      .getState()
      .pilots.find((entry) => entry.pilotId === pilotId)?.fatigue;

  it('gets a battle of its own and leaves the first one', async () => {
    const mission = openCampaign(
      battleWhere(({ result }) => result === 'intercepted'),
    );
    await mission.launch(['near-1', 'far-1']);
    expect(mission.setLaunchError).toHaveBeenLastCalledWith(null);
    expect(mission.saves).toHaveLength(1);
    const { battles } = mission.contract();
    expect(battles).toHaveLength(2);
    expect(battles![1]).toMatchObject({
      forceId: 'far',
      interceptedFrom: { battleId: mission.battle().id, unitIds: ['far-1'] },
    });
    // The first battle goes on without it, and offers no second interception.
    expect(mission.page(['near-1', 'far-1']).selectedRosterUnitIds).toEqual([
      'near-1',
    ]);
    await mission.launch(['near-1']);
    expect(mission.router.push).toHaveBeenCalledTimes(1);
    expect(mission.contract().battles).toHaveLength(2);
    expect(fatigueOf('far-pilot')).toBeUndefined();
  });

  // The page may still be fetching the star map, which the site is drawn from.
  it('is caught near the site of the first battle, whether the map is there or not', async () => {
    const profile = siteProfile(
      undefined,
      1,
      { climate: 'temperate', landform: 'plain' },
      8,
    );
    const site = { profile, seed: 1, siteNumber: 1, generatorVersion: 1 };
    const mission = openCampaign(
      battleWhere(({ result }) => result === 'intercepted'),
      {},
      { site },
    );
    expect(isStarMapLoaded()).toBe(false);
    await mission.launch(['near-1', 'far-1']);
    expect(mission.setLaunchError).toHaveBeenLastCalledWith(null);
    expect(mission.battle().site).toEqual(site);
    expect(mission.contract().battles![1]!.site).toMatchObject({
      siteNumber: 1,
      profile: { climate: 'temperate', latitude: profile.latitude },
    });
  });

  it.each([
    [true, 1],
    [false, undefined],
  ])('tires those who got away with fatigue %s, once', async (on, fatigue) => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: on },
    );
    await mission.launch(['near-1', 'far-1']);
    await mission.launch(['near-1', 'far-1']);
    expect(mission.battle().reinforcements!.far).toMatchObject({
      result: 'late',
      evaded: true,
    });
    expect(fatigueOf('far-pilot')).toBe(fatigue);
    expect(fatigueOf('near-pilot')).toBeUndefined();
  });

  it('tires nobody and saves no roll while another campaign is being opened', async () => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: true },
    );
    noteAskedFor('campaign-2', 'campaign-1');
    try {
      await mission.launch(['near-1', 'far-1']);
    } finally {
      noteAskedFor(null);
    }
    expect(mission.setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
    expect(fatigueOf('far-pilot')).toBeUndefined();
    expect(mission.battle().reinforcements).toBeUndefined();
    expect(mission.saves).toEqual([]);
  });

  it('tires nobody of the campaign that a listener opens on the roll', async () => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: true },
    );
    mission.onUpdate(() => noteAskedFor('campaign-2', 'campaign-1'));
    try {
      await mission.launch(['near-1', 'far-1']);
    } finally {
      noteAskedFor(null);
    }
    expect(mission.setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
    expect(fatigueOf('far-pilot')).toBeUndefined();
    expect(mission.saves).toEqual([]);
  });

  it('tires them once and saves the roll when the browser storage is full', async () => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: true },
    );
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('no room', 'QuotaExceededError');
      });
    try {
      await mission.launch(['near-1', 'far-1']);
      await mission.launch(['near-1', 'far-1']);
    } finally {
      full.mockRestore();
    }
    expect(fatigueOf('far-pilot')).toBe(1);
    expect(mission.battle().reinforcements!.far).toMatchObject({
      evaded: true,
    });
    expect(mission.router.push).toHaveBeenCalledTimes(1);
  });

  it('tires them once when the save of the roll fails and is tried again', async () => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: true },
    );
    jest
      .mocked(useCampaignPersistenceStore.getState().saveCampaign)
      .mockResolvedValueOnce({ status: 'error', errorMessage: 'no answer' });
    await mission.launch(['near-1', 'far-1']);
    expect(mission.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('no answer'),
    );
    await mission.launch(['near-1', 'far-1']);
    expect(mission.router.push).toHaveBeenCalledTimes(1);
    expect(fatigueOf('far-pilot')).toBe(1);
  });

  it('goes on without a crew whose escape sent it on leave', async () => {
    const mission = openCampaign(
      battleWhere(({ evaded }) => evaded === true),
      { useFatigue: true, fatigueLeaveThreshold: 1 },
    );
    await mission.launch(['near-1', 'far-1']);
    const after = mission.page(['near-1', 'far-1']);
    expect(after.selectedRosterUnitIds).toEqual(['near-1']);
    expect(after.unresolvedBlockers).toEqual([]);
    render(
      <ReinforcementResults
        forces={['far']}
        battle={mission.battle()}
        campaign={mission.campaign()}
        units={after.units}
        canLaunch={after.canLaunch}
        waitingForMap={false}
        battleHref={(id) => id}
        onClose={jest.fn()}
        onLaunch={jest.fn()}
      />,
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /got away, and its crews are more tired.far 'Mech stays behind. far is on leave and cannot deploy./,
    );
    expect(screen.getByRole('button', { name: 'Go to Battle' })).toBeVisible();
  });
});

it('lets only the caught force fight its battle, also once the option is off', () => {
  const mission = openCampaign();
  const battle: IContractBattle = {
    ...mission.battle(),
    interceptedFrom: { battleId: 'scn-0', unitIds: ['far-1'] },
  };
  const terms = reinforcementTerms(
    { ...mission.campaign(), options: createCampaign('Off', 'x').options },
    'contract-1',
    battle,
    commandRoster(),
  );
  expect(terms?.refusalOf('near-1')).toBeTruthy();
  expect(terms?.refusalOf('far-1')).toBeUndefined();
});

it.each([
  ['fit', [], ['near-1']],
  ['unfit', ['near-1'], []],
])(
  'measures the enemy against the battle’s own lance when it is %s, sent or not',
  async (_, blocked, measured) => {
    const mission = openCampaign(
      battleWhere(({ result }) => result === 'onTime'),
    );
    // The first launch rolls for the other force, the second opens the battle.
    await mission.launch(['far-1'], blocked);
    await mission.launch(['far-1'], blocked);
    const { rosterUnits, ownLance } = materialize.mock.calls[0][0];
    expect(rosterUnits).toMatchObject([{ unitId: 'far-1' }]);
    expect(ownLance).toEqual(measured.map((unitId) => ({ unitId })));
  },
);

describe('a force that was turned back', () => {
  const turnedBackAt = () =>
    battleWhere(({ result }) => result === 'turnedBack');

  it('is not among the units the enemy is sized to', async () => {
    const mission = openCampaign(turnedBackAt());
    await mission.launch(['near-1', 'far-1']);
    const left = mission.page(['near-1', 'far-1']).selectedRosterUnitIds;
    expect(left).toEqual(['near-1']);
    await mission.launch(left);
    expect(materialize).toHaveBeenCalledTimes(1);
    expect(materialize.mock.calls[0][0].rosterUnits).toMatchObject([
      { unitId: 'near-1' },
    ]);
  });

  it('leaves the battle open when nobody else was sent', async () => {
    const mission = openCampaign(turnedBackAt());
    await mission.launch(['far-1']);
    expect(mission.onReinforcementsRolled).toHaveBeenCalledWith(['far']);
    const after = mission.page(['far-1']);
    expect(after.selectedRosterUnitIds).toEqual([]);
    expect(after.canLaunch).toBe(false);
    expect(after.unresolvedBlockers.map(({ code }) => code)).toEqual([
      'roster_minimum',
    ]);
    // Not fought and not refused: the battle's own company can still go.
    expect(materialize).not.toHaveBeenCalled();
    expect(openBattles(mission.contract())).toHaveLength(1);
    expect(refusedBattles(mission.contract())).toEqual([]);
    expect(mission.page(['near-1']).selectedRosterUnitIds).toEqual(['near-1']);
  });
});

describe('what the player reads', () => {
  const show = (
    result: Omit<IReinforcementResult, 'unitIds'>,
    canLaunch = true,
    waitingForMap = false,
  ) => {
    const onLaunch = jest.fn();
    render(
      <ReinforcementResults
        forces={['far']}
        battle={
          {
            id: 'scn-1',
            reinforcements: { far: { ...result, unitIds: ['far-1'] } },
          } as unknown as IContractBattle
        }
        campaign={
          {
            forces: new Map([['far', lance('far', 'Far Lance')]]),
            options: { useFatigue: true },
          } as ICampaign
        }
        arrivalOf={() => ({ turn: 9, delayed: result.result === 'late' })}
        units={[]}
        canLaunch={canLaunch}
        waitingForMap={waitingForMap}
        battleHref={(id) => `/launch?battle=${id}`}
        onClose={jest.fn()}
        onLaunch={onLaunch}
      />,
    );
    return onLaunch;
  };

  it('names the force, its result and its turn, and goes on', () => {
    const onLaunch = show({ result: 'late', delay: 2 });
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Far Lance: Late.*It arrives on turn 9\./,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go to Battle' }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });

  it('waits for the map of the units that are left, and says so', () => {
    const onLaunch = show({ result: 'onTime' }, true, true);
    const go = screen.getByRole('button', { name: 'Go to Battle' });
    expect(go).toBeDisabled();
    expect(go).toHaveAccessibleDescription('Waiting for the map');
    expect(screen.getByText('Waiting for the map')).toBeVisible();
    fireEvent.click(go);
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('says that a force got away, and what that cost', () => {
    show({ result: 'late', delay: 3, evaded: true });
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Far Lance: Late.*got away, and its crews are more tired\. It arrives on turn 9\./,
    );
  });

  it('leads to the battle of a force that was caught', () => {
    show({ result: 'intercepted' });
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Far Lance: Caught.*battle of its own today\. Fight that one first if you want its units here\./,
    );
    expect(
      screen.getByRole('link', { name: 'Go to Its Battle' }),
    ).toHaveAttribute('href', '/launch?battle=scn-1-intercepted-far');
  });

  it('offers no battle when nobody is left to fight it', () => {
    show({ result: 'turnedBack' }, false);
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Far Lance: Turned Back.*is not in this battle\./,
    );
    expect(screen.queryByRole('button', { name: 'Go to Battle' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to Units' })).toBeVisible();
  });
});
