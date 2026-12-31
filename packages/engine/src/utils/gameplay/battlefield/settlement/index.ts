/** Lays the settlement of a site on its finished ground. */
import type { IGuaranteeFault } from '@/types/battlefield/Battlefield';

import type { ISettlementWork } from './site';

import { KINDS } from './kinds';

/**
 * Builds the settlement of the draft's site beside the roads already in `work`
 * and says what it lacks. Nothing for a site without one.
 *
 * @throws RangeError for a kind without a builder.
 */
export function layOutSettlement(
  work: ISettlementWork,
): readonly IGuaranteeFault[] {
  const { board, site } = work.draft;
  if (site.settlement === 'none') return [];
  const kind = KINDS[site.settlement];
  if (!kind)
    throw new RangeError(`No builder for settlement ${site.settlement}`);
  const reach = Math.max(
    2,
    Math.min(kind.most, Math.round(board.radius * kind.reach)),
  );
  return kind
    .build({ ...work, reach })
    .map((text) => ({ guarantee: 'settlement', text }));
}
