/**
 * How a campaign keeps the salvage of a battle, and how it is read back.
 *
 * Each candidate is stored once, in the award it went to. The pool then only
 * keeps the order its candidates had, and the report is built when it is
 * asked for. A pool with an `order` is stored this way. Older battles hold a
 * full pool and a report of their own, and those are returned as they are.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvagePool,
  ISalvageReport,
} from '@/types/campaign/Salvage';

type SalvageRecords = Pick<ICampaign, 'salvageAllocations' | 'salvageReports'>;

/** The company's candidates, then the employer's. */
const awarded = ({
  mercenaryAward,
  employerAward,
}: ISalvageAllocation): readonly ISalvageCandidate[] => [
  ...mercenaryAward.candidates,
  ...employerAward.candidates,
];

/**
 * A combat record is large, and only the one of a wreck the company was
 * awarded is read (`salvageUnitEnrollment.ts`).
 */
export const withoutRecovery = ({
  recovery: _record,
  ...candidate
}: ISalvageCandidate): ISalvageCandidate => candidate;

/** Two of one part off the same wreck are alike, so either may match. */
const sameItem = (a: ISalvageCandidate, b: ISalvageCandidate): boolean =>
  a.source === b.source && a.unitId === b.unitId && a.partId === b.partId;

/**
 * What the campaign stores of a new allocation. Without a contract nobody is
 * awarded anything, so the candidates stay in the pool.
 */
export function storedAllocation(
  allocation: ISalvageAllocation,
): ISalvageAllocation {
  const { pool, employerAward } = allocation;
  const items = new Map(awarded(allocation).entries());
  const split = items.size > 0;
  const order = pool.candidates.flatMap((candidate) => {
    const found = Array.from(items).find(([, item]) =>
      sameItem(item, candidate),
    );
    if (!found) return [];
    items.delete(found[0]);
    return [found[0]];
  });
  return {
    ...allocation,
    pool: {
      ...pool,
      candidates: split ? [] : pool.candidates.map(withoutRecovery),
      order,
    },
    employerAward: {
      ...employerAward,
      candidates: employerAward.candidates.map(withoutRecovery),
    },
  };
}

/** The pool as it was before the split. */
export function salvagePool(allocation: ISalvageAllocation): ISalvagePool {
  const { order, ...pool } = allocation.pool;
  if (!order?.length) return pool;
  const items = awarded(allocation);
  return {
    ...pool,
    candidates: order.flatMap((at) => {
      const item = items[at];
      return item
        ? {
            ...withoutRecovery(item),
            disposition: 'mercenary' as const,
            status: 'pending' as const,
          }
        : [];
    }),
  };
}

/**
 * The report of a battle's salvage as it was divided: accepting or refusing
 * an item later does not change it.
 */
export function salvageReport(
  { salvageAllocations, salvageReports }: SalvageRecords,
  matchId: string,
): ISalvageReport | undefined {
  const stored = salvageReports?.[matchId];
  const allocation = salvageAllocations?.[matchId];
  if (stored || !allocation?.pool.order) return stored;
  const { pool, mercenaryAward, employerAward, exchangePaid } = allocation;
  return {
    matchId: pool.battleId,
    contractId: pool.contractId,
    candidates: awarded(allocation).map((candidate) => ({
      ...withoutRecovery(candidate),
      status: 'awarded',
    })),
    totalValueEmployer: employerAward.totalValue,
    totalValueMercenary: mercenaryAward.totalValue,
    hostileTerritoryPenalty:
      allocation.splitMethod === 'hostile_withdrawal' ? 0.5 : 1,
    ...(exchangePaid !== undefined && { exchangePaid }),
  };
}

/** The report of every battle that has one, by match id. */
export function salvageReports(
  campaign: SalvageRecords,
): Readonly<Record<string, ISalvageReport>> {
  const ids = Object.keys({
    ...campaign.salvageReports,
    ...campaign.salvageAllocations,
  });
  return Object.fromEntries(
    ids.flatMap((id) => {
      const report = salvageReport(campaign, id);
      return report ? [[id, report]] : [];
    }),
  );
}
