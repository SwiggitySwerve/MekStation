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

/** The entries for the variants of this record. A test may prepare a mech
 * with only some of its variants. */
export function listedGaps({
  modelId,
  variants,
}: GalleryRecord): ReturnType<typeof readMissingList> {
  const own = new Set(variants.map((v) => v.stockId));
  return listed.filter((gap) => gap.body === modelId && own.has(gap.variant));
}

/** Stock ids of the variants the list names for this mech. A reviewed pair
 * on one point is listed too, but it leaves its variant clear. */
export function listedVariants(record: GalleryRecord): string[] {
  const gaps = listedGaps(record).filter(
    (gap) => gap.kind !== StockGapKind.Shared,
  );
  return Array.from(new Set(gaps.map((gap) => gap.variant))).sort();
}

export async function expectListedGaps(record: GalleryRecord): Promise<void> {
  const rows = await withRosters(recordRows(record));
  const { failures } = weaponSizeReport(rows, listedGaps(record));
  expect(failures).toEqual([]);
  const wanted = listedVariants(record);
  expect(
    record.variants
      .filter((v) => !v.clear)
      .map((v) => v.stockId)
      .sort(),
  ).toEqual(wanted);
  // Nothing but the listed gaps may keep the mech from being clear.
  const { removals, sections, custom, registration, geometry } = record.checks;
  const sound = removals && sections && custom && registration;
  expect(geometry).toBe(sound && !record.review.length && !wanted.length);
}
