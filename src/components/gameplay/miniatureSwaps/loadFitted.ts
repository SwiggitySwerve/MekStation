/**
 * Loads a body and the weapons it carries: all of them, or an error. Nobody
 * is shown a model on which a weapon is missing because of a failed file.
 * @spec docs/miniature-weapon-mounts.md
 */
import type {
  IMiniatureSurface,
  MiniatureLevel,
} from '../miniatureAssets/format';
import type { IMiniatureAsset } from '../miniatureAssets/pack';
import type { ShapeSurfaces } from './assembleFitted';
import type { IWeaponFit } from './fitWeapons';

import { loadAssetSurfaces, loadWeapon } from '../miniatureAssets/load';

/** Nothing when the request was given up. */
export async function loadFitted(
  asset: IMiniatureAsset,
  fit: IWeaponFit,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<
  | {
      readonly bodySurfaces: readonly IMiniatureSurface[];
      readonly shapes: ShapeSurfaces;
    }
  | undefined
> {
  const wanted = [...new Set(fit.weapons.map((w) => w.shape))];
  const [bodySurfaces, ...loaded] = await Promise.all([
    loadAssetSurfaces(asset, level, signal),
    ...wanted.map((shape) => loadWeapon(shape, level, signal)),
  ]);
  if (!bodySurfaces) return;
  const shapes = new Map<string, readonly IMiniatureSurface[]>();
  for (const [i, surfaces] of loaded.entries()) {
    if (!surfaces) return;
    shapes.set(wanted[i].id, surfaces);
  }
  return { bodySurfaces, shapes };
}
