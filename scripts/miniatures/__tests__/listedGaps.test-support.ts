/**
 * Holds a prepared gallery mech to the one list of stock guns without a good
 * place, in both directions: a new gap fails, and so does a listed one that
 * is gone. A gun whose back stands in the air is held to its own list, which
 * only says how far it may hang.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  LEVELS,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { prepareBody } from '../gallery/prepare';

import { hangingReport, readHangingList } from '../hangingGuns';
import hanging from '../mounts/hangingGuns.json';
import list from '../mounts/missingStockGuns.json';
import {
  readMissingList,
  recordRows,
  StockGapKind,
  weaponSizeReport,
  withRosters,
} from '../weaponSizeCheck';
import faults from './galleryFaults.json';

const listed = readMissingList(list);
const hangs = readHangingList(hanging);

/** The guns of these variants which hang without leave, or too far. */
export const wrongHangs = (
  rows: Parameters<typeof hangingReport>[0],
): string[] => hangingReport(rows, hangs).failures;

/** The known faults of a print, apart from its stock guns. */
interface IKnownFaults {
  readonly removals?: false;
  readonly review?: readonly string[];
  readonly registrationIssues?: LevelFaults;
  /** Custom trial guns at table size that meet armor or another part. Those
   * of the full loadout and of the single probes are kept apart, so that one
   * cannot hide the other. */
  readonly customIssues?: LevelFaults;
  readonly probeIssues?: LevelFaults;
}
type LevelFaults = Readonly<Record<MountLevel, readonly string[]>>;

/** Exact both ways. A print that is not named here has none. */
const FAULTS: Readonly<Record<string, IKnownFaults | undefined>> =
  faults as Readonly<Record<string, IKnownFaults>>;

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
  expect(wrongHangs(rows)).toEqual([]);
  const wanted = listedVariants(record);
  expect(
    record.variants
      .filter((v) => !v.clear)
      .map((v) => v.stockId)
      .sort(),
  ).toEqual(wanted);
  // State each fault here: read from the record alone, a broken flag would
  // only lower what is expected of `geometry`.
  const { checks, review } = record;
  const known = FAULTS[record.modelId] ?? {};
  expect(checks).toMatchObject({
    sections: true,
    custom: !known.customIssues && !known.probeIssues,
    registration: !known.registrationIssues,
    removals: known.removals ?? true,
  });
  expect([...review].sort()).toEqual(known.review ?? []);
  for (const level of LEVELS) {
    const found = record.levels[level];
    expect(found.issues).toEqual([]);
    expect(found.sectionIssues).toEqual([]);
    for (const kind of [
      'registrationIssues',
      'customIssues',
      'probeIssues',
    ] as const)
      expect([kind, [...found[kind]].sort()]).toEqual([
        kind,
        known[kind]?.[level] ?? [],
      ]);
  }
  // Nothing but the listed gaps may keep the mech from being clear.
  const { removals, sections, custom, registration, geometry } = checks;
  const sound = removals && sections && custom && registration;
  expect(geometry).toBe(sound && !review.length && !wanted.length);
}
