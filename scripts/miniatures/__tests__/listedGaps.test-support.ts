/**
 * Holds a prepared gallery mech to the one list of stock guns without a good
 * place, in both directions: a new gap fails, and so does a listed one that
 * is gone.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { prepareBody } from '../gallery/prepare';

import list from '../mounts/missingStockGuns.json';
import {
  readMissingList,
  recordRows,
  StockGapKind,
  weaponSizeReport,
  withRosters,
} from '../weaponSizeCheck';

const listed = readMissingList(list);

type GalleryRecord = Awaited<ReturnType<typeof prepareBody>>['record'];

/** Stock ids of the variants the list names for this mech. A reviewed pair
 * on one point is listed too, but it leaves its variant clear. */
export function listedVariants({ modelId }: GalleryRecord): string[] {
  const gaps = listed.filter(
    (gap) => gap.body === modelId && gap.kind !== StockGapKind.Shared,
  );
  return Array.from(new Set(gaps.map((gap) => gap.variant))).sort();
}

export async function expectListedGaps(record: GalleryRecord): Promise<void> {
  const rows = await withRosters(recordRows(record));
  const { failures } = weaponSizeReport(rows, listed);
  expect(failures).toEqual([]);
  expect(
    record.variants
      .filter((v) => !v.clear)
      .map((v) => v.stockId)
      .sort(),
  ).toEqual(listedVariants(record));
}
