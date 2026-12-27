import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { exactGalleryPrint } from './galleryPrint.test-support';

/** The leg-group corners of `body` that lie in `region`. */
export function points(
  body: readonly IMiniatureSurface[],
  region: (x: number, y: number, z: number) => boolean,
) {
  const found = new Set<string>();
  for (const { group, positions: p, indices } of body) {
    if (group !== G.Lower) continue;
    for (const v of indices) {
      const x = p[3 * v],
        y = p[3 * v + 1],
        z = p[3 * v + 2];
      if (region(x, y, z)) found.add(pointKey(x, y, z));
    }
  }
  return found;
}

/** One model of `ref`, selected with that model's own biped roster only. */
export async function read(ref: string, model: string) {
  const { job, recipes, directory } = exactGalleryPrint(ref, model);
  const roster = await readGalleryRoster(model, C.BIPED);
  return selectGalleryPrint(
    job,
    recipes,
    new Map([[model, roster]]),
    directory,
  );
}
