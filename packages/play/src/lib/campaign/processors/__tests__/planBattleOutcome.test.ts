import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
/**
 * The pure post-battle core: one outcome planned against explicit roster,
 * vault, clock and vault-write inputs, with no store read and no commit. The
 * browser wrapper (`applyPostBattle`, the day pipeline) commits its effects;
 * the solo server can call it directly.
 */
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import { countParts } from '../../partsInventory';
import {
  isBattleOutcomeApplied,
  planBattleOutcome,
  type IPlanBattleOutcomeInput,
} from '../planBattleOutcome';
import {
  battleScenarios,
  CAMPAIGN_DATE,
  NOW_ISO,
  outcomeFixture,
  unitDelta,
  type IBattleScenario,
} from './planBattleOutcome.scenarios';

function scenario(prefix: string): IBattleScenario {
  const found = battleScenarios().find((s) => s.name.startsWith(prefix));
  if (!found) throw new Error(`no scenario ${prefix}`);
  return found;
}

function input(
  s: IBattleScenario,
  overrides: Partial<IPlanBattleOutcomeInput> = {},
): IPlanBattleOutcomeInput {
  return {
    campaign: s.campaign,
    outcome: s.outcome,
    roster: s.roster,
    pilots: s.pilots,
    nowIso: NOW_ISO,
    writesVault: true,
    ...overrides,
  };
}

