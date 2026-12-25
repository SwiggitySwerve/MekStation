/**
 * A solo launch that sends a force from elsewhere: it rolls and saves first,
 * waits for the player, and then opens the battle by the saved result.
 */
import { fireEvent, render, renderHook, screen } from '@testing-library/react';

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
import { reinforcementTerms } from '@/lib/campaign/encounter/missionArrivals';
import {
  buildMissionReadinessProjection,
  type IMissionReadinessProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, isContract } from '@/types/campaign/Mission';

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
function openCampaign(battleId = 'scn-1') {
  let campaign: ICampaign = {
    ...createCampaign('Gray Dawn', 'mercenary', {
      reinforcementsArriveLater: true,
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
            } as IContractBattle,
          ],
        },
      ],
    ]),
  };
  const saves: string[] = [];
  const store = {
    getState: () => ({
      campaign,
      pendingBattleOutcomes: [],
      updateCampaign: (change: Partial<ICampaign>) => {
        campaign = { ...campaign, ...change };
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
  const launch = (sent: readonly string[]) =>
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
        selectedUnits: sent.map((unitId) => ({ unit: { unitId } })),
      } as unknown as IMissionReadinessProjection,
      router,
      store,
      setLaunchError,
      setIsLaunching: jest.fn(),
      onReinforcementsRolled,
    });
  /** The units the page still sends of those chosen, and whether they can go. */
  const page = (chosen: readonly string[]) => {
    const units = ['near-1', 'far-1'].map(
      (unitId) => ({ unitId, readiness: 'Ready' }) as IRosterUnitProjection,
    );
    const { result } = renderHook(() =>
      useReinforcementTerms(campaign, 'contract-1', battle(), units),
    );
    return buildMissionReadinessProjection({
      campaignId: campaign.id,
      mission: contract(),
      units,
      selectedRosterUnitIds: chosen,
      turnedBack: result.current.turnedBack,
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
  };
}

beforeEach(() => {
  materialize.mockReset();
  materialize.mockResolvedValue({
    encounterId: 'encounter-1',
    reused: false,
    missionScenarioIds: ['encounter-1'],
  });
});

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

describe('a force that was turned back', () => {
  /** A battle for which the dice turn the far lance back. */
  const turnedBackAt = (): string => {
    for (let index = 1; ; index += 1) {
      const id = `scn-${index}`;
      const one = openCampaign(id);
      const terms = reinforcementTerms(
        one.campaign(),
        'contract-1',
        one.battle(),
        { units: [], pilots: [] },
      )!;
      if (terms.roll('far').result === 'turnedBack') return id;
    }
  };

  it('is not among the units the enemy is sized to', async () => {
    const mission = openCampaign(turnedBackAt());
    await mission.launch(['near-1', 'far-1']);
    const left = mission.page(['near-1', 'far-1']).selectedRosterUnitIds;
    expect(left).toEqual(['near-1']);
    await mission.launch(left);
    expect(materialize).toHaveBeenCalledTimes(1);
    expect(materialize.mock.calls[0][0].rosterUnits).toEqual([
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
  ) => {
    const onLaunch = jest.fn();
    render(
      <ReinforcementResults
        forces={['far']}
        battle={
          {
            reinforcements: { far: { ...result, unitIds: ['far-1'] } },
          } as unknown as IContractBattle
        }
        campaign={
          { forces: new Map([['far', lance('far', 'Far Lance')]]) } as ICampaign
        }
        arrivalOf={() => ({ turn: 9, delayed: result.result === 'late' })}
        canLaunch={canLaunch}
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

  it('offers no battle when nobody is left to fight it', () => {
    show({ result: 'turnedBack' }, false);
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /Far Lance: Turned Back.*is not in this battle\./,
    );
    expect(screen.queryByRole('button', { name: 'Go to Battle' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to Units' })).toBeVisible();
  });
});
