/**
 * Seam test for audit finding D-6 (2026-06-09 audit, remediation W3.4).
 *
 * The review page's Apply runs `applyPostBattle` → `updateCampaign` →
 * `markBattleReviewed`. Pre-fix, only the campaign-embedded
 * `processedBattleIds` ledger learned about the applied match — the
 * STORE-level ledger (the one `advanceDay` and the enqueue dedup guard
 * read) was never updated, so the next
 * `advanceDay` rebuilt the campaign from the stale store ledger and a
 * re-published outcome could re-enqueue + double-apply.
 */
import type { ICampaignWithBattleState } from '@/lib/campaign/processors/postBattleProcessor';
import type { ICampaignWithSalvageState } from '@/lib/campaign/processors/salvageProcessor';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { applyPostBattle } from '@/lib/campaign/processors/postBattleProcessor';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import locust from '../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';

/** Minimal campaign-linked outcome (no unit deltas — ledger-only test). */
function makeOutcome(matchId: string): ICombatOutcome {
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: 'contract-1',
    scenarioId: 'scenario-1',
    endReason: CombatEndReason.ObjectiveMet,
    capturedAt: '2026-06-09T00:00:00.000Z',
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'objective',
      turnCount: 1,
      units: [],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe('review-page Apply syncs the store-level processedBattleIds ledger (D-6)', () => {
  /** Replays the exact review-page Apply sequence against a live store. */
  function applyViaReviewPage(
    store: ReturnType<typeof createCampaignStore>,
    outcome: ICombatOutcome,
  ): void {
    const state = store.getState();
    const campaign = state.campaign as ICampaignWithBattleState;
    const result = applyPostBattle(outcome, campaign, campaignDayStores);
    state.updateCampaign(result.campaign);
    state.markBattleReviewed(outcome.matchId);
  }

  it('marks the applied match processed at store level and persists it', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Review Ledger Co.', 'mercenary');
    const outcome = makeOutcome('match-review-1');
    store.getState().enqueueOutcome(outcome);

    applyViaReviewPage(store, outcome);

    // Store-level ledger learned about the applied battle…
    expect(store.getState().processedBattleIds).toContain('match-review-1');
    // …and the persisted record carries it (so a reload keeps the dedup).
    const stored = localStorage.getItem('campaign-store');
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored!) as {
      state: { campaign: { processedBattleIds: string[] } };
    };
    expect(parsed.state.campaign.processedBattleIds).toContain(
      'match-review-1',
    );
  });

  it('names the wrecks of an applied battle on the next day, also after a reload', async () => {
    await loadStarMap();
    // This tab has read no design yet, as after a reload of the page.
    jest
      .spyOn(getCanonicalUnitService(), 'getById')
      .mockResolvedValue(locust as never);
    const store = createCampaignStore();
    store.getState().createCampaign('Review Salvage Co.', 'mercenary');
    const outcome: ICombatOutcome = {
      ...makeOutcome('match-review-3'),
      unitDeltas: [
        {
          unitId: 'enemy-1',
          unitRef: 'locust-lct-1v',
          side: GameSide.Opponent,
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
          armorRemaining: { CT: 0 },
          internalsRemaining: { CT: 0 },
          destroyedLocations: [],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          pilotState: {
            conscious: true,
            wounds: 0,
            killed: false,
            finalStatus: PilotFinalStatus.Active,
          },
        },
      ],
    };
    store.getState().enqueueOutcome(outcome);
    applyViaReviewPage(store, outcome);

    await store.getState().advanceDay();

    const { salvageAllocations } = store.getState()
      .campaign as ICampaignWithSalvageState;
    expect(
      salvageAllocations?.['match-review-3']?.pool.candidates[0].designation,
    ).toBe('Locust LCT-1V');
  });

  it('rejects a re-published outcome for an already-applied match', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Review Dedup Co.', 'mercenary');
    const outcome = makeOutcome('match-review-2');
    store.getState().enqueueOutcome(outcome);

    applyViaReviewPage(store, outcome);

    // The combat-outcome bus may re-publish the same matchId (HMR, replay,
    // reconnect). The enqueue guard reads the STORE ledger — it must now
    // know the battle was applied via the review page.
    store.getState().enqueueOutcome(makeOutcome('match-review-2'));
    expect(store.getState().getPendingOutcomes()).toHaveLength(0);
  });
});
