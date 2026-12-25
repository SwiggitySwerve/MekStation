/**
 * The combat record of a wreck is large, and only an award's is read
 * (`salvageUnitEnrollment.ts`), so a campaign stores it there and nowhere else.
 * Saves from before that also hold it in the pool and in the report.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ISalvageCandidate } from '@/types/campaign/Salvage';

import { toCanonicalJson } from '@/utils/events/hashUtils';

/** The candidates without the wrecks' combat records. */
export function withoutRecovery(
  candidates: readonly ISalvageCandidate[],
): readonly ISalvageCandidate[] {
  return candidates.map(({ recovery: _record, ...candidate }) => candidate);
}

/** Each wreck's record among the candidates, with the unit it is of. */
const recordsIn = (candidates: readonly ISalvageCandidate[]): string[] =>
  candidates.flatMap(({ unitId, recovery }) =>
    recovery ? [toCanonicalJson({ unitId, recovery })] : [],
  );

type SalvageHolder = Pick<ICampaign, 'salvageAllocations' | 'salvageReports'>;

/**
 * The campaign without the records in the pools and reports of its battles, or
 * the same object when there is none to take out. A battle keeps all of its
 * records unless its awards hold every one of them with the same content.
 */
export function withoutUnreadRecords<C extends SalvageHolder>(campaign: C): C {
  const salvageAllocations = { ...campaign.salvageAllocations };
  const salvageReports = { ...campaign.salvageReports };
  let found = false;
  for (const [matchId, allocation] of Object.entries(salvageAllocations)) {
    const { pool, mercenaryAward, employerAward } = allocation;
    const report = salvageReports[matchId];
    const copies = recordsIn([
      ...pool.candidates,
      ...(report?.candidates ?? []),
    ]);
    if (copies.length === 0) continue;
    const awarded = new Set(
      recordsIn([...mercenaryAward.candidates, ...employerAward.candidates]),
    );
    if (!copies.every((record) => awarded.has(record))) continue;
    found = true;
    salvageAllocations[matchId] = {
      ...allocation,
      pool: { ...pool, candidates: withoutRecovery(pool.candidates) },
    };
    if (report)
      salvageReports[matchId] = {
        ...report,
        candidates: withoutRecovery(report.candidates),
      };
  }
  if (!found) return campaign;
  return {
    ...campaign,
    salvageAllocations,
    ...(campaign.salvageReports && { salvageReports }),
  };
}
