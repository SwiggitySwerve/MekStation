/**
 * Holds one measured gallery level to the one list of stock guns without a
 * good place, as expectListedGaps holds a whole prepared record.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { measureLevel } from '../gallery/measure';

import { weaponSizeReport, withRosters } from '../weaponSizeCheck';
import {
  listedGaps,
  listedVariants,
  wrongHangs,
} from './listedGaps.test-support';

type Measured = Pick<
  Awaited<ReturnType<typeof measureLevel>>,
  'record' | 'stockIssues' | 'stockBacks'
>;

const listedOnly = (hang: Measured['stockBacks'][number][number]) => ({
  ...hang,
  gap: 0,
});

/** `stockIds` name the loadouts in the order they were measured. A level
 * alone doesn't know the tools of the print, which are fitted later: `tools`
 * names each one that the whole record confirms. */
export async function expectListedBuild(
  modelId: string,
  tonnage: number,
  stockIds: readonly string[],
  { record, stockIssues, stockBacks }: Measured,
  tools: readonly string[] = [],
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
      // A board measured alone doesn't follow the studio's seats, so only a
      // whole record can be held to the distances. Here a line is enough.
      hanging: { studio: stockBacks[i].map(listedOnly), board: [] },
    })),
  );
  const found = new Set<string>();
  const drawn = rows.map((row) => ({
    ...row,
    withheld: row.withheld?.filter(({ instanceId }) => {
      const tool = tools.includes(instanceId);
      if (tool) found.add(instanceId);
      return !tool;
    }),
  }));
  expect(Array.from(found).sort()).toEqual([...tools].sort());
  expect(weaponSizeReport(drawn, listedGaps(build)).failures).toEqual([]);
  expect(wrongHangs(drawn)).toEqual([]);
}
