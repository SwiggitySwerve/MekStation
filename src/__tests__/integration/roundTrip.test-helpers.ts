/** Synthetic battle outcomes and singleton reset for the round-trip suites. */
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { _resetCombatOutcomeBus } from '@/engine/combatOutcomeBus';
import { withIdentityManifest } from '@/lib/campaign/__tests__/identityBattleUnitManifest';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { resetCampaignStore } from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

/**
 * Build an `IUnitCombatDelta` with reasonable damage. Reused by both
 * the synthetic outcome construction and the unit max-state seeding.
 */
export function makeDelta(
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
 * specifies winner via `report.winner` so contract status flipping can
 * be asserted in either direction.
 */
export function makeOutcome(opts: {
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
export function resetWorld(): void {
  resetCampaignStore();
  _resetCombatOutcomeBus();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  // No pilot API here: the vault in memory is the whole vault, loaded as it
  // stands (pilotVaultReadiness).
  usePilotStore.setState({ vaultLoaded: true });
}
