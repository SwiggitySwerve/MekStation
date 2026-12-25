/**
 * Phase 3 round trip: a combat outcome with no contract binding.
 *
 * The bus does not enqueue it automatically; enqueued explicitly, the day
 * pipeline drains it and stamps `processedBattleIds`. The contract-linked
 * round trip is in `phase4CampaignRoundTrip.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import {
  _resetCombatOutcomeBus,
  publishCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

// ---------------------------------------------------------------------------
// Test fixtures (kept local so this file is self-contained)
// ---------------------------------------------------------------------------

/**
 * Build an `IUnitCombatDelta` with reasonable damage. Reused by both
 * the synthetic outcome construction and the unit max-state seeding.
 */
function makeDelta(
  unitId: string,
  overrides: Partial<IUnitCombatDelta> = {},
): IUnitCombatDelta {
  return {
    unitId,
    side: GameSide.Player,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: { CT: 18, LT: 12, RT: 12 },
    internalsRemaining: { CT: 10, LT: 8, RT: 8 },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 4,
    ammoRemaining: { 'srm6-1': 12 },
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
    ...overrides,
  };
}

/**
 * Build the full `ICombatOutcome` shape the bus publishes. Caller
 * specifies winner via `report.winner` so contract status flipping
 * can be asserted in either direction.
 */
function makeOutcome(opts: {
  matchId: string;
  contractId: string;
  scenarioId?: string;
  winner?: GameSide | 'draw';
  unitDeltas: readonly IUnitCombatDelta[];
}): ICombatOutcome {
  const winner = opts.winner ?? GameSide.Player;
  const report: IPostBattleReport = {
    version: 1,
    matchId: opts.matchId,
    winner,
    reason: 'destruction',
    turnCount: 5,
    units: [],
    mvpUnitId: null,
    log: [],
  };
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId: opts.matchId,
    contractId: opts.contractId,
    scenarioId: opts.scenarioId ?? null,
    endReason: CombatEndReason.Destruction,
    report,
    unitDeltas: opts.unitDeltas,
    capturedAt: '3025-06-15T12:00:00Z',
  });
}

/**
 * Reset every singleton this test mutates. Without these, prior runs'
 * subscriptions leak across tests and `pendingBattleOutcomes` carries
 * stale data into the next case.
 */
function resetWorld(): void {
  resetCampaignStore();
  _resetCombatOutcomeBus();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  // No pilot API here: the vault in memory is the whole vault, loaded as it
  // stands (pilotVaultReadiness).
  usePilotStore.setState({ vaultLoaded: true });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeAll(loadStarMap);

describe('Phase 3 capstone — encounter → outcome → campaign round trip', () => {
  beforeEach(() => {
    resetWorld();
  });

  afterEach(() => {
    resetWorld();
  });

  it('outcomes for matches with no contractId still flow through the queue and post-battle processor', () => {
    // Standalone (non-campaign) matches. Per `add-campaign-combat-loop`
    // D7, the *automatic* enqueue trigger ignores a session with no
    // campaign linkage — a standalone skirmish published on the bus is
    // NOT auto-enqueued. The outcome can still be enqueued explicitly
    // (e.g. by a UI action), and once queued the post-battle processor
    // handles it normally even without a contract binding.
    const store = useCampaignStore();
    store.getState().createCampaign('Standalone Test', 'mercenary');
    store.getState().updateCampaign({});

    const outcome = makeOutcome({
      matchId: 'standalone-1',
      contractId: '',
      unitDeltas: [makeDelta('unit-X')],
    });
    // Strip the contractId per the spec scenario.
    const standalone: ICombatOutcome = { ...outcome, contractId: null };

    // Publishing on the bus does NOT enqueue an unlinked outcome (D7).
    publishCombatOutcome({ matchId: standalone.matchId, outcome: standalone });
    expect(store.getState().getPendingOutcomeCount()).toBe(0);

    // Explicit enqueue still works — the post-battle processor must
    // handle a no-contractId outcome once it is on the queue.
    store.getState().enqueueOutcome(standalone);
    expect(store.getState().getPendingOutcomeCount()).toBe(1);

    store.getState().advanceDay();

    expect(store.getState().getPendingOutcomeCount()).toBe(0);
    expect(store.getState().getProcessedBattleIds()).toContain(
      standalone.matchId,
    );
  });
});
