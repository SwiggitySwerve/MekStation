/**
 * A new battle stores each salvage item once. What is read back from it is
 * what the battle's full allocation says, and older battles stay as stored.
 */
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';

import {
  applyGmCampaignProjectedEffects,
  projectCampaignEffectsForRecord,
} from '@/lib/interventions/GmCampaignInterventionProjection';
import { DamageLevel } from '@/types/campaign/Salvage';
import { CombatEndReason } from '@/types/combat/CombatOutcome';

import { splitByContract } from '../salvageEngine';
import {
  applyHostileTerritoryModifier,
  splitForCash,
} from '../salvageEngine.allocation';
import {
  salvagePool,
  salvageReport,
  salvageReports,
  storedAllocation,
} from '../storedSalvage';

const item = (
  unitId: string,
  recoveredValue: number,
  part?: string,
): ISalvageCandidate => ({
  source: part ? 'part' : 'unit',
  unitId,
  designation: part ?? unitId,
  destroyedFromBattle: 'b1',
  finalStatus: 'crippled',
  damageLevel: DamageLevel.Heavy,
  originalValue: recoveredValue * 4,
  recoveredValue,
  recoveryPercentage: 0.25,
  repairCostEstimate: 5,
  disposition: 'mercenary',
  status: 'pending',
  ...(part && { partId: `${unitId}::${part}` }),
});

/** Not in the order of value, with two of one part. */
const CANDIDATES = [
  item('e1', 100),
  item('e1', 10, 'Laser'),
  item('e1', 10, 'Laser'),
  item('e2', 400),
  item('e3', 250),
];
const pool = {
  battleId: 'b1',
  contractId: 'c1',
  candidates: CANDIDATES.map(
    (candidate): ISalvageCandidate =>
      candidate.source === 'unit'
        ? {
            ...candidate,
            recovery: { unitRef: candidate.unitId } as NonNullable<
              ISalvageCandidate['recovery']
            >,
          }
        : candidate,
  ),
  totalEstimatedValue: 770,
  hostileTerritory: true,
};
const withdrawal = { endReason: CombatEndReason.Withdrawal };
const none = { totalValue: 0, estimatedRepairCost: 0, candidates: [] };
const SPLITS: Readonly<Record<string, ISalvageAllocation>> = {
  shared: splitByContract(pool, 50),
  'all for the company': splitByContract(pool, 100),
  'all for the employer': splitByContract(pool, 0),
  exchanged: splitForCash(pool, 50, withdrawal),
  'left in hostile territory': applyHostileTerritoryModifier(
    splitByContract(pool, 70),
    withdrawal as Parameters<typeof applyHostileTerritoryModifier>[1],
  ),
  'without a contract': {
    pool: { ...pool, contractId: null },
    mercenaryAward: { side: 'mercenary', ...none },
    employerAward: { side: 'employer', ...none },
    splitMethod: 'standalone',
    processed: false,
  },
};
const strip = (candidates: readonly ISalvageCandidate[]) =>
  candidates.map(({ recovery: _record, ...rest }) => rest);
const campaignOf = (allocation: ISalvageAllocation) => ({
  salvageAllocations: { b1: storedAllocation(allocation) },
});

describe.each(Object.entries(SPLITS))('salvage %s', (_name, full) => {
  const stored = storedAllocation(full);
  const { mercenaryAward, employerAward } = full;

  it('stores each item once and only the records of the company', () => {
    const lists = [
      stored.pool.candidates,
      stored.mercenaryAward.candidates,
      stored.employerAward.candidates,
    ];
    expect(lists.flat()).toHaveLength(CANDIDATES.length);
    expect(stored.mercenaryAward).toEqual(mercenaryAward);
    expect(
      [lists[0], lists[2]].flat().filter((candidate) => candidate.recovery),
    ).toEqual([]);
  });

  it('reads back the pool and the report', () => {
    expect(salvagePool(stored)).toStrictEqual({
      ...full.pool,
      candidates: CANDIDATES,
    });
    expect(salvageReport(campaignOf(full), 'b1')).toStrictEqual({
      matchId: 'b1',
      contractId: full.pool.contractId,
      candidates: strip([
        ...mercenaryAward.candidates,
        ...employerAward.candidates,
      ]),
      totalValueEmployer: employerAward.totalValue,
      totalValueMercenary: mercenaryAward.totalValue,
      hostileTerritoryPenalty:
        full.splitMethod === 'hostile_withdrawal' ? 0.5 : 1,
      ...(full.exchangePaid !== undefined && {
        exchangePaid: full.exchangePaid,
      }),
    });
  });
});

it('keeps the report when the company accepts and refuses items', () => {
  const campaign = campaignOf(SPLITS['all for the company']);
  const { b1 } = campaign.salvageAllocations;
  const decided = {
    ...b1,
    mercenaryAward: {
      ...b1.mercenaryAward,
      candidates: b1.mercenaryAward.candidates.map(
        (candidate, index): ISalvageCandidate => ({
          ...candidate,
          status: index % 2 ? 'accepted' : 'declined',
        }),
      ),
    },
  };
  expect(salvageReport({ salvageAllocations: { b1: decided } }, 'b1')).toEqual(
    salvageReport(campaign, 'b1'),
  );
  expect(salvagePool(decided)).toEqual(salvagePool(b1));
});

it('reads an older battle as it was stored, also one that was auctioned', () => {
  const old = SPLITS.shared;
  const report = {
    matchId: 'b0',
    candidates: [{ ...CANDIDATES[0], disposition: 'auction-mercenary' }],
  } as unknown as ISalvageReport;
  const campaign = {
    salvageAllocations: {
      ...campaignOf(old).salvageAllocations,
      b0: old,
      noReport: old,
    },
    salvageReports: { b0: report },
  };
  expect(salvageReport(campaign, 'b0')).toBe(report);
  expect(salvagePool(old)).toEqual(old.pool);
  expect(Object.keys(salvageReports(campaign)).sort()).toEqual(['b0', 'b1']);
});

it('keeps the report when a game master changes or removes the salvage', () => {
  const campaign = campaignOf(SPLITS.shared);
  const report = salvageReport(campaign, 'b1');
  for (const after of [SPLITS['all for the employer'], undefined]) {
    const effects = projectCampaignEffectsForRecord({
      id: 'fix',
      domainPayload: {
        projectedEffects: [
          { family: 'salvage-allocation', matchId: 'b1', after },
        ],
      },
    } as unknown as Parameters<typeof projectCampaignEffectsForRecord>[0]);
    const next = applyGmCampaignProjectedEffects(
      campaign as unknown as Parameters<
        typeof applyGmCampaignProjectedEffects
      >[0],
      effects,
    );
    expect(next.salvageAllocations!.b1).toEqual(after);
    expect(salvageReport(next, 'b1')).toEqual(report);
  }
});