beforeEach(() => {
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.spyOn(logger, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('planBattleOutcome', () => {
  it('counts whoever never reached the battle as not having fought', () => {
    const s = scenario('victory');
    const [own, ...others] = s.outcome.unitDeltas;
    const { pilotState: _wounded, ...rest } = own;
    const plan = (neverArrived?: true) =>
      planBattleOutcome(
        input(s, {
          campaign: {
            ...s.campaign,
            options: { ...s.campaign.options, useFatigue: true },
          },
          outcome: {
            ...s.outcome,
            report: {
              ...s.outcome.report,
              units: s.outcome.report.units.map((unit) => ({
                ...unit,
                kills: 0,
              })),
            },
            unitDeltas: [
              {
                ...unitDelta(own.unitId),
                pilotRef: rest.pilotRef,
                neverArrived,
              },
              ...others,
            ],
          },
        }),
      );
    const patchOf = (planned: ReturnType<typeof plan>) =>
      planned.pilotPatches.get('pilot-1');
    expect(patchOf(plan())).toMatchObject({ campaignMissions: 3, xp: 4 });
    expect(patchOf(plan(true))).toMatchObject({ campaignMissions: 2, xp: 3 });
    expect(patchOf(plan())?.fatigue).toBe(1);
    expect(patchOf(plan(true))).not.toHaveProperty('fatigue');
    expect(s.roster[0]).toMatchObject({ pilotId: 'pilot-1', wounds: 2 });
    expect(patchOf(plan(true))).toMatchObject({ wounds: 2 });
    expect(plan().battleRecords.size).toBe(1);
    expect(plan(true).battleRecords.size).toBe(0);
  });

  it('takes the bombs a battle used out of the stores, once', () => {
    const s = scenario('victory');
    const lot = (inventoryId: string, partId: string, quantity: number) => ({
      inventoryId,
      partId,
      partName: partId,
      quantity,
      source: 'manual' as const,
      acquiredAt: NOW_ISO,
    });
    const he = 'ammo-stores-0-bomb-he';
    const cluster = 'ammo-stores-0-bomb-cluster';
    const [own, enemy] = s.outcome.unitDeltas;
    if (!own || !enemy) throw new Error('No units');
    const given = input(s, {
      campaign: {
        ...s.campaign,
        partsInventory: [
          lot('first', he, 3),
          lot('second', he, 5),
          lot('third', cluster, 1),
          lot('fourth', 'medium-laser', 2),
        ],
      },
      outcome: {
        ...s.outcome,
        unitDeltas: [
          // Sold meanwhile: stores never go below none.
          { ...own, bombsUsed: { he: 4, cluster: 2 } },
          { ...enemy, bombsUsed: { he: 4, cluster: 0 } },
        ],
      },
    });
    const { campaign } = planBattleOutcome(given);
    const stock = () => Object.fromEntries(countParts(campaign.partsInventory));
    expect(stock()).toEqual({ [he]: 4, 'medium-laser': 2 });
    expect(
      planBattleOutcome({ ...given, campaign }).campaign.partsInventory,
    ).toBe(campaign.partsInventory);
  });

  it('plans a victory from the given roster, vault and clock', () => {
    const s = scenario('victory');
    const plan = planBattleOutcome(input(s));

    expect(plan.pilotPatches.get('pilot-1')).toEqual({
      wounds: 4,
      status: CampaignPilotStatus.Wounded,
      xp: 8,
      campaignXpEarned: 8,
      campaignKills: 3,
      campaignMissions: 3,
      recoveryTime: 28,
      injuries: [0, 1].map((index) =>
        expect.objectContaining({
          id: `match-1:pilot-1:${index}`,
          daysToHeal: 7,
          permanent: false,
          acquired: CAMPAIGN_DATE,
        }),
      ),
    });
    expect([...plan.pilotPatches.keys()]).toEqual(['pilot-1']);
    expect([...plan.battleRecords.entries()]).toEqual([
      [
        'pilot-1',
        {
          matchId: 'match-1',
          campaignId: 'camp-1',
          contractId: 'contract-1',
          scenarioId: 'scenario-9',
          appliedOn: '3025-06-15T00:00:00.000Z',
          kills: 2,
          damageDealt: 12,
          damageReceived: 7,
          survived: true,
          result: 'victory',
        },
      ],
    ]);
    expect(plan.campaign.updatedAt).toBe(NOW_ISO);
    expect(plan.campaign.unitCombatStates['unit-A']?.lastUpdated).toBe(NOW_ISO);
    expect(plan.campaign.processedBattleIds).toEqual(['match-1']);
    expect(plan.campaign.missions.get('contract-1')?.status).toBe(
      MissionStatus.SUCCESS,
    );
    expect(plan.events.map((e) => e.type)).toEqual([
      'post_battle_applied',
      'prisoners_taken',
      'contract_fulfilled',
      'contract_payment',
      'faction_standing_changed',
      'faction_standing_changed',
      'contract_follow_up',
      'personnel_news',
    ]);
    expect(plan.events[0]?.data?.battleRecordPilotIds).toEqual(['pilot-1']);
    // The standing lines name the contract whose end moved them.
    expect(plan.events.slice(-3, -1).map((e) => e.data?.contractId)).toEqual([
      'contract-1',
      'contract-1',
    ]);
    expect(plan.summary).toEqual({
      matchId: 'match-1',
      pilotsUpdated: ['pilot-1'],
      unitsUpdated: ['unit-A'],
      contractUpdated: 'contract-1',
      skippedDuplicate: false,
      skippedNonFiniteLocations: [],
    });
    expect(plan.effects).toEqual({
      quarantineRecords: [],
      awards: { trigger: 'post_scenario', pilotIds: ['pilot-1'] },
    });
  });

  it('leaves its inputs untouched', () => {
    const s = scenario('victory');
    const before = s.campaign.unitCombatStates['unit-A'];
    planBattleOutcome(input(s));

    expect(s.campaign.unitCombatStates['unit-A']).toBe(before);
    expect(s.campaign.missions.get('contract-1')?.status).toBe(
      MissionStatus.ACTIVE,
    );
    expect(s.campaign.processedBattleIds).toBeUndefined();
    expect(s.roster).toEqual(scenario('victory').roster);
  });

  it('stamps every timestamp from nowIso, whatever the wall clock says', () => {
    // Fixtures are built at one instant; only the planning wall clock moves.
    jest.useFakeTimers({ now: new Date(NOW_ISO) });
    try {
      const scenarios = battleScenarios();
      const planAll = (wallClock: string) => {
        jest.setSystemTime(new Date(wallClock));
        return scenarios.map((s) => {
          try {
            return { plan: planBattleOutcome(input(s)) };
          } catch (error) {
            return { threw: String(error) };
          }
        });
      };
      const early = planAll('2001-01-01T00:00:00.000Z');
      const late = planAll('2099-12-31T23:59:59.999Z');

      expect(early).toHaveLength(6);
      expect(late).toEqual(early);
      const victory =
        early[scenarios.findIndex((s) => s.name.startsWith('victory'))];
      expect(victory?.plan?.campaign.missions.get('contract-1')).toMatchObject({
        status: MissionStatus.SUCCESS,
        updatedAt: NOW_ISO,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads pilots only from its roster and vault inputs', () => {
    const s = scenario('victory');
    const noRoster = planBattleOutcome(input(s, { roster: [] }));
    expect(noRoster.pilotPatches.size).toBe(0);
    expect(noRoster.battleRecords.size).toBe(0);

    // A roster entry with no vault pilot earns its patch but no career record.
    const noVault = planBattleOutcome(input(s, { pilots: [] }));
    expect([...noVault.pilotPatches.keys()]).toEqual(['pilot-1']);
    expect(noVault.battleRecords.size).toBe(0);
  });

  it('writes no vault record and plans no award grant when writesVault is false', () => {
    const plan = planBattleOutcome(
      input(scenario('victory'), { writesVault: false }),
    );
    expect([...plan.pilotPatches.keys()]).toEqual(['pilot-1']);
    expect(plan.battleRecords.size).toBe(0);
    expect(plan.effects.awards).toBeNull();
    expect(plan.events[0]?.data?.battleRecordPilotIds).toEqual([]);
  });

  it('plans a post_mission grant for a battle without a scenario', () => {
    const s = scenario('defeat');
    const plan = planBattleOutcome(input(s));
    expect(plan.effects.awards).toEqual({
      trigger: 'post_mission',
      pilotIds: ['pilot-2', 'npc-3'],
    });
    // The ejected player unit is left on a field the player lost.
    expect(plan.campaign.unitCombatStates['unit-B']?.combatReady).toBe(false);
    expect(plan.summary.skippedNonFiniteLocations).toEqual([
      {
        unitId: 'unit-C',
        matchId: 'match-defeat',
        kind: 'armor',
        location: 'CT',
        value: 'NaN',
      },
    ]);
  });

  it('skips an outcome whose match is already processed', () => {
    const s = scenario('already processed');
    expect(isBattleOutcomeApplied(s.campaign, s.outcome.matchId)).toBe(true);
    const plan = planBattleOutcome(input(s));
    expect(plan.campaign).toBe(s.campaign);
    expect(plan.summary.skippedDuplicate).toBe(true);
    expect(plan.events).toEqual([]);
    expect(plan.pilotPatches.size).toBe(0);
    expect(plan.battleRecords.size).toBe(0);
    expect(plan.effects).toEqual({
      quarantineRecords: [],
      awards: null,
    });
  });

  it('returns the quarantine records for an unattributed player delta', () => {
    const s = scenario('unattributed');
    const plan = planBattleOutcome(input(s));
    expect(plan.summary.unitsUpdated).toEqual([]);
    expect(plan.effects.quarantineRecords).toHaveLength(1);
    expect(plan.effects.quarantineRecords[0]).toMatchObject({
      campaignId: 'camp-1',
      matchId: 'match-legacy',
      sessionUnitId: 'player-1-atlas',
    });
    expect(plan.campaign.pendingQuarantineRecords).toEqual(
      plan.effects.quarantineRecords,
    );
  });

  it('throws, committing nothing, when a delta cannot be attributed under a complete manifest', () => {
    const outcome = {
      ...outcomeFixture({
        matchId: 'match-t3',
        unitDeltas: [unitDelta('player-9-x', { side: GameSide.Player })],
      }),
      unitManifest: {},
    };
    expect(() =>
      planBattleOutcome(input(scenario('victory'), { outcome })),
    ).toThrow();
  });
});
