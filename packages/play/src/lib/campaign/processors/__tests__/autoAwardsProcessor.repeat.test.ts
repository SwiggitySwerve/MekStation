/**
 * A held award is not granted again.
 *
 * The checkers read lasting facts, so a stackable award would otherwise be
 * paid again on every monthly run for the same ones.
 *
 * No catalog award is stackable today, so this suite marks `first-blood`
 * stackable through the catalog module the engine reads.
 */

import {
  campaignDayStores,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { createAutoAwardsProcessor } from '../autoAwardsProcessor';
import {
  clearStores,
  createTestCampaign,
  seedStores,
} from './autoAwardsProcessor.test-helpers';

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('@/types/award/AwardCatalog', () =>
  jest
    .requireActual<
      typeof import('../../awards/__tests__/stackableAward.test-helpers')
    >('../../awards/__tests__/stackableAward.test-helpers')
    .catalogWithStackableFirstBlood(),
);

const FIRST_OF_JULY = new Date('3025-07-01T00:00:00Z');
const FIRST_GRANT = {
  awardId: 'first-blood',
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-test' },
  timesEarned: 1,
};

beforeEach(() => {
  seedStores({ campaignKills: 10 }, { awards: [FIRST_GRANT] });
});

afterEach(clearStores);

describe('autoAwardsProcessor repeat grants', () => {
  it('does not give a held stackable award again for the same kills', () => {
    const campaign = createTestCampaign({ currentDate: FIRST_OF_JULY });

    const result = autoAwardsProcessor.process(campaign, FIRST_OF_JULY);

    expect(
      result.events.some(
        (e) => (e.data as { awardId?: string }).awardId === 'first-blood',
      ),
    ).toBe(false);
    const awards = usePilotStore.getState().pilots[0].awards ?? [];
    expect(awards.filter((a) => a.awardId === 'first-blood')).toEqual([
      FIRST_GRANT,
    ]);
  });
});
