import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs, type IGalleryJob } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint, type IGalleryPrint } from '../gallery/selection';

/** Keep the complete stock roster when exercising a particular artist pose.
 * A change in gallery ranking must not retire that pose's regression. */
export function exactGalleryPrint(
  referenceId: string,
  modelId?: string,
): Pick<ReturnType<typeof readGalleryJobs>, 'recipes' | 'directory'> & {
  job: IGalleryJob;
} {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([referenceId]);
  if (modelId === undefined) return { job, recipes, directory };
  const { body } = job;
  const asset = body.models.find((m) => m.id === modelId);
  if (!asset) throw Error('Missing print ' + modelId + ' for ' + referenceId);
  return {
    job: { asset, body: { ...body, defaultModel: asset.id, models: [asset] } },
    recipes: recipes.map((r) =>
      r.referenceId === referenceId ? { ...r, default: asset.id } : r,
    ),
    directory,
  };
}

/** A reference's gallery job, the stock rosters of all its variants, and the
 * print selected from them. */
export async function readStockPrint(
  referenceId: string,
  configuration = MechConfiguration.BIPED,
  modelId?: string,
) {
  const { job, recipes, directory } = exactGalleryPrint(referenceId, modelId);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, configuration));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return { job, recipes, directory, rosters, print };
}

/** A print selected with the reference's own roster only, a biped by default. */
export async function readSingleRosterPrint(
  referenceId: string,
  configuration = MechConfiguration.BIPED,
) {
  const { job, recipes, directory } = exactGalleryPrint(referenceId);
  const roster = await readGalleryRoster(referenceId, configuration);
  const rosters = new Map([[referenceId, roster]]);
  const pick = selectGalleryPrint(job, recipes, rosters, directory);
  return { job, recipes, directory, roster, pick };
}

/** Delay reading the real meshes until the model-enabled test runs.
 * Each suite shares one selection without exposing a global cache. */
export function galleryPrintFixture(
  referenceId: string,
  configuration = MechConfiguration.BIPED,
  modelId?: string,
): () => Promise<IGalleryPrint> {
  let cached: Promise<IGalleryPrint> | undefined;
  return () =>
    (cached ??= readStockPrint(referenceId, configuration, modelId).then(
      ({ print }) => print,
    ));
}

/** The reference's prepared body, read and prepared once, on first use. */
export function preparedBodyFixture(referenceId: string) {
  async function read() {
    const { job, recipes, directory } = exactGalleryPrint(referenceId);
    return prepareBody(job, recipes, directory, false);
  }
  let cached: ReturnType<typeof read> | undefined;
  return () => (cached ??= read());
}

/** Measure a print with its whole stock roster at both detail levels. Board
 * sockets follow the studio seats. */
export async function measureBothLevels(
  body: IGalleryJob['body'],
  { asset, geometry, stockId, stock, studio, board }: IGalleryPrint,
) {
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    views: false,
  };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { studio: high, board: low };
}
