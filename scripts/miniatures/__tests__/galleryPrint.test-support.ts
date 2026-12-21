/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs, type IGalleryJob } from '../gallery/inputs';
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

/** Delay reading the real meshes until the model-enabled test runs.
 * Each suite shares one selection without exposing a global cache. */
export function galleryPrintFixture(
  referenceId: string,
  configuration = MechConfiguration.BIPED,
  modelId?: string,
): () => Promise<IGalleryPrint> {
  async function read() {
    const { job, recipes, directory } = exactGalleryPrint(referenceId, modelId);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, configuration));
    return selectGalleryPrint(job, recipes, rosters, directory);
  }
  let cached: ReturnType<typeof read> | undefined;
  return () => (cached ??= read());
}
