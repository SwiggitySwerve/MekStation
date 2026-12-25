import { act, renderHook } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';
import type { IDailyBattleAuditExtensions } from '@/types/campaign/IDailyBattleAuditEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { selectActiveContract } from '@/lib/campaign/campaignCommandSelectors';
import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { rememberHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { selectDailyCostProjection } from '@/lib/campaign/dailyCostProjection';
import {
  extractForceSnapshot,
  useCampaignDashboardSummary,
  type ICampaignOperationItem,
} from '@/lib/campaign/hooks/useCampaignDashboardSummary';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import {
  CampaignPersonnelRole,
  ForceRole,
  FormationLevel,
} from '@/types/campaign/enums';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

function makeUnit(
  overrides: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection {
  return {
    unitId: 'unit-light',
    unitName: 'Light Mech',
    chassisVariant: 'Light Mech',
    readiness: 'Ready',
    ...overrides,
  };
}

function makePilot(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-one',
    pilotName: 'MechWarrior 1',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01T00:00:00.000Z'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

/** The summary reads only the ids of an applied battle. */
function appliedOutcome(
  matchId: string,
  contractId: string,
): IAppliedCombatOutcome {
  return { matchId, contractId } as IAppliedCombatOutcome;
}

describe('dashboard force snapshot roster counts', () => {
  it('reports force-tree-assigned units instead of the raw roster count', () => {
    const campaign = createCampaign('Roster Persistence Co.', 'mercenary');
    const rootForce: IForce = {
      id: campaign.rootForceId,
      name: 'Roster Persistence Co.',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: ['unit-assigned'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.REGIMENT,
      createdAt: '3025-01-01T00:00:00.000Z',
      updatedAt: '3025-01-01T00:00:00.000Z',
    };
    const forces = new Map([[rootForce.id, rootForce]]);
    const snapshot = extractForceSnapshot(
      { ...campaign, forces },
      [
        makeUnit({ unitId: 'unit-assigned' }),
        makeUnit({ unitId: 'unit-unassigned-1' }),
        makeUnit({ unitId: 'unit-unassigned-2' }),
        makeUnit({ unitId: 'unit-unassigned-3' }),
      ],
      [makePilot()],
    );

    expect(snapshot.mechCount).toBe(1);
    expect(snapshot.pilotCount).toBe(1);
  });
});

it('counts only pilots who are recovering as injured', () => {
  const statuses = Object.values(CampaignPilotStatus);
  const snapshot = extractForceSnapshot(
    createCampaign('Casualty Co.', 'mercenary'),
    [],
    statuses.map((status) => makePilot({ pilotId: status, status })),
  );
  // Wounded and Critical; not the dead, missing, retired or deserted.
  expect(snapshot.injuredPilotCount).toBe(2);
});

describe('campaign dashboard active-contract summary', () => {
  afterEach(() => {
    resetCampaignStore();
    act(() => {
      useCampaignRosterStore.setState({
        campaignId: null,
        units: [],
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
    });
  });

  it('matches the Missions-tab contract selector and excludes a terminal contract', () => {
    const campaign = createCampaign('Dashboard Contract Co.', 'mercenary');
    const activeContract = createContract({
      id: 'active-dashboard-contract',
      name: 'Active Dashboard Contract',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      endDate: '9999-12-31',
    });
    const store = useCampaignStore();
    act(() => {
      store.setState({
        campaign: {
          ...campaign,
          missions: new Map([[activeContract.id, activeContract]]),
        },
      });
    });

    const { result, unmount } = renderHook(() => useCampaignDashboardSummary());

    expect(selectActiveContract(store.getState().campaign)?.id).toBe(
      activeContract.id,
    );
    expect(result.current?.activeContract.contract?.id).toBe(activeContract.id);
    expect(
      result.current?.operations.items.some(
        (item) => item.id === 'choose-contract',
      ),
    ).toBe(false);

    const terminalContract = {
      ...activeContract,
      status: MissionStatus.SUCCESS,
    };
    act(() => {
      store.setState({
        campaign: {
          ...campaign,
          missions: new Map([[terminalContract.id, terminalContract]]),
          activeContract: {
            id: activeContract.id,
            name: activeContract.name,
            employerFactionId: activeContract.employerId,
            deadlineDay: 10,
            objectivesCompleted: 1,
            objectivesTotal: 5,
          },
        } as typeof campaign & {
          readonly activeContract: {
            readonly id: string;
            readonly name: string;
            readonly employerFactionId: string;
            readonly deadlineDay: number;
            readonly objectivesCompleted: number;
            readonly objectivesTotal: number;
          };
        },
      });
    });

    expect(selectActiveContract(store.getState().campaign)).toBeNull();
    expect(result.current?.activeContract.contract).toBeNull();
    unmount();
  });

  it('counts the days until a contract starts', () => {
    const contract = {
      ...stagedContract(),
      lifecycleRulesVersion: 3,
      startDate: '3025-01-19T00:00:00.000Z',
    };
    const startsInDays = (day: string) => {
      act(() => {
        useCampaignStore().setState({
          campaign: {
            ...createCampaign('Far Away Co.', 'mercenary'),
            currentDate: new Date(`${day}T00:00:00.000Z`),
            missions: new Map([[contract.id, contract]]),
          },
        });
      });
      const { result, unmount } = renderHook(() =>
        useCampaignDashboardSummary(),
      );
      const summary = result.current?.activeContract.contract;
      expect(summary?.name).toBe('S1');
      unmount();
      return summary?.startsInDays;
    };
    expect(startsInDays('3025-01-01')).toBe(18);
    expect(startsInDays('3025-01-19')).toBeUndefined();
  });

  it('counts no days of money in debt', () => {
    const campaign = createCampaign('Debt Co.', 'mercenary');
    act(() => {
      useCampaignStore().setState({
        campaign: {
          ...campaign,
          finances: { transactions: [], balance: new Money(-350) },
        },
      });
      useCampaignRosterStore.setState({ pilots: [makePilot()] });
    });

    const { result } = renderHook(() => useCampaignDashboardSummary());

    expect(result.current?.finances.runwayDays).toBe(0);
  });

  it('counts the battles fought for the active contract, each once', () => {
    const contract = createContract({
      id: 'fought-contract',
      name: 'Fought Contract',
      employerId: 'davion',
      targetId: 'liao',
      status: MissionStatus.ACTIVE,
      endDate: '9999-12-31',
      scenarioIds: ['scenario-1', 'scenario-2', 'scenario-3'],
    });
    const audited = (matchId: string, contractId: string | null) => ({
      matchId,
      contractId,
      summary: '',
    });
    const campaign: ICampaign & IDailyBattleAuditExtensions = {
      ...createCampaign('Fought Co.', 'mercenary'),
      missions: new Map([[contract.id, contract]]),
      recentlyAppliedOutcomes: [
        appliedOutcome('match-1', contract.id),
        appliedOutcome('match-2', contract.id),
        appliedOutcome('match-other', 'another-contract'),
      ],
      // match-1 was applied by a day advance, so both records hold it.
      dailyBattleAudit: [
        {
          date: '3025-01-02',
          matchesProcessed: 2,
          matches: [audited('match-1', contract.id), audited('match-x', null)],
          totalXpAwarded: 0,
          pilotsWounded: 0,
          pilotsKia: 0,
          pilotsMia: 0,
          salvageValueSecured: 0,
          repairTicketsCreated: 0,
          contractsClosed: [],
        },
      ],
    };
    act(() => useCampaignStore().setState({ campaign }));
    const { result, unmount } = renderHook(() => useCampaignDashboardSummary());
    expect(result.current?.activeContract.contract).toMatchObject({
      battlesFought: 2,
      battlesTotal: 3,
    });
    unmount();
  });

  it('uses the option-aware daily-cost projection with only billable pilots', () => {
    const campaign = createCampaign('Dashboard Finance Co.', 'mercenary');
    const rosterPilots = Array.from({ length: 4 }, (_, index) =>
      makePilot({ pilotId: `pilot-${index}`, pilotName: `Pilot ${index}` }),
    );
    const rosterUnits = Array.from({ length: 4 }, (_, index) =>
      makeUnit({ unitId: `unit-${index}`, unitName: `Unit ${index}` }),
    );
    const store = useCampaignStore();
    act(() => {
      store.setState({ campaign });
      useCampaignRosterStore.setState({
        campaignId: campaign.id,
        units: rosterUnits,
        pilots: rosterPilots,
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
    });

    const { result, unmount } = renderHook(() => useCampaignDashboardSummary());
    const expected = selectDailyCostProjection(campaign, rosterPilots.length);

    expect(result.current?.finances.dailyTotalAmount).toBe(expected.total);
    expect(result.current?.finances.dailySalariesAmount).toBe(
      expected.salaries,
    );
    expect(result.current?.finances.dailyMaintenanceAmount).toBe(
      expected.maintenance,
    );

    act(() => {
      useCampaignRosterStore.setState({
        pilots: [
          ...rosterPilots.slice(0, 3),
          makePilot({
            pilotId: 'pilot-kia',
            pilotName: 'Pilot KIA',
            status: CampaignPilotStatus.KIA,
          }),
        ],
      });
    });
    const expectedWithKia = selectDailyCostProjection(campaign, 3);

    expect(result.current?.finances.dailyTotalAmount).toBe(
      expectedWithKia.total,
    );
    unmount();
  });
});

it('counts only active tickets in the dashboard depth', () => {
  const ticket = {
    ticketId: 't',
    unitId: 'u',
    kind: 'armor' as const,
    expectedHours: 1,
    partsRequired: [],
    source: 'combat' as const,
    matchId: 'm',
    createdAt: '3025-01-01',
    status: 'queued' as const,
  };
  const snapshot = extractForceSnapshot({
    ...createCampaign('Repair count', 'mercenary'),
    repairQueue: [
      ticket,
      { ...ticket, ticketId: 'second job' },
      { ...ticket, ticketId: 'done', unitId: 'v', status: 'completed' },
      { ...ticket, ticketId: 'cancelled', unitId: 'w', status: 'cancelled' },
    ],
  });
  expect(snapshot.repairQueueDepth).toBe(2);
  // Two open jobs on one unit are one unit in repair.
  expect(snapshot.unitsInRepair).toBe(1);
});

describe('the queued battle result and who hosts', () => {
  const MATCH_ID = 'match-queue';

  function pendingItem(): ICampaignOperationItem | undefined {
    useCampaignStore().setState({
      campaign: {
        ...createCampaign('Shared Company', 'mercenary'),
        coopSession: createHostCoopSession('ROOM12', MATCH_ID),
      },
      pendingBattleOutcomes: [{ matchId: 'battle-1' } as ICombatOutcome],
    });
    const { result } = renderHook(() => useCampaignDashboardSummary());
    return result.current?.operations.items.find(
      (item) => item.id === 'pending-battle-outcomes',
    );
  }

  beforeEach(() => {
    resetCampaignStore();
    window.localStorage.clear();
  });

  it('offers no GM Ledger to a browser that does not host the session', () => {
    const item = pendingItem();
    expect(item?.detail).toBe('1 result waits for the host to apply it.');
    expect(item?.href).toBeUndefined();
    expect(item?.ctaLabel).toBeUndefined();
  });

  it('offers the GM Ledger to the browser that hosts the session', () => {
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');
    expect(pendingItem()?.ctaLabel).toBe('Open GM Ledger');
  });
});
