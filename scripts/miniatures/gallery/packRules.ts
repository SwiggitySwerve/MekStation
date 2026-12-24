/**
 * Whether a measured gallery body may go in a pack. Pure: no files and no
 * measuring.
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';

import type { prepareBody } from './prepare';

import { LEVELS } from '../mounts/geometry';
import { withheldMounts, type IStockGap } from '../weaponSizeCheck';
import { StockGapKind } from './fittingIssues';

export type Result = Awaited<ReturnType<typeof prepareBody>>;
type Row = Result['record']['variants'][number];

/** What every stock version's row has. A row with more has a tool or gun
 * which a gallery script fitted by itself. The game has only the points. */
const PLAIN: Readonly<Record<string, true>> = {
  stockId: true,
  weapons: true,
  warnings: true,
  unresolved: true,
  studio: true,
  board: true,
  hanging: true,
  clear: true,
};

/** The hand weapons of this version which have no model, and which the list
 * of gaps of this body withholds by name. */
export function listedHandWeapons(
  { stockId, warnings }: Row,
  mounts: readonly IMiniatureMount[],
  gaps: readonly IStockGap[],
): IMiniatureMount[] {
  return withheldMounts({ unresolved: [], warnings }, mounts).filter(
    (mount) =>
      describeMountStyle(mount).style.family === 'melee' &&
      gaps.some(
        (gap) =>
          gap.kind === StockGapKind.Withheld &&
          gap.variant === stockId &&
          gap.gun === mount.name &&
          gap.location === mount.location,
      ),
  );
}

/** What keeps a version from being clear, apart from the items left off.
 * A roster alone can do it, with every gun of its level lists placed. */
function versionFaults(
  { studio, board, unresolved, warnings }: Row,
  leftOff: readonly IMiniatureMount[],
): string[] {
  const listed = new Set(
    leftOff.map((mount) => 'missing-style:' + mount.instanceId),
  );
  const faults = [
    ...studio,
    ...board,
    ...unresolved.map((gun) => 'unresolved:' + gun),
    ...warnings.filter((warning) => !listed.has(warning)),
  ];
  // Jets and fittings are only remarks: they never keep a version from being
  // clear. With an item left off, they are not faults beside it.
  return leftOff.length
    ? faults.filter((fault) => !/^(jet|fitting):/.test(fault))
    : faults;
}

/** A print which a person looked at: its file, the notes the measurement gave
 * and why the body is good all the same. */
export interface IReviewedPrint {
  readonly sourceHash: string;
  readonly notes: readonly string[];
  readonly why: string;
}

/** Everything the measurement noted about taking the printed guns off. The
 * review list leaves out what the cuts themselves warned about, so those are
 * added from the levels. */
export function removalNotes({
  review,
  levels,
}: Pick<Result['record'], 'review' | 'levels'>): string[] {
  return [
    ...review,
    ...LEVELS.flatMap((level) =>
      levels[level].warnings.map((warning) => level + ':' + warning),
    ).filter((note) => !review.includes(note)),
  ];
}

/** The notes which differ from the reviewed ones, in either direction. */
function noteChanges(
  found: readonly string[],
  reviewed: readonly string[] | undefined,
): string[] {
  const without = (all: readonly string[], taken: readonly string[]) => {
    const rest = [...all];
    for (const note of taken) {
      const at = rest.indexOf(note);
      if (at >= 0) rest.splice(at, 1);
    }
    return rest;
  };
  return [
    ...without(found, reviewed ?? []).map(
      (note) => 'note not reviewed: ' + note,
    ),
    ...without(reviewed ?? [], found).map(
      (note) => 'reviewed note gone: ' + note,
    ),
  ];
}

/** Why the game would not show this body as the gallery does. `printed` are
 * the versions with a print of their own, which stays. A failed removal check
 * passes only where a person reviewed exactly the notes it came with. */
export function galleryBodyProblems(
  {
    checks,
    review,
    variants,
  }: {
    readonly checks: Pick<
      Result['record']['checks'],
      'removals' | 'custom' | 'registration'
    >;
    readonly review: readonly string[];
    readonly variants: readonly Row[];
  },
  printed: ReadonlySet<string>,
  {
    notes,
    leftOff,
  }: {
    readonly notes?: readonly string[];
    readonly leftOff?: ReadonlyMap<string, readonly IMiniatureMount[]>;
  } = {},
): string[] {
  const problems: string[] = [];
  if (!checks.removals) {
    const changes = noteChanges(review, notes);
    if (!notes || changes.length)
      problems.push('failed check: removals', ...changes);
  }
  for (const key of ['custom', 'registration'] as const)
    if (!checks[key]) problems.push('failed check: ' + key);
  for (const row of variants) {
    const faults = row.clear
      ? []
      : versionFaults(row, leftOff?.get(row.stockId) ?? []);
    const excused = !row.clear && !faults.length && leftOff?.has(row.stockId);
    if (!row.clear && !excused)
      problems.push(row.stockId + ': ' + faults.join(', '));
    const fitted = Object.entries(row).filter(
      ([key, value]) => !PLAIN[key] && value !== undefined,
    );
    if (fitted.length && !printed.has(row.stockId))
      problems.push(
        row.stockId +
          ' has a fitting only the gallery draws: ' +
          fitted.map(([key]) => key).join(', '),
      );
  }
  return problems;
}
