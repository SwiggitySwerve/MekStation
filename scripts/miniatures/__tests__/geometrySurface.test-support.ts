/** Three.js shapes as the miniature surfaces the gallery reads. */
import { BoxGeometry, type BufferGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh } from '../gallery/stripMesh';

export function geometrySurface(
  geometry: BufferGeometry,
  material = M.Armor,
  group = G.Upper,
): IMiniatureSurface {
  return {
    group,
    material,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(geometry.getIndex()!.array),
  };
}

/** `geometrySurface` for a shape that may have no index, such as an extrusion. */
export function looseSurface(
  geometry: BufferGeometry,
  group: G,
  material: M,
): IMiniatureSurface {
  return {
    group,
    material,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: geometry.index
      ? Uint32Array.from(geometry.index.array)
      : Uint32Array.from(
          { length: geometry.getAttribute('position').count },
          (_, i) => i,
        ),
  };
}

export const boxSurface = (
  group: G,
  center: readonly [number, number, number],
  size: readonly [number, number, number],
): IMiniatureSurface =>
  geometrySurface(
    new BoxGeometry(...size).translate(...center),
    M.Armor,
    group,
  );

/** A barrel on its mounting plate, pointing forward (1) or back (-1). */
export function platedBarrel(barrel: BufferGeometry, sign: number) {
  const plate = new BoxGeometry(6, 2, 6).translate(0, -1, 0);
  const surfaces = [barrel, plate].map((g) => {
    if (sign < 0) g.rotateZ(Math.PI);
    return geometrySurface(g);
  });
  return stripMesh(surfaces, G.Upper);
}
