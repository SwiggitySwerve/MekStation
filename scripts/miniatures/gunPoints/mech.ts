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

import type { IGalleryGeometry } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody, type IMeasuredBodies } from '../gallery/prepare';
import { readBodyRecipes } from '../mounts/bodies';
import {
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
}

export interface IMech {
  readonly printId: string;
  readonly referenceId: string;
  readonly tonnage: number;
  readonly geometry: IGalleryGeometry;
  readonly surfaces: Readonly<Record<MountLevel, readonly IMiniatureSurface[]>>;
  readonly tables: Readonly<Record<MountLevel, IChassisHardpointTable>>;
  readonly surfaceHash: Readonly<Record<MountLevel, string>>;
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

/** Prepare a print and check its stock variants, with the committed
 * connection points or with those of `pointsDirectory`. */
export async function prepareMech(
  printId: string,
  pointsDirectory?: string,
): Promise<IMech> {
  const referenceId = printReferences().get(printId);
  if (!referenceId) throw Error('Unknown print ' + printId);
  if (
    readBodyRecipes().some((r) => r.body.id === printId && r.approvals.length)
  )
    throw new Unmeasurable(
      'a prepared mount body: its bare surfaces are not among the released model files, so nothing can be measured here',
    );
  const { jobs, recipes, directory } = readGalleryJobs([referenceId]);
  const measured = new Map<string, IMeasuredBodies>();
  const { record } = await prepareBody(jobs[0], recipes, directory, false, {
    pointsDirectory,
    onMeasured: (bodies) => measured.set(bodies.modelId, bodies),
  });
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
    tables: {
      studio: record.levels.studio.table,
      board: record.levels.board.table,
    },
    surfaceHash: Object.fromEntries(
      LEVELS.map((l) => [l, record.levels[l].surfaceHash]),
    ) as Record<MountLevel, string>,
    rows,
    live: { gaps: found, wrong },
  };
}

export const gapKey = ({ variant, location, gun, kind }: IStockGap): string =>
  JSON.stringify([variant, location, gun, kind]);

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
  !without(after.wrong, before.wrong, String).length;
