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

/** Mechs where a custom trial gun at table size meets armor or another part.
 * On every other mech all custom trials fit. The list is exact both ways. */
const CUSTOM_BLOCKED: ReadonlySet<string> = new Set([
  'ares-ars-v1b-hades',
  'celerity-clr-03-oc',
  'cossack-standing',
  'crimson-hawk-3',
  'excalibur-standard',
  'falconer-flc-8r',
  'fire-falcon-prime',
  'hatamoto-kaeru-htm-35k',
  'hauptmann-ha1-of',
  'juggernaut-build-1',
  'lightray-lgh-4y',
  'mongoose-ii-mon-266',
  'penetrator-ptr-4d',
  'shootist-st-9c',
  'silver-fox-svr-5y',
  'super-wasp-standard',
  'titan-ti-1aj',
  'tundra-wolf-4',
  'ursa-ura-2a',
  'viking-vkg-2g',
]);
/** The one print whose torso seats have no collar match between its meshes. */
const UNREGISTERED = 'vulture-twin-pods';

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
  // State each flag here: read from the record alone, a broken one would only
  // lower what is expected of `geometry`.
  const { modelId, checks, review } = record;
  expect(checks).toMatchObject({
    sections: true,
    custom: !CUSTOM_BLOCKED.has(modelId),
    registration: modelId !== UNREGISTERED,
  });
  if (checks.removals)
    expect(review.filter((note) => note.startsWith('strip-'))).toEqual([]);
  // Nothing but the listed gaps may keep the mech from being clear.
  const { removals, sections, custom, registration, geometry } = checks;
  const sound = removals && sections && custom && registration;
  expect(geometry).toBe(sound && !review.length && !wanted.length);
}
