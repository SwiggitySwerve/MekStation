/**
 * Turn finished gallery bodies into pack files. Each body becomes two bare
 * GLBs, one per detail level, with the measured connection points of that
 * level inside. The game draws the guns of every stock and custom build on
 * them, so there is no drawing per stock version to make or approve.
 *
 *   packGallery.ts --out <dir> --bodies <referenceId,...>
 *
 * Writes only the new files and a manifest which adds them to the installed
 * one. A body with a gun the game cannot show is left out and named. Two
 * reviewed lists let a sound body through: the notes a person has looked at,
 * and the hand weapons which have no model yet.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';
import {
  mountPartFile,
  type IMountBodyFiles,
  type IMountManifest,
} from '@/components/gameplay/miniatureAssets/pack';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  hardpointTableErrors,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { logger } from '@/utils/logger';

import { digest } from './digest';
import { encodeMiniature } from './encode';
import { MANIFEST_NAME, MOUNTS_FOLDER } from './fetch/manifests';
import { measureGallery } from './gallery/batch';
import { publicDir, readGalleryJobs } from './gallery/inputs';
import { galleryOptions } from './gallery/options';
import {
  galleryBodyProblems,
  listedHandWeapons,
  removalNotes,
  type IReviewedPrint,
  type Result,
} from './gallery/packRules';
import { verifyGalleryResult } from './gallery/results';
import reviewedPrints from './gallery/reviewedPrints.json';
import { readGalleryRoster } from './gallery/rosters';
import { stockMounts } from './mounts/checks';
import { checkedGalleryUnit } from './mounts/hardpoints';
import missingStockGuns from './mounts/missingStockGuns.json';
import { writePack, type Save } from './output';
import { readGlbCopyright, readVerifiedAsset } from './readAsset';
import { readMissingList } from './weaponSizeCheck';

const NOTICE =
  ' Local MekStation adaptation: the printed weapons are removed for ones the game fits.';

/** The prints which a person looked at, by reference id. */
const REVIEWED: Readonly<Record<string, IReviewedPrint>> = reviewedPrints;
const GAPS = readMissingList(missingStockGuns);

export interface IGalleryBodyInput {
  readonly baseId: string;
  readonly credit: string;
  readonly surfaces: Readonly<Record<MountLevel, readonly IMiniatureSurface[]>>;
  readonly tables: Readonly<Record<MountLevel, IChassisHardpointTable>>;
}

/** The two files of one body and its manifest entry. */
export function encodeGalleryBody({
  baseId,
  credit,
  surfaces,
  tables,
}: IGalleryBodyInput): {
  readonly body: IMountBodyFiles;
  readonly files: Readonly<Record<MountLevel, Buffer>>;
} {
  const id = baseId + '-bare';
  const level = (name: MountLevel) => {
    const points = tables[name];
    const errors = hardpointTableErrors(points);
    if (errors.length || points.chassisId !== baseId)
      throw Error('Wrong connection points for ' + id + ': ' + errors);
    // One surface per paint and moving group is all a file may hold.
    const mesh = merge(surfaces[name].filter((s) => s.indices.length));
    const surfaceHash = surfaceDigest(mesh);
    const data = encodeMiniature(mesh, {
      id,
      level: name,
      sourceHash: surfaceHash,
      credit: credit + NOTICE,
      points,
    });
    return { data, entry: { ...digest(data), surfaceHash } };
  };
  const board = level(MountLevel.Board);
  const studio = level(MountLevel.Studio);
  return {
    body: {
      id,
      baseId,
      board: board.entry,
      studio: studio.entry,
      points: true,
    },
    files: { board: board.data, studio: studio.data },
  };
}

/** Builds the loadout as the game will, from the finished files, and names
 * every gun it would leave off. */
export function undrawnGuns(
  { body, files }: ReturnType<typeof encodeGalleryBody>,
  loadout: readonly IMiniatureMount[],
  tonnage: number,
): string[] {
  return LEVELS.flatMap((level) => {
    const { surfaces, points } = decodeBody(files[level], {
      id: body.id,
      level,
      sourceHash: body[level].surfaceHash,
    });
    return assembleCustomMount({
      assetId: body.id,
      level,
      bodySurfaces: surfaces,
      table: points as IChassisHardpointTable,
      loadout,
      tonnage,
    }).leftOff.map((gun) => level + ':' + gun);
  });
}

/** The installed manifest with these bodies added, or put in place of their
 * earlier entries. Every installed file stays listed. */
export function withGalleryBodies(
  { models, mountBodies = [] }: IMountManifest,
  added: readonly IMountBodyFiles[],
): IMountManifest {
  const ids = new Set(added.map((body) => body.id));
  return {
    version: 2,
    mountBodies: [...mountBodies.filter((b) => !ids.has(b.id)), ...added],
    models,
  };
}

/** The line which tells the person packing that an item is not drawn. */
function leftOffLine(stockId: string, mount: IMiniatureMount): string {
  const { model } = checkedGalleryUnit(stockId);
  return `left off: ${mount.name} (${model}, ${mount.location})`;
}

