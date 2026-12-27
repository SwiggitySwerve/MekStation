/**
 * Phase 3 round trip: a combat outcome with no contract binding.
 *
 * The bus does not enqueue it automatically; enqueued explicitly, the day
 * pipeline drains it and stamps `processedBattleIds`. The contract-linked
 * round trip is in `phase4CampaignRoundTrip.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { loadStarMap } from '@/lib/starmap/starMap';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { makeDelta, makeOutcome, resetWorld } from './roundTrip.test-helpers';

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
