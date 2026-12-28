import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import { type ICombatOutcome } from '@/types/combat/CombatOutcome';

import { battleWithoutUnits } from './battleWithoutUnits.test-helpers';

const makeOutcome = (matchId: string): ICombatOutcome =>
  battleWithoutUnits(matchId, {
    scenarioId: null,
    capturedAt: '2026-04-25T00:00:00.000Z',
  });

describe('useCampaignStore.reviewReady', () => {
  it('returns false for an empty matchId', () => {
    const store = createCampaignStore();
    expect(store.getState().reviewReady('')).toBe(false);
  });

  it('returns true once the matching outcome has been enqueued', () => {
    const store = createCampaignStore();
    store.getState().enqueueOutcome(makeOutcome('match-1'));
    expect(store.getState().reviewReady('match-1')).toBe(true);
    expect(store.getState().reviewReady('match-2')).toBe(false);
  });
});
