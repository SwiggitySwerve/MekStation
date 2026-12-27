import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { geometrySurface } from './geometrySurface.test-support';

/** An upper-body box centred on x, y, z: w wide, d deep and h high. */
export function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface {
  return geometrySurface(new BoxGeometry(w, d, h).translate(x, y, z), material);
}
