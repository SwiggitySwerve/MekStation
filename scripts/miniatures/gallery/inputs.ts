/**
 * One entry per chassis and weight. Choosing the exact gallery appearance
 * before measuring prevents reusing a fit on another print of the same unit.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '@/components/gameplay/miniatureAssets/format';
import type { WorkshopEntry } from '@/components/gameplay/miniatureWorkshop/catalog';

import {
  modelBody,
  readMountManifest,
} from '@/components/gameplay/miniatureAssets/catalog';
import { decodeSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  assetIdentity,
  type IMiniatureAsset,
  type IMiniatureBody,
  type IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';

import type { IMountRecipe } from '../mounts/contract';

import {
  GALLERY_FOLDER,
  MANIFEST_NAME,
  MOUNTS_FOLDER,
  parseManifests,
} from '../fetch/manifests';
import { NO_WEAPONS } from '../fetch/types';
import { memory, valueKey } from '../meshMemory';
import { assetId, readBodyRecipes } from '../mounts/bodies';
import { readVerifiedAsset } from '../readAsset';
import { checkRecipes, readRecipes, type IRecipe } from '../recipes';

export const publicDir = resolve(__dirname, '../../../public');
export const galleryDir = join(publicDir, GALLERY_FOLDER);

export interface IGalleryJob {
  readonly body: IMiniatureBody;
  readonly asset: IMiniatureAsset;
}

interface IGalleryInventory {
  readonly gallery: IMiniaturePack;
  readonly mounts: unknown;
  readonly entries: readonly WorkshopEntry[];
  readonly recipes: readonly IRecipe[];
  readonly bodyRecipes: readonly IMountRecipe[];
}

type Print = Pick<
  IMiniatureAsset,
  | 'id'
  | 'original'
  | 'source'
  | 'sourceHash'
  | 'attachment'
  | 'designId'
  | 'armorHash'
>;
type Entry = Pick<
  IRecipe['models'][number],
  'id' | 'original' | 'sha256' | 'designId' | 'stockArmor'
> &
  Pick<Print, 'attachment'>;

export function inspectPrint(
  asset: Print,
  entry: Entry,
  sourceId: string,
): void {
  if (
    asset.id !== entry.id ||
    asset.source !== sourceId ||
    asset.original !== entry.original ||
    asset.sourceHash !== entry.sha256 ||
    asset.armorHash !== entry.stockArmor ||
    asset.designId !== entry.designId ||
    asset.attachment?.original !== entry.attachment?.original ||
    asset.attachment?.sha256 !== entry.attachment?.sha256
  )
    throw Error('Source identity mismatch for ' + asset.id);
}

/** Cross-check the whole gallery before scoping a run. An unselected print
 * can become the best candidate as soon as a fitted weapon changes. */
function checkPrints({ gallery, entries, recipes }: IGalleryInventory) {
  checkRecipes(recipes, entries);
  const remaining = new Map(
    gallery.bodies.map((body) => [
      body.referenceId,
      {
        defaultModel: body.defaultModel,
        models: new Map(body.models.map((m) => [m.id, m])),
      },
    ]),
  );
  for (const row of recipes) {
    const body = remaining.get(row.referenceId);
    if (!body) throw Error('Missing gallery body ' + row.referenceId);
    if (row.default && row.default !== body.defaultModel)
      throw Error('Wrong recipe default for ' + row.referenceId);
    for (const entry of row.models) {
      const model = body.models.get(entry.id);
      if (!model)
        throw Error(
          'Missing gallery print ' + entry.id + ' for ' + row.referenceId,
        );
      inspectPrint(model, entry, row.sourceId);
      body.models.delete(entry.id);
    }
  }
  for (const [ref, body] of remaining)
    if (body.models.size)
      throw Error(
        'Missing recipe for ' +
          ref +
          ' print ' +
          [...body.models.keys()].join(', '),
      );
}

/** A stale manifest must neither requeue a reviewed body nor silently omit
 * an unreviewed one. Draft recipes have no approvals to reserve. */
