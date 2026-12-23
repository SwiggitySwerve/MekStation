/**
 * One print as the gallery prepares it from this checkout, and the live weapon
 * size check of its stock variants. Both are the gallery's own; nothing here
 * decides whether a gun has a place.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { IGalleryGeometry, IRemoval } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody, type IMeasuredBodies } from '../gallery/prepare';
import { readBodyRecipes } from '../mounts/bodies';
import {
  gapKey,
  recordRows,
  weaponSizeReport,
  withRosters,
  type IStockGap,
  type IStockRow,
} from '../weaponSizeCheck';

export interface ILiveGaps {
  readonly gaps: readonly IStockGap[];
  /** Faults which no list of gaps excuses. */
  readonly wrong: readonly string[];
  /** What the gallery's record finds beyond the stock variants, and its
   * checks which fail. */
  readonly faults: readonly string[];
}

export interface IMech {
  readonly printId: string;
  readonly referenceId: string;
  readonly tonnage: number;
  readonly geometry: IGalleryGeometry;
  readonly surfaces: Readonly<Record<MountLevel, readonly IMiniatureSurface[]>>;
  readonly tables: Readonly<Record<MountLevel, IChassisHardpointTable>>;
  readonly surfaceHash: Readonly<Record<MountLevel, string>>;
  /** The artist's collars at each level, and the variant they are matched
   * with. */
  readonly paired: Readonly<Record<MountLevel, readonly IRemoval[]>>;
  readonly stockId: string;
  readonly rows: readonly IStockRow[];
  readonly live: ILiveGaps;
}

/** Why a print cannot be measured, though it is a print of the gallery. */
export class Unmeasurable extends Error {}

const MANIFEST = join(__dirname, '../../../public/miniatures/manifest.json');

/** The mech of every print id of the gallery and the prepared bodies. */
export function printReferences(file = MANIFEST): Map<string, string> {
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
    readonly bodies: readonly {
      readonly referenceId: string;
      readonly models: readonly { readonly id: string }[];
    }[];
  };
  return new Map([
    ...manifest.bodies.flatMap((body) =>
      body.models.map((m) => [m.id, body.referenceId] as const),
    ),
    ...readBodyRecipes().map((r) => [r.body.id, r.body.referenceId] as const),
  ]);
}

/** Why the gallery does not prepare this print at all, if it does not. */
export function unmeasurableReason(printId: string): string | undefined {
  const referenceId = printReferences().get(printId);
  const approved = readBodyRecipes().filter((r) => r.approvals.length);
  if (approved.some((r) => r.body.id === printId))
    return 'a prepared mount body: its bare surfaces are not among the released model files, so nothing can be measured here';
  if (approved.some((r) => r.body.referenceId === referenceId))
    return 'its mech has an approved mount body, so the gallery no longer prepares any of its prints: nothing can be measured here';
}

type Prepared = Awaited<ReturnType<typeof prepareBody>>;

/** The gallery's own findings on a record, without those of single stock
 * variants, which the weapon size check counts. */
export function recordFaults(
  { variants, checks }: Pick<Prepared['record'], 'variants' | 'checks'>,
  { issues }: Pick<Prepared['row'], 'issues'>,
): string[] {
  const variant = (issue: string) =>
    variants.some((v) => issue.startsWith(v.stockId + ':'));
  return [
    ...issues.filter((issue) => !variant(issue)),
    ...(['removals', 'sections', 'custom', 'registration'] as const)
      .filter((key) => !checks[key])
      .map((key) => 'check:' + key),
  ];
}

/** Prepare a print and check its stock variants, with the committed
 * connection points or with those of `pointsDirectory`. */
export async function prepareMech(
  printId: string,
  pointsDirectory?: string,
): Promise<IMech> {
  const referenceId = printReferences().get(printId);
  if (!referenceId) throw Error('Unknown print ' + printId);
  const reason = unmeasurableReason(printId);
  if (reason) throw new Unmeasurable(reason);
  const { jobs, recipes, directory } = readGalleryJobs([referenceId]);
  const measured = new Map<string, IMeasuredBodies>();
  const { record, row } = await prepareBody(
    jobs[0],
    recipes,
    directory,
    false,
    {
      pointsDirectory,
      onMeasured: (bodies) => measured.set(bodies.modelId, bodies),
    },
  );
  if (record.modelId !== printId)
    throw new Unmeasurable(
      `the gallery shows ${referenceId} with the print ${record.modelId}, not this one`,
    );
  const rows = await withRosters(recordRows(record));
  const { found, wrong } = weaponSizeReport(rows, []);
  const bodies = measured.get(printId)!;
  return {
    printId,
    referenceId,
    tonnage: record.tonnage,
    geometry: bodies.geometry,
    surfaces: bodies.surfaces,
    paired: bodies.paired,
    stockId: record.stockId,
    tables: {
      studio: record.levels.studio.table,
      board: record.levels.board.table,
    },
    surfaceHash: Object.fromEntries(
      LEVELS.map((l) => [l, record.levels[l].surfaceHash]),
    ) as Record<MountLevel, string>,
    rows,
    live: { gaps: found, wrong, faults: recordFaults(record, row) },
  };
}

/** What `list` holds beyond `other`, counting repeated entries. */
export function without<T>(
  list: readonly T[],
  other: readonly T[],
  key: (item: T) => string,
): T[] {
  const left = new Map<string, number>();
  for (const item of other) left.set(key(item), (left.get(key(item)) ?? 0) + 1);
  return list.filter((item) => {
    const count = left.get(key(item)) ?? 0;
    left.set(key(item), count - 1);
    return count <= 0;
  });
}

/** Whether a second run is nowhere worse than a first one. */
export const addsNothing = (before: ILiveGaps, after: ILiveGaps): boolean =>
  !without(after.gaps, before.gaps, gapKey).length &&
  !without(after.wrong, before.wrong, String).length &&
  !without(after.faults, before.faults, String).length;
