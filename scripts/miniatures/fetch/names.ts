/**
 * Release asset names of the pack's bundles. One owner: the index reader and
 * the manifest planner both use these, so a name can only mean one bundle.
 */
export const THUMBNAILS_BUNDLE = 'thumbnails.bin.br';
export const WEAPONS_BUNDLE = 'weapons.bin.br';

export const galleryBundleName = (referenceId: string): string =>
  `gallery.${referenceId}.bin.br`;

export const mountsBundleName = (baseId: string): string =>
  `mounts.${baseId}.bin.br`;
