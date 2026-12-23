/**
 * The browser apply (`applyPostBattle`) is the pure core plus its commit: for
 * every representative scenario its campaign, summary and events equal the
 * plan's, the roster store holds the plan's patches, the vault holds the
 * plan's records, and each planned effect is performed once.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { logger } from '@/utils/logger';

import { subscribeToContractFulfilled } from '../../contractFulfillmentBus';
import { writesPilotVault } from '../pilotVaultReadiness';
import { planBattleOutcome } from '../planBattleOutcome';
import { applyPostBattle } from '../postBattleProcessor';
import { battleScenarios, NOW_ISO } from './planBattleOutcome.scenarios';

const mockQuarantinePut = jest.fn(async () => {});
jest.mock('@/services/persistence/legacyCombatStateQuarantineStore', () => ({
  createIndexedDbLegacyCombatStateQuarantineStore: () => ({
    put: mockQuarantinePut,
    get: async () => [],
  }),
}));

function seed(
  roster: readonly ICampaignRosterEntry[],
  pilots: readonly IPilot[],
  saves: string[],
): void {
  useCampaignRosterStore.setState({
    campaignId: 'camp-1',
    units: [],
    pilots: [...roster],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  usePilotStore.setState({
    pilots: [...pilots],
    vaultLoaded: true,
    savePilotAwards: async (id: string) => {
      saves.push(id);
      return true;
    },
  } as never);
}

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date(NOW_ISO),
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
  jest.spyOn(logger, 'error').mockImplementation(() => {});
  mockQuarantinePut.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each(battleScenarios().map((s) => [s.name, s] as const))(
  'applyPostBattle commits the planBattleOutcome plan: %s',
  (_name, scenario) => {
    it('matches the plan and performs each effect once', async () => {
      const plan = planBattleOutcome({
        campaign: scenario.campaign,
        outcome: scenario.outcome,
        roster: scenario.roster,
        pilots: scenario.pilots,
        nowIso: NOW_ISO,
        writesVault: writesPilotVault(scenario.campaign),
      });
      const saves: string[] = [];
      const published: unknown[] = [];
      const unsubscribe = subscribeToContractFulfilled((e) =>
        published.push(e),
      );
      seed(scenario.roster, scenario.pilots, saves);
      const applied = applyPostBattle(
        scenario.outcome,
        scenario.campaign,
        campaignDayStores,
      );
      await Promise.resolve();
      unsubscribe();

      expect(applied.campaign).toEqual(plan.campaign);
      expect(applied.summary).toEqual(plan.summary);
      // Award events follow the plan's events, from the commit.
      expect(applied.events.slice(0, plan.events.length)).toEqual(plan.events);
      expect(
        applied.events
          .slice(plan.events.length)
          .every((e) => e.type === 'award_granted'),
      ).toBe(true);
      if (!plan.effects.awards) {
        expect(applied.events).toHaveLength(plan.events.length);
      }

      expect(useCampaignRosterStore.getState().pilots).toEqual(
        scenario.roster.map((entry) => ({
          ...entry,
          ...plan.pilotPatches.get(entry.pilotId),
        })),
      );
      for (const pilot of usePilotStore.getState().pilots) {
        const record = plan.battleRecords.get(pilot.id);
        expect(pilot.battleRecords ?? []).toEqual(record ? [record] : []);
      }
      expect(published).toEqual(
        plan.effects.contractFulfilled ? [plan.effects.contractFulfilled] : [],
      );
      expect(mockQuarantinePut.mock.calls).toEqual(
        plan.effects.quarantineRecords.length > 0
          ? [[scenario.campaign.id, plan.effects.quarantineRecords]]
          : [],
      );
      expect(
        saves.every(
          (id) =>
            plan.battleRecords.has(id) ||
            plan.effects.awards?.pilotIds.includes(id),
        ),
      ).toBe(true);
    });
  },
);