function approvedDesigns({ mounts, bodyRecipes }: IGalleryInventory) {
  const { byDesign, rejected } = readMountManifest(mounts);
  if (rejected.length)
    throw Error(
      'Rejected mounts ' +
        rejected.map((r) => r.id + ' ' + r.reason).join(', '),
    );
  const remaining = new Map(byDesign);
  for (const recipe of bodyRecipes) {
    const { body } = recipe;
    for (const approval of recipe.approvals) {
      const asset = remaining.get(approval.stockId);
      const trial = asset?.mountTrial;
      const base = modelBody(
        approval.stockId,
        body.tonnage,
        body.referenceId,
      )?.models.find((m) => m.id === body.id);
      if (
        !asset ||
        !trial ||
        !base ||
        asset.designId !== undefined ||
        asset.id !== assetId(recipe, approval.label) ||
        trial.baseId !== body.id ||
        asset.original !== base.original ||
        asset.sourceHash !== body.source.sha256 ||
        trial.rosterHash !== approval.rosterHash ||
        !isDeepStrictEqual(trial.surfaceHashes, approval.surfaceHashes) ||
        !isDeepStrictEqual(asset.board, approval.board) ||
        !isDeepStrictEqual(asset.studio, approval.studio) ||
        !isDeepStrictEqual(asset.thumbnail, approval.thumbnail)
      )
        throw Error(
          'Missing or changed approved mount ' +
            approval.stockId +
            ' on ' +
            body.id,
        );
      remaining.delete(approval.stockId);
    }
  }
  if (remaining.size)
    throw Error(
      'Unreviewed mounted designs ' + [...remaining.keys()].join(', '),
    );
  return [...byDesign.keys()];
}

export function checkedGalleryJobs(
  inventory: IGalleryInventory,
  requested: readonly string[] = [],
): IGalleryJob[] {
  parseManifests(inventory.gallery, inventory.mounts, NO_WEAPONS);
  checkPrints(inventory);
  return galleryQueue(
    inventory.gallery.bodies,
    approvedDesigns(inventory),
    inventory.entries,
    requested,
  );
}

/** The offline print tools need a donor that actually carries the original
 * equipment. Prefer the reference design, then the first listed print. Keep
 * armor-only groups intact and never change the validated game inventory. */
function preparationPrints(checked: IGalleryJob[], recipes: IRecipe[]) {
  const defaults = new Map<string, string>();
  const jobs = checked.map((job) => {
    if (!job.asset.armorHash) return job;
    const { body } = job;
    const models = body.models.filter((m) => !m.armorHash);
    if (!models.length) return job;
    const asset =
      models.find((m) => m.designId === body.referenceId) ?? models[0];
    defaults.set(body.referenceId, asset.id);
    return { body: { ...body, models, defaultModel: asset.id }, asset };
  });
  const prints = recipes.flatMap((row): IRecipe[] => {
    const id = defaults.get(row.referenceId);
    if (!id) return [row];
    const models = row.models.filter((m) => !m.stockArmor);
    if (!models.length) return [];
    return [
      {
        ...row,
        models,
        default: models.some((m) => m.id === id) ? id : undefined,
      },
    ];
  });
  return { jobs, recipes: prints };
}

export function readGalleryJobs(
  requested: readonly string[],
  variants?: readonly string[],
): {
  readonly jobs: readonly IGalleryJob[];
  readonly recipes: readonly IRecipe[];
  readonly directory: string;
} {
  const read = (dir: string): unknown =>
    JSON.parse(readFileSync(join(publicDir, dir, MANIFEST_NAME), 'utf8'));
  const recipes = readRecipes();
  const checked = checkedGalleryJobs(
    {
      gallery: read(GALLERY_FOLDER) as IMiniaturePack,
      mounts: read(MOUNTS_FOLDER),
      entries: workshopEntries(),
      recipes,
      bodyRecipes: readBodyRecipes(),
    },
    requested,
  );
  if (!checked.length) throw Error('No unprepared gallery bodies');
  const { jobs, recipes: prints } = preparationPrints(checked, recipes);
  return {
    jobs:
      variants === undefined
        ? jobs
        : scopeGalleryVariants(jobs, requested, variants),
    recipes: prints,
    directory: galleryDir,
  };
}

/** Scope only after identity and approval checks on the complete manifests.
 * Strip donor prints too, so a later model cannot supply an earlier fit. */
