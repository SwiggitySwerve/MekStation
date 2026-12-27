import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';

/** A reader for one artist asset of a reference, at either detail level. */
export function assetLevels(reference: string, modelId: string) {
  const {
    jobs: [job],
    directory,
  } = readGalleryJobs([reference]);
  const asset = job.body.models.find((m) => m.id === modelId)!;
  return (level: Parameters<typeof readGalleryLevel>[1]) =>
    readGalleryLevel(asset, level, directory);
}
