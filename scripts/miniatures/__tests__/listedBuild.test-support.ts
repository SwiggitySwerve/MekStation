/**
 * Holds one measured gallery level to the one list of stock guns without a
 * good place, as expectListedGaps holds a whole prepared record.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { measureLevel } from '../gallery/measure';

import { weaponSizeReport, withRosters } from '../weaponSizeCheck';
import { listedGaps, listedVariants } from './listedGaps.test-support';

type Measured = Pick<
  Awaited<ReturnType<typeof measureLevel>>,
  'record' | 'stockIssues'
>;

/** `stockIds` name the loadouts in the order they were measured. */
export async function expectListedBuild(
  modelId: string,
  tonnage: number,
  stockIds: readonly string[],
  { record, stockIssues }: Measured,
): Promise<void> {
  expect(stockIssues).toHaveLength(stockIds.length);
  const build = {
    modelId,
    variants: stockIds.map((stockId) => ({ stockId })),
  } as Parameters<typeof listedGaps>[0];
  expect(stockIds.filter((_, i) => stockIssues[i].length).sort()).toEqual(
    listedVariants(build),
  );
  const rows = await withRosters(
    stockIds.map((stockId, i) => ({
      variant: `${modelId} ${stockId}`,
      stockId,
      table: record.table,
      tonnage,
      // One table stands for both levels here.
      issues: { studio: stockIssues[i], board: stockIssues[i] },
      // Tools are fitted after the levels: only a whole record knows them.
      shown: { unresolved: [], warnings: [] },
    })),
  );
  expect(weaponSizeReport(rows, listedGaps(build)).failures).toEqual([]);
}
