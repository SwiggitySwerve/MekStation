/** Which battles a saved record newly counts, and what came with them. */
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';

import { experiencePatches, newBattleResults } from '../coopBattleResult';

const base = serializeCampaign(buildPopulatedCampaign());

function saved(
  battles: readonly string[],
  xp: Readonly<Record<string, number>>,
  payments: readonly string[] = [],
): SerializedCampaignBody {
  return {
    ...base,
    processedBattleIds: battles,
    finances: {
      ...base.finances,
      transactions: [
        ...base.finances.transactions,
        ...payments.map((id) => ({
          id,
          type: 'income',
          amount: 1_000,
          date: base.currentDate,
          description: id,
        })),
      ],
    },
    rosterProjection: {
      campaignId: base.id,
      units: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
      pilots: Object.entries(xp).map(([pilotId, earned]) => ({
        pilotId,
        xp: earned,
        campaignXpEarned: earned,
      })) as unknown as NonNullable<
        SerializedCampaignBody['rosterProjection']
      >['pilots'],
    },
  };
}

it('reports a battle once, with the final payment and the pilots who earned', () => {
  const before = saved(['b1'], { ada: 2, bo: 5 }, ['tx-contract-close-old-1']);
  const after = saved(['b1', 'b2'], { ada: 6, bo: 5 }, [
    'tx-contract-close-old-1',
    'tx-contract-close-c2-9',
    'tx-salaries',
  ]);
  const outcomes = [{ matchId: 'b2', report: { winner: 'opponent' } }];
  expect(
    newBattleResults(before, {
      ...after,
      recentlyAppliedOutcomes: outcomes,
    } as never),
  ).toEqual([
    {
      battleId: 'b2',
      result: 'defeat',
      contractPay: 1_000,
      pilots: [{ pilotId: 'ada', xp: 6, campaignXpEarned: 6 }],
    },
  ]);
  expect(newBattleResults(after, after)).toEqual([]);
});

it('says nothing when a save counts no new battle, whatever else changed', () => {
  expect(
    newBattleResults(
      saved(['b1'], { ada: 2 }),
      saved(['b1'], { ada: 9 }, ['tx-contract-close-c1-1']),
    ),
  ).toEqual([]);
});

it('pays once when two battles are saved together', () => {
  const both = newBattleResults(
    saved([], {}),
    saved(['b1', 'b2'], { ada: 3 }, ['tx-contract-close-c1-1']),
  );
  expect(both.map(({ contractPay }) => contractPay)).toEqual([1_000, 0]);
});

it('gives a roster the totals, so reading a result twice changes nothing', () => {
  const [result] = newBattleResults(saved([], {}), saved(['b1'], { ada: 3 }));
  expect(experiencePatches(result)).toEqual(
    new Map([['ada', { xp: 3, campaignXpEarned: 3 }]]),
  );
});