function scopeGalleryVariants(
  jobs: readonly IGalleryJob[],
  requested: readonly string[],
  variants: readonly string[],
): IGalleryJob[] {
  if (requested.length) throw Error('Choose either --bodies or --variants');
  if (!variants.length) throw Error('Empty selection in --variants');
  const remaining = distinct(variants, 'stock variant');
  const scoped: IGalleryJob[] = [];
  for (const { body, asset } of jobs) {
    const variantIds = body.variantIds.filter((id) => remaining.delete(id));
    if (!variantIds.length) continue;
    const selected = new Set(variantIds);
    const source = asset.designId ?? body.referenceId;
    if (!selected.has(source))
      throw Error(`Default print ${asset.id} requires ${source} in --variants`);
    const models = body.models.filter((model) =>
      model.designId ? selected.has(model.designId) : model.id === asset.id,
    );
    const narrowed = { ...body, variantIds, models };
    if (body.emptyRosterIds)
      narrowed.emptyRosterIds = body.emptyRosterIds.filter((id) =>
        selected.has(id),
      );
    scoped.push({ body: narrowed, asset });
  }
  if (remaining.size)
    throw Error(
      'Unknown or already prepared variants ' + [...remaining].join(', '),
    );
  return scoped;
}

function distinct(ids: readonly string[], label: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw Error('Duplicate ' + label + ' ' + id);
    seen.add(id);
  }
  return seen;
}

export function galleryQueue(
  bodies: readonly IMiniatureBody[],
  approvedStock: readonly string[],
  entries: readonly WorkshopEntry[],
  requested: readonly string[] = [],
): IGalleryJob[] {
  distinct(
    entries.map((entry) => entry.id),
    'Workshop reference',
  );
  distinct(
    entries.flatMap((entry) => entry.variantIds ?? []),
    'Workshop assignment',
  );
  const catalog = new Map(entries.map((entry) => [entry.id, entry]));
  const approved = distinct(approvedStock, 'reviewed design');
  const seen = distinct(
    bodies.flatMap((body) => body.variantIds),
    'gallery assignment',
  );
  const selected = new Set(requested);
  const jobs: IGalleryJob[] = [];
  for (const body of bodies) {
    const { referenceId, variantIds, defaultModel } = body;
    const row = catalog.get(referenceId);
    if (
      !row ||
      row.chassis !== body.chassis ||
      row.tonnage !== body.tonnage ||
      !Array.isArray(variantIds) ||
      !row.variantIds?.includes(referenceId) ||
      row.variantIds.length !== variantIds.length ||
      variantIds.some((id) => !row.variantIds?.includes(id))
    )
      throw Error('Gallery differs from Workshop for ' + referenceId);
    const empty = body.emptyRosterIds;
    if (
      empty !== undefined &&
      (!Array.isArray(empty) ||
        new Set(empty).size !== empty.length ||
        empty.some((id) => !variantIds.includes(id)))
    )
      throw Error('Invalid unarmed designs for ' + referenceId);
    for (const model of body.models) {
      if (model.mountTrial !== undefined)
        throw Error('Mounted gallery print ' + model.id);
      if (model.designId !== undefined && !variantIds.includes(model.designId))
        throw Error(`Wrong design ${model.designId} for ${referenceId}`);
    }
    const asset = body.models.find((m) => m.id === defaultModel);
    if (!asset) throw Error('Missing gallery default ' + defaultModel);
    if (variantIds.some((id) => approved.has(id))) continue;
    if (requested.length && !selected.delete(referenceId)) continue;
    jobs.push({ body, asset });
  }
  for (const id of approved)
    if (!seen.has(id)) throw Error('Unknown mounted design ' + id);
  if (selected.size)
    throw Error('Unknown or already prepared body ' + [...selected].join(', '));
  return jobs;
}

export function readGalleryLevel(
  asset: IMiniatureAsset,
  level: MiniatureLevel,
  directory: string,
): IMiniatureSurface[] {
  const bytes = readVerifiedAsset(directory, asset, level);
  // The bytes are read and checked every time, so their digest names them.
  const identity = assetIdentity(asset, level);
  const surfaces = [
    ...memory.recall('level:' + asset[level].sha256 + valueKey(identity), () =>
      decodeSurfaces(bytes, identity),
    ),
  ];
  const triangles = surfaces.reduce((n, s) => n + s.indices.length / 3, 0);
  if (!triangles || triangles !== asset[level].triangles)
    throw Error(`Wrong triangle count for ${asset.id} ${level}`);
  return surfaces;
}
