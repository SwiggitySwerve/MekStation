import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';

import { battleWithoutUnits } from './battleWithoutUnits.test-helpers';

const makeOutcome = (matchId: string): ICombatOutcome =>
  battleWithoutUnits(matchId, {
    scenarioId: null,
    capturedAt: '2026-04-25T00:00:00.000Z',
  });

describe('useCampaignStore.markBattleReviewed', () => {
  it('records an epoch-ms reviewedAt timestamp for the matchId', () => {
    const store = createCampaignStore();
    store.getState().enqueueOutcome(makeOutcome('match-1'));

    const before = Date.now();
    store.getState().markBattleReviewed('match-1');
    const after = Date.now();

    const reviewedAt = store.getState().reviewedBattleIds['match-1'];
    expect(reviewedAt).toBeDefined();
    expect(reviewedAt as number).toBeGreaterThanOrEqual(before);
    expect(reviewedAt as number).toBeLessThanOrEqual(after);
  });

  it('leaves other pending outcomes untouched', () => {
    const store = createCampaignStore();
    store.getState().enqueueOutcome(makeOutcome('match-1'));
    store.getState().enqueueOutcome(makeOutcome('match-2'));

    store.getState().markBattleReviewed('match-1');

    expect(store.getState().getPendingOutcomeCount()).toBe(1);
    expect(store.getState().reviewReady('match-2')).toBe(true);
    expect(store.getState().reviewedBattleIds['match-2']).toBeUndefined();
  });

  it('is a no-op for an unknown matchId (no entry in queue)', () => {
    const store = createCampaignStore();
    store.getState().enqueueOutcome(makeOutcome('match-1'));

    store.getState().markBattleReviewed('match-x');

    expect(store.getState().getPendingOutcomeCount()).toBe(1);
    expect(store.getState().reviewedBattleIds['match-x']).toBeDefined();
  });

  it('is a no-op for an empty matchId', () => {
    const store = createCampaignStore();
    store.getState().enqueueOutcome(makeOutcome('match-1'));

    store.getState().markBattleReviewed('');

    expect(store.getState().getPendingOutcomeCount()).toBe(1);
    expect(store.getState().reviewedBattleIds['']).toBeUndefined();
  });
});
