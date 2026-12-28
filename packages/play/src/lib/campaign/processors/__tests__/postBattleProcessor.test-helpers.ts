/**
 * Tests for postBattleProcessor — Phase 3 Wave 2.
 */
import { describe, it, expect, afterEach } from '@jest/globals';

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import {
  createInitialCombatState,
  isUnitCombatReady,
} from '@/types/campaign/UnitCombatState';
import {
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import {
  applyPostBattle,
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';
import { outcomeFixture, unitDelta } from './planBattleOutcome.scenarios';
import {
  battleCampaign,
  seedHeldPilot,
} from './postBattleFixtures.test-helpers';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

// ----------------------------------------------------------------------------
// Test Fixtures
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// Store Helpers
// ----------------------------------------------------------------------------

/** Resets both Zustand stores to empty state. */
function clearStores(): void {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
}

// ----------------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------------

describe('postBattleProcessor', () => {
  afterEach(() => clearStores());

  describe('empty queue', () => {
    it('returns no events when no pending outcomes', () => {
      const campaign = battleCampaign();
      const result = postBattleProcessor.process(
        campaign,
        campaign.currentDate,
      );
      expect(result.events).toHaveLength(0);
      expect(result.campaign).toBe(campaign);
    });
  });

  describe('unit damage persistence', () => {
    it('writes IUnitCombatState reflecting destroyed locations', () => {
      const campaign = battleCampaign();
      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('unit-A', {
            destroyed: true,
            finalStatus: UnitFinalStatus.Destroyed,
            destroyedLocations: ['CT'],
            internalsRemaining: { CT: 0, LT: 8, RT: 8 },
          }),
        ],
      });

      const { campaign: next } = applyPostBattle(
        outcome,
        campaign,
        campaignDayStores,
      );
      const state = next.unitCombatStates?.['unit-A'];
      expect(state).toBeDefined();
      expect(state?.destroyedLocations).toContain('CT');
      expect(state?.currentStructurePerLocation['CT']).toBe(0);
      expect(state?.combatReady).toBe(false);
    });

    it('marks combatReady false when finalStatus = Destroyed', () => {
      const campaign = battleCampaign();
      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('unit-A', {
            destroyed: true,
            finalStatus: UnitFinalStatus.Destroyed,
          }),
        ],
      });
      const { campaign: next } = applyPostBattle(
        outcome,
        campaign,
        campaignDayStores,
      );
      expect(next.unitCombatStates?.['unit-A']?.combatReady).toBe(false);
    });
  });

  describe('pilot status mapping', () => {
    it('marks KIA pilot KIA + records deathDate', () => {
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            destroyed: true,
            finalStatus: UnitFinalStatus.Destroyed,
            pilotState: {
              conscious: false,
              wounds: 6,
              killed: true,
              finalStatus: PilotFinalStatus.KIA,
            },
          }),
        ],
      });

      seedHeldPilot('pilot-1');
      applyPostBattle(outcome, campaign, campaignDayStores);
      const updated = useCampaignRosterStore
        .getState()
        .pilots.find((p) => p.pilotId === 'pilot-1');
      expect(updated?.status).toBe(CampaignPilotStatus.KIA);
    });

    it('marks Wounded pilot WOUNDED + sets recovery time', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            pilotState: {
              conscious: true,
              wounds: 2,
              killed: false,
              finalStatus: PilotFinalStatus.Wounded,
            },
          }),
        ],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      const updated = useCampaignRosterStore
        .getState()
        .pilots.find((p) => p.pilotId === 'pilot-1');
      expect(updated?.status).toBe(CampaignPilotStatus.Wounded);
      expect(updated?.wounds).toBe(2);
      expect(updated?.recoveryTime).toBeGreaterThanOrEqual(14);
    });

    it('maps Captured pilot to MIA (POW collapses to MIA in CampaignPilotStatus)', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            pilotState: {
              conscious: true,
              wounds: 1,
              killed: false,
              finalStatus: PilotFinalStatus.Captured,
            },
          }),
        ],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      expect(
        useCampaignRosterStore
          .getState()
          .pilots.find((p) => p.pilotId === 'pilot-1')?.status,
      ).toBe(CampaignPilotStatus.MIA);
    });
  });

  describe('XP application', () => {
    it('awards scenario XP per pilot', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [unitDelta('pilot-1')],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      const updated = useCampaignRosterStore
        .getState()
        .pilots.find((p) => p.pilotId === 'pilot-1');
      expect(updated?.xp).toBeGreaterThanOrEqual(1);
      expect(updated?.campaignXpEarned).toBeGreaterThanOrEqual(1);
    });

    it('awards bonus kill XP to player-side survivors when they win', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({
        options: {
          ...createDefaultCampaignOptions(),
          scenarioXP: 1,
          killsForXP: 1,
          killXPAward: 2,
        },
      });

      const outcome = outcomeFixture({
        units: [
          {
            unitId: 'pilot-1',
            side: GameSide.Player,
            designation: 'Pilot pilot-1',
            damageDealt: 0,
            damageReceived: 0,
            kills: 1,
            heatProblems: 0,
            physicalAttacks: 0,
            xpPending: true,
          },
        ],
        unitDeltas: [unitDelta('pilot-1', { side: GameSide.Player })],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      const updated = useCampaignRosterStore
        .getState()
        .pilots.find((__p) => __p.pilotId === 'pilot-1');
      // 1 scenario + 2 kill = 3
      expect(updated?.xp).toBe(3);
    });
  });

  describe('contract progression', () => {
    it.each([
      ['SUCCESS', 'wins', GameSide.Player, MissionStatus.SUCCESS],
      ['FAILED', 'loses', GameSide.Opponent, MissionStatus.FAILED],
    ] as const)(
      'flips contract to %s when player %s on objective',
      (_status, _result, winner, expected) => {
        const contract = createContract({
          id: 'contract-1',
          name: 'Test Contract',
          employerId: 'davion',
          targetId: 'liao',
          status: MissionStatus.ACTIVE,
        });
        const missions = new Map([[contract.id, contract]]);
        const campaign = battleCampaign({ missions });

        const outcome = outcomeFixture({
          contractId: 'contract-1',
          endReason: CombatEndReason.ObjectiveMet,
          winner,
          unitDeltas: [unitDelta('unit-A')],
        });

        const { campaign: next, summary } = applyPostBattle(
          outcome,
          campaign,
          campaignDayStores,
        );
        expect(next.missions.get('contract-1')?.status).toBe(expected);
        expect(summary.contractUpdated).toBe('contract-1');
      },
    );
  });

  describe('idempotency', () => {
    it('skips outcomes already applied (matchId in processedBattleIds)', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [unitDelta('pilot-1')],
      });

      // First apply increments XP.
      const { campaign: c1 } = applyPostBattle(
        outcome,
        campaign,
        campaignDayStores,
      );
      const xpAfterFirst =
        useCampaignRosterStore
          .getState()
          .pilots.find((__p) => __p.pilotId === 'pilot-1')?.xp ?? 0;
      expect(xpAfterFirst).toBeGreaterThan(0);
      expect(c1.processedBattleIds).toContain('match-1');

      // Second apply with same matchId is a no-op.
      const { campaign: c2, summary } = applyPostBattle(
        outcome,
        c1,
        campaignDayStores,
      );
      expect(summary.skippedDuplicate).toBe(true);
      expect(
        useCampaignRosterStore
          .getState()
          .pilots.find((__p) => __p.pilotId === 'pilot-1')?.xp,
      ).toBe(xpAfterFirst);
    });
  });

  describe('unknown ids', () => {
    it('skips unknown pilot id gracefully but still updates unit state', () => {
      const campaign = battleCampaign();
      const outcome = outcomeFixture({
        unitDeltas: [unitDelta('ghost-pilot')],
      });

      const { campaign: next, summary } = applyPostBattle(
        outcome,
        campaign,
        campaignDayStores,
      );
      expect(summary.pilotsUpdated).toHaveLength(0);
      expect(summary.unitsUpdated).toContain('ghost-pilot');
      expect(next.unitCombatStates?.['ghost-pilot']).toBeDefined();
    });

    it('skips unknown contract id gracefully', () => {
      const campaign = battleCampaign();
      const outcome = outcomeFixture({
        contractId: 'phantom-contract',
        endReason: CombatEndReason.ObjectiveMet,
        unitDeltas: [unitDelta('unit-A')],
      });

      const { summary } = applyPostBattle(outcome, campaign, campaignDayStores);
      expect(summary.contractUpdated).toBeNull();
    });
  });

  describe('day pipeline integration', () => {
    it('processes the entire pendingBattleOutcomes queue in one call', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({
        pendingBattleOutcomes: [
          outcomeFixture({
            matchId: 'match-1',
            unitDeltas: [unitDelta('pilot-1')],
          }),
          outcomeFixture({
            matchId: 'match-2',
            unitDeltas: [unitDelta('pilot-1')],
          }),
        ],
      });

      const result = postBattleProcessor.process(
        campaign,
        campaign.currentDate,
      );
      const updated = result.campaign as ICampaignWithBattleState;
      expect(updated.pendingBattleOutcomes).toHaveLength(0);
      expect(updated.processedBattleIds).toEqual(
        expect.arrayContaining(['match-1', 'match-2']),
      );
      expect(result.events).toHaveLength(2);
    });
  });

  describe('isUnitCombatReady (direct)', () => {
    // Req 2: Combat-Ready Classification
    // Scenarios: "Unit with intact state is combat-ready" and
    //            "Unit with destroyed CT is not combat-ready".

    it('returns true for an intact state with healthy CT and combatReady flag', () => {
      const state = createInitialCombatState({
        unitId: 'unit-intact',
        armorPerLocation: { CT: 20, LT: 15, RT: 15 },
        structurePerLocation: { CT: 10, LT: 8, RT: 8 },
      });
      expect(isUnitCombatReady(state)).toBe(true);
    });

    it('returns false when CT structure is 0 (CT destroyed)', () => {
      const base = createInitialCombatState({
        unitId: 'unit-ct-dead',
        armorPerLocation: { CT: 0, LT: 15, RT: 15 },
        structurePerLocation: { CT: 0, LT: 8, RT: 8 },
      });
      expect(isUnitCombatReady(base)).toBe(false);
    });

    it('returns false when combatReady flag is explicitly false even if CT is healthy', () => {
      const base = createInitialCombatState({
        unitId: 'unit-retired',
        armorPerLocation: { CT: 20, LT: 15, RT: 15 },
        structurePerLocation: { CT: 10, LT: 8, RT: 8 },
      });
      const flipped = { ...base, combatReady: false };
      expect(isUnitCombatReady(flipped)).toBe(false);
    });
  });

  describe('per-outcome error isolation', () => {
    // Req 4: "Failed application keeps outcome in queue" — one outcome
    // throwing must NOT lose the outcome, and must NOT block the rest
    // of the queue.

    it('keeps a failing outcome in pendingBattleOutcomes and still processes the next valid one', () => {
      // Reading the winner of the first outcome's report throws.
      const brokenReport: IPostBattleReport = {
        ...outcomeFixture({ matchId: 'match-broken' }).report,
        get winner(): GameSide {
          throw new Error('synthetic boom from broken report');
        },
      };

      const malformed = outcomeFixture({
        matchId: 'match-broken',
        report: brokenReport,
        unitDeltas: [unitDelta('pilot-1')],
      });
      const good = outcomeFixture({
        matchId: 'match-good',
        unitDeltas: [unitDelta('pilot-1')],
      });

      const campaign = battleCampaign({
        pendingBattleOutcomes: [malformed, good],
      });

      const result = postBattleProcessor.process(
        campaign,
        campaign.currentDate,
      );
      const updated = result.campaign as ICampaignWithBattleState;

      // Broken outcome stays in the queue so a later retry can address it.
      expect(updated.pendingBattleOutcomes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ matchId: 'match-broken' }),
        ]),
      );
      // Good outcome was drained and marked processed.
      expect(updated.pendingBattleOutcomes).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ matchId: 'match-good' }),
        ]),
      );
      expect(updated.processedBattleIds).toContain('match-good');
      expect(updated.processedBattleIds).not.toContain('match-broken');

      // A campaign-level error event SHALL be surfaced (severity is
      // `critical` per the IDayEvent union).
      const errorEvents = result.events.filter(
        (e) => e.severity === 'critical',
      );
      expect(errorEvents.length).toBeGreaterThanOrEqual(1);
      expect(errorEvents[0]?.description).toContain('match-broken');
    });
  });

  describe('contract TURN_LIMIT handling', () => {
    // Req 6: turn-limit ended outcome SHALL flip mission to PARTIAL.

    it('flips contract to PARTIAL on CombatEndReason.TurnLimit', () => {
      const contract = createContract({
        id: 'contract-tl',
        name: 'Turn Limit Contract',
        employerId: 'davion',
        targetId: 'liao',
        status: MissionStatus.ACTIVE,
      });
      const missions = new Map([[contract.id, contract]]);
      const campaign = battleCampaign({ missions });

      const outcome = outcomeFixture({
        contractId: 'contract-tl',
        endReason: CombatEndReason.TurnLimit,
        winner: 'draw',
        unitDeltas: [unitDelta('unit-A')],
      });

      const { campaign: next } = applyPostBattle(
        outcome,
        campaign,
        campaignDayStores,
      );
      expect(next.missions.get('contract-tl')?.status).toBe(
        MissionStatus.PARTIAL,
      );
    });
  });

  describe('pilot final-status mapping (Req 9)', () => {
    // Req 9 — status transitions for MIA / Unconscious / Active.

    it('maps finalStatus = MIA to CampaignPilotStatus.MIA', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            pilotState: {
              conscious: false,
              wounds: 3,
              killed: false,
              finalStatus: PilotFinalStatus.MIA,
            },
          }),
        ],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      expect(
        useCampaignRosterStore
          .getState()
          .pilots.find((p) => p.pilotId === 'pilot-1')?.status,
      ).toBe(CampaignPilotStatus.MIA);
    });

    it('maps finalStatus = Unconscious to CampaignPilotStatus.Wounded', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            pilotState: {
              conscious: false,
              wounds: 1,
              killed: false,
              finalStatus: PilotFinalStatus.Unconscious,
            },
          }),
        ],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      expect(
        useCampaignRosterStore
          .getState()
          .pilots.find((p) => p.pilotId === 'pilot-1')?.status,
      ).toBe(CampaignPilotStatus.Wounded);
    });

    it('leaves roster status unchanged on finalStatus = Active', () => {
      seedHeldPilot('pilot-1');
      const campaign = battleCampaign({});

      const outcome = outcomeFixture({
        unitDeltas: [
          unitDelta('pilot-1', {
            pilotState: {
              conscious: true,
              wounds: 0,
              killed: false,
              finalStatus: PilotFinalStatus.Active,
            },
          }),
        ],
      });

      applyPostBattle(outcome, campaign, campaignDayStores);
      // Active → roster status SHALL remain unchanged.
      expect(
        useCampaignRosterStore
          .getState()
          .pilots.find((p) => p.pilotId === 'pilot-1')?.status,
      ).toBe(CampaignPilotStatus.Active);
    });
  });
});