/** One measured body, saved, or the reasons why it cannot go in a pack. */
export async function packGalleryBody(
  job: Parameters<typeof verifyGalleryResult>[0],
  result: Result,
  directory: string,
  save: Save,
): Promise<
  | { body: IMountBodyFiles; leftOff: readonly string[] }
  | { problems: readonly string[] }
> {
  verifyGalleryResult(job, result, false);
  const { record, surfaces } = result;
  const { models, tonnage } = job.body;
  const printed = new Set(models.flatMap((m) => m.designId ?? []));
  const gaps = GAPS.filter((gap) => gap.body === record.modelId);
  const leftOff = new Map<string, readonly IMiniatureMount[]>();
  for (const row of record.variants) {
    if (row.clear) continue;
    const items = listedHandWeapons(row, await stockMounts(row.stockId), gaps);
    if (items.length) leftOff.set(row.stockId, items);
  }
  // Another file than the one looked at has no review, whatever its notes.
  const reviewed = REVIEWED[job.body.referenceId];
  const problems = galleryBodyProblems(
    { ...record, review: removalNotes(record) },
    printed,
    {
      notes:
        reviewed && reviewed.sourceHash === record.sourceHash
          ? reviewed.notes
          : undefined,
      leftOff,
    },
  );
  if (problems.length) return { problems };
  const asset = models.find((m) => m.id === record.modelId)!;
  for (const level of LEVELS)
    if (surfaceDigest(surfaces[level]) !== record.levels[level].surfaceHash)
      throw Error('The points of ' + asset.id + ' belong to another body');
  const packed = encodeGalleryBody({
    baseId: asset.id,
    credit: readGlbCopyright(readVerifiedAsset(directory, asset, 'board')),
    surfaces,
    tables: {
      board: record.levels.board.table,
      studio: record.levels.studio.table,
    },
  });
  for (const { stockId } of record.variants) {
    const { loadout } = await readGalleryRoster(stockId, record.configuration);
    // The same items, and no other, may be missing from what the game draws.
    const excused = new Set(leftOff.get(stockId)?.map((m) => m.instanceId));
    for (const gun of undrawnGuns(packed, loadout, tonnage))
      if (!excused.has(gun.slice(gun.indexOf(':') + 1)))
        problems.push(stockId + ' lacks ' + gun);
  }
  if (problems.length) return { problems };
  for (const level of LEVELS)
    save(mountPartFile(packed.body.id, level), packed.files[level]);
  return {
    body: packed.body,
    leftOff: Array.from(leftOff).flatMap(([stockId, items]) =>
      items.map((mount) => leftOffLine(stockId, mount)),
    ),
  };
}

export async function packGallery(
  out: string,
  requested: readonly string[],
): Promise<{ readonly packed: string[]; readonly refused: string[] }> {
  const root = resolve(out);
  const inside = relative(publicDir, root);
  if (!inside.startsWith('..') && !isAbsolute(inside))
    throw Error('Choose an output folder outside public');
  const installed = JSON.parse(
    readFileSync(join(publicDir, MOUNTS_FOLDER, MANIFEST_NAME), 'utf8'),
  ) as IMountManifest;
  const inventory = readGalleryJobs(requested);
  return writePack(root, async (save) => {
    const bodies: IMountBodyFiles[] = [];
    const refused: string[] = [];
    // One body at a time: a second worker would need its meshes copied over.
    for (const job of inventory.jobs) {
      const { referenceId } = job.body;
      let result: Result | { readonly error: string } | undefined;
      await measureGallery(
        { ...inventory, jobs: [job] },
        { views: false, workers: 1 },
        (_, measured) => (result = measured),
      );
      const row =
        !result || 'error' in result
          ? { problems: [result?.error ?? 'not measured'] }
          : await packGalleryBody(job, result, inventory.directory, save);
      if ('body' in row) {
        bodies.push(row.body);
        logger.info('Packed ' + row.body.id);
        for (const line of row.leftOff) logger.info(line);
      } else {
        refused.push(referenceId);
        logger.error('Left out ' + referenceId, row.problems);
      }
    }
    const manifest = withGalleryBodies(installed, bodies);
    save(MANIFEST_NAME, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
    return { packed: bodies.map((b) => b.id), refused };
  });
}

async function main() {
  const { out, bodies } = galleryOptions(process.argv.slice(2), {
    out: { type: 'string' },
    bodies: { type: 'string' },
  });
  const requested = bodies?.split(',').map((id) => id.trim()) ?? [];
  if (!out?.trim() || !requested.length || requested.some((id) => !id))
    throw Error('Specify --out <directory> --bodies <referenceId,...>');
  const { packed, refused } = await packGallery(out, requested);
  logger.info(
    `${packed.length} bodies packed, ${refused.length} left out, in ${out}`,
  );
  if (refused.length) process.exitCode = 1;
}

if (require.main === module)
  main().catch((error) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
