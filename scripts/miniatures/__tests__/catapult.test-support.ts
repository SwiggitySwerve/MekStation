/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from '../gallery/stripMesh';

type Surfaces = readonly IMiniatureSurface[];

export type V = readonly [number, number, number];

/** A closed six-sided solid: four bottom corners, then the four above. */
export function solid(corners: readonly V[]): V[][] {
  return [
    [0, 3, 2],
    [0, 2, 1],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
    [1, 2, 6],
    [1, 6, 5],
  ].map((face) => face.map((i) => corners[i]));
}

export function box(
  [x0, x1]: readonly [number, number],
  [y0, y1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
): V[][] {
  const at = (z: number): V[] => [
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
  ];
  return solid([...at(z0), ...at(z1)]);
}

export function surface(
  group: G,
  ...solids: readonly V[][][]
): IMiniatureSurface {
  const points = solids.flat(2);
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(points.flat()),
    normals: Float32Array.from(points.flatMap(() => [0, 0, 1])),
    indices: Uint32Array.from(points.map((_, i) => i)),
  };
}

/** A clip may subdivide a retained face while preserving every source vertex. */
export function vertices(
  mesh: IStripMesh,
  triangles?: readonly number[],
): Set<string> {
  const point = (i: number) =>
    pointKey(
      mesh.positions[3 * i],
      mesh.positions[3 * i + 1],
      mesh.positions[3 * i + 2],
    );
  return new Set(
    triangles
      ? triangles.flatMap((t) =>
          [0, 1, 2].map((i) => point(mesh.indices[3 * t + i])),
        )
      : Array.from(mesh.indices, point),
  );
}

interface IDrawnTriangle {
  readonly shape: string;
  readonly look: string;
  readonly group: G;
}

/** Start at the smallest corner and keep the winding. */
function inOrder<T extends string>(corners: readonly T[]): T[] {
  const first = [0, 1, 2].sort((a, b) =>
    corners[a].localeCompare(corners[b]),
  )[0];
  return [0, 1, 2].map((k) => corners[(first + k) % 3]);
}

/** Each drawn triangle: where it is, and how it looks (paint and shading). */
export function drawnTriangles(surfaces: Surfaces): IDrawnTriangle[] {
  return surfaces.flatMap(
    ({ positions: p, normals: n, indices, material, group }) =>
      Array.from({ length: indices.length / 3 }, (_, t) => {
        const corners = inOrder(
          [0, 1, 2].map((j) => {
            const i = 3 * indices[3 * t + j];
            return [
              pointKey(p[i], p[i + 1], p[i + 2]),
              pointKey(n[i], n[i + 1], n[i + 2]),
            ].join('/');
          }),
        );
        return {
          shape: corners.map((c) => c.split('/')[0]).join('|'),
          look: material + '|' + corners.join('|'),
          group,
        };
      }),
  );
}
